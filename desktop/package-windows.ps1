$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$release = Join-Path $project 'release'
$artifact = Join-Path $release 'YouTube-Transcript-Studio-Windows-x64.zip'
$staging = Join-Path $release ([guid]::NewGuid().ToString())
$bundleName = 'YouTube Transcript Studio'
$bundle = Join-Path $staging $bundleName
$app = Join-Path $bundle 'app'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

New-Item -ItemType Directory -Path $app -Force | Out-Null
Push-Location -LiteralPath $project
try {
    Copy-Item -LiteralPath 'dist','server.js','captions.js' -Destination $app -Recurse
    $dependencies = New-Item -ItemType Directory -Path (Join-Path $app 'node_modules')
    Copy-Item -LiteralPath 'node_modules/he' -Destination $dependencies.FullName -Recurse
    '{"type":"module"}' | Set-Content -LiteralPath (Join-Path $app 'package.json') -Encoding Ascii

    $config = @'
const url = process.env.SUPABASE_URL || ''
const key = process.env.SUPABASE_PUBLISHABLE_KEY || ''
if (!url && !key) process.exit(0)
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
  console.error('Windows packaging accepts only a hosted Supabase URL and a public sb_publishable_ key.')
  process.exit(1)
}
console.log('SUPABASE_URL=' + url)
console.log('SUPABASE_PUBLISHABLE_KEY=' + key)
'@
    $configLines = $config | node --env-file-if-exists=.env --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate the public account configuration.' }
    @('# Public client settings', $configLines) | Set-Content -LiteralPath (Join-Path $app 'studio.env') -Encoding Ascii

    $launcher = Join-Path $bundle 'YouTube Transcript Studio.exe'
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$launcher" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll (Join-Path $PSScriptRoot 'Launcher.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile the Windows launcher.' }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Read Me.txt') -Destination $bundle

    $temporaryZip = Join-Path $staging 'studio.zip'
    Compress-Archive -LiteralPath $bundle -DestinationPath $temporaryZip
    Move-Item -LiteralPath $temporaryZip -Destination $artifact -Force
    Write-Output "Windows download: $artifact"
}
finally {
    Pop-Location
    $resolvedStaging = (Resolve-Path -LiteralPath $staging).Path
    if ((Split-Path -Parent $resolvedStaging) -eq (Resolve-Path -LiteralPath $release).Path) {
        Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    }
}
