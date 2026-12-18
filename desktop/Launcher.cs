using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("YouTube Transcript Studio")]
[assembly: System.Reflection.AssemblyProduct("YouTube Transcript Studio")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

internal sealed class Launcher : Form
{
    private const string StudioUrl = "http://localhost:3000/";
    private const string NodeVersion = "v24.19.0";
    private const string DownloaderVersion = "2026.06.09";
    private readonly Label status = new Label();
    private readonly Button open = new Button();
    private readonly CancellationTokenSource stopping = new CancellationTokenSource();
    private Process server;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool firstInstance;
        using (var instance = new Mutex(true, @"Local\YouTubeTranscriptStudioLauncher", out firstInstance))
        {
            if (firstInstance)
                Application.Run(new Launcher());
            else
                MessageBox.Show("Studio is already running. Use the open Studio window or its browser tab.",
                    "YouTube Transcript Studio");
        }
    }

    private Launcher()
    {
        Text = "YouTube Transcript Studio";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        ClientSize = new System.Drawing.Size(460, 150);
        status.SetBounds(20, 18, 420, 56);
        status.Text = "Starting Studio…";
        open.Text = "Open Studio";
        open.SetBounds(20, 91, 125, 32);
        open.Enabled = false;
        open.Click += delegate { OpenStudio(); };
        var exit = new Button { Text = "Exit Studio" };
        exit.SetBounds(156, 91, 125, 32);
        exit.Click += delegate { Close(); };
        Controls.AddRange(new Control[] { status, open, exit });
        Shown += async delegate { await StartStudioAsync(); };
    }

    private async Task StartStudioAsync()
    {
        try
        {
            var app = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
            if (!File.Exists(Path.Combine(app, "dist", "index.html")))
                throw new InvalidOperationException("Extract the full ZIP before launching Studio.");

            var cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "YouTube Transcript Studio", "runtime");
            string nodeRelease = "https://nodejs.org/dist/" + NodeVersion + "/";
            string downloaderRelease = "https://github.com/yt-dlp/yt-dlp/releases/download/" + DownloaderVersion + "/";
            status.Text = "Preparing Node.js. First launch may take a moment…";
            string node = await FetchRuntimeAsync(cache, NodeVersion, "node.exe",
                nodeRelease + "win-x64/node.exe", nodeRelease + "SHASUMS256.txt", "win-x64/node.exe");
            status.Text = "Preparing the YouTube captions tool…";
            string downloader = await FetchRuntimeAsync(cache, DownloaderVersion, "yt-dlp.exe",
                downloaderRelease + "yt-dlp.exe", downloaderRelease + "SHA2-256SUMS", "yt-dlp.exe");
            stopping.Token.ThrowIfCancellationRequested();
            status.Text = "Starting Studio on this computer…";
            var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 3000);
            try { listener.Start(); }
            catch (System.Net.Sockets.SocketException)
            {
                throw new InvalidOperationException("Port 3000 is already in use. Close the other Studio server or application, then reopen this launcher.");
            }
            finally { listener.Stop(); }

            var start = new ProcessStartInfo(node, "--env-file=studio.env server.js");
            start.WorkingDirectory = app;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            start.EnvironmentVariables.Remove("APIFY_TOKEN");
            start.EnvironmentVariables.Remove("SUPABASE_URL");
            start.EnvironmentVariables.Remove("SUPABASE_PUBLISHABLE_KEY");
            start.EnvironmentVariables["PORT"] = "3000";
            start.EnvironmentVariables["APIFY_DISABLED"] = "true";
            start.EnvironmentVariables["STUDIO_DESKTOP_YTDLP"] = downloader;
            server = Process.Start(start);
            using (var client = new WebClient { Proxy = null })
            {
                for (int attempt = 0; attempt < 40; attempt++)
                {
                    stopping.Token.ThrowIfCancellationRequested();
                    if (server.HasExited) throw new InvalidOperationException("Studio's local server stopped during startup.");
                    try
                    {
                        var page = await client.DownloadStringTaskAsync(new Uri(StudioUrl));
                        if (page.Contains("<title>YouTube Transcript Studio</title>"))
                        {
                            status.Text = "Studio is running. Keep this window open while you work.";
                            open.Enabled = true;
                            OpenStudio();
                            return;
                        }
                    }
                    catch (WebException) { }
                    await Task.Delay(250, stopping.Token);
                }
            }
            throw new TimeoutException("Studio's local server did not respond.");
        }
        catch (Exception error)
        {
            if (!stopping.IsCancellationRequested)
            {
                StopServer();
                status.Text = "Studio could not start.";
                MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    private async Task<string> FetchRuntimeAsync(string cache, string version, string file,
        string downloadUrl, string checksumsUrl, string checksumName)
    {
        string folder = Path.Combine(cache, version);
        Directory.CreateDirectory(folder);
        string target = Path.Combine(folder, file);
        string checksumFile = target + ".sha256";
        if (File.Exists(target) && File.Exists(checksumFile) &&
            MatchesHash(target, File.ReadAllText(checksumFile)))
            return target;

        string partial = target + ".part";
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        using (var client = new WebClient())
        using (stopping.Token.Register(client.CancelAsync))
        {
            var checksums = await client.DownloadStringTaskAsync(new Uri(checksumsUrl));
            var record = checksums.Split('\n').Select(line =>
                line.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries))
                .FirstOrDefault(parts => parts.Length == 2 && parts[1].TrimStart('*') == checksumName);
            if (record == null || record[0].Length != 64)
                throw new InvalidDataException("The runtime publisher did not provide the expected checksum.");
            try
            {
                await client.DownloadFileTaskAsync(new Uri(downloadUrl), partial);
                stopping.Token.ThrowIfCancellationRequested();
                if (!MatchesHash(partial, record[0]))
                    throw new InvalidDataException("The downloaded runtime did not match the publisher's checksum.");
                if (File.Exists(target)) File.Delete(target);
                File.Move(partial, target);
                File.WriteAllText(checksumFile, record[0]);
            }
            finally
            {
                if (File.Exists(partial)) File.Delete(partial);
            }
        }
        return target;
    }

    private static bool MatchesHash(string file, string expected)
    {
        using (var stream = File.OpenRead(file))
        using (var sha = SHA256.Create())
            return string.Equals(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", ""),
                expected.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    private void OpenStudio()
    {
        try { Process.Start(new ProcessStartInfo(StudioUrl) { UseShellExecute = true }); }
        catch (Exception)
        {
            status.Text = "Open " + StudioUrl + " in your browser to use Studio.";
        }
    }

    private void StopServer()
    {
        if (server == null) return;
        try { if (!server.HasExited) server.Kill(); }
        catch (InvalidOperationException) { }
        finally { server.Dispose(); server = null; }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        stopping.Cancel();
        StopServer();
        base.OnFormClosed(e);
    }
}
