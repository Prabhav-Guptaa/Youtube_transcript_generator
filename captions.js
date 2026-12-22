import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { decode } from 'he'

const exec = promisify(execFile)
const videoUrl = (id) => 'https://www.youtube.com/watch?v=' + id

function segments(rows) {
  const lines = rows
    .map((row) => ({
      start: Number(row.start),
      duration: Number(row.dur ?? row.duration),
      text: decode(String(row.text ?? ''))
        .replace(/\s+/g, ' ')
        .trim(),
    }))
    .filter((row) => row.text && Number.isFinite(row.start) && row.start >= 0)
    .sort((a, b) => a.start - b.start)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const gap = lines[i + 1]?.start - line.start
    if (!(line.duration > 0)) line.duration = gap > 0 ? gap : 3
    if (gap > 0) line.duration = Math.min(line.duration, gap)
  }
  if (!lines.length) throw new Error('No captions')
  return lines
}

async function youtube(id, language, signal) {
  const desktopDownloader = process.env.STUDIO_DESKTOP_YTDLP
  if (process.versions.electron && !desktopDownloader) throw new Error('Studio captions tool is unavailable')
  const { stdout } = await exec(
    desktopDownloader || 'yt-dlp',
    [
      '--ignore-config',
      '--js-runtimes', 'node:' + process.execPath,
      '--no-cache-dir',
      '--no-playlist',
      '--no-warnings',
      '--socket-timeout',
      '10',
      '--retries',
      '1',
      '--dump-single-json',
      videoUrl(id),
    ],
    {
      signal,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 32 * 1024 * 1024,
      ...(process.versions.electron && { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }),
    },
  )
  const info = JSON.parse(stdout)
  const manual = info.subtitles ?? {}
  const auto = info.automatic_captions ?? {}
  const keys = [...new Set([...Object.keys(manual), ...Object.keys(auto)])].filter(
    (k) => k !== 'live_chat',
  )
  const target = language === 'auto' ? info.language?.split('-')[0] : language
  const original = keys.find((k) => k.endsWith('-orig'))
  const selected = target
    ? [target + '-orig', target, keys.find((k) => k.startsWith(target + '-'))]
    : []
  if (language === 'auto') selected.push(original, ...Object.keys(manual), 'en', ...keys)
  const key = selected.find((k) => k && (manual[k] || auto[k]))
  const track = (manual[key] || auto[key])?.find((t) => t.ext === 'json3')
  if (!track || !/^https:\/\/([a-z0-9-]+\.)*youtube\.com\//i.test(track.url))
    throw new Error('Missing caption track')
  const response = await fetch(track.url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  })
  if (!response.ok) throw new Error('Track unavailable')
  const data = await response.json()
  const lines = segments(
    data.events
      .filter((e) => e.segs)
      .map((e) => ({
        start: e.tStartMs / 1000,
        dur: e.dDurationMs / 1000,
        text: e.segs.map((s) => s.utf8).join(''),
      })),
  )
  return {
    title: info.title,
    channel: info.channel || info.uploader,
    language: key.replace('-orig', ''),
    duration: Math.ceil(info.duration || 0),
    segments: lines,
  }
}

export async function apify(id, language, signal) {
  const input = { videoUrl: videoUrl(id) }
  if (language !== 'auto') input.targetLanguage = language
  const token = process.env.APIFY_TOKEN
  if (!token) throw new Error('The caption provider is not configured')
  const response = await fetch(
    'https://api.apify.com/v2/acts/pintostudio~youtube-transcript-scraper/run-sync-get-dataset-items?maxTotalChargeUsd=0.01&timeout=45',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    },
  )
  if (!response.ok) throw new Error('Apify returned ' + response.status)
  const rows = await response.json()
  const lines = segments(rows[0]?.data ?? rows)
  const last = lines.at(-1)
  const meta = await fetch(
    'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(input.videoUrl),
    { signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]) },
  )
    .then((r) => r.json())
    .catch(() => ({}))
  return {
    title: meta.title || 'YouTube video ' + id,
    channel: meta.author_name || 'YouTube',
    duration: Math.ceil(last.start + last.duration),
    language,
    segments: lines,
  }
}

export async function transcript(id, language, signal) {
  try {
    return await youtube(id, language, signal)
  } catch (error) {
    signal.throwIfAborted()
    console.warn('Direct captions unavailable:', error.message.split('\n')[0].slice(0, 90))
    if (process.env.APIFY_DISABLED === 'true' || !process.env.APIFY_TOKEN) throw error
    return apify(id, language, signal)
  }
}
