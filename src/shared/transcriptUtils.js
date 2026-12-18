import { decode } from 'he'

export const defaults = { language: 'auto', timestamps: true, autosave: true, format: 'txt' }

export const extensionDefaults = {
  ...defaults,
  showYoutubeButton: true,
}

export const languages = {
  auto: 'Auto-detect',
  en: 'English',
  hi: 'Hindi',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  it: 'Italian',
  ar: 'Arabic',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  gu: 'Gujarati',
  pa: 'Punjabi',
  ur: 'Urdu',
  id: 'Indonesian',
  nl: 'Dutch',
  ru: 'Russian',
}

export const languageName = (code) => {
  if (!code) return 'Unknown'
  return languages[code] || languages[code.split('-')[0]] || code
}

export function videoId(value) {
  try {
    const input = String(value || '').trim()
    if (!input) return null
    const link = new URL(input.includes('://') ? input : 'https://' + input)
    if (!['https:', 'http:'].includes(link.protocol)) return null
    const host = link.hostname.replace(/^(www\.|m\.|music\.)/, '')
    const [, type, video] = link.pathname.split('/')
    let id
    if (host === 'youtu.be') id = type
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (type === 'watch') id = link.searchParams.get('v')
      else if (['live', 'shorts', 'embed', 'v'].includes(type)) id = video
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

export function clock(value, full = false) {
  const s = Math.max(0, Math.floor(Number(value) || 0))
  const parts = [Math.floor(s / 60) % 60, s % 60]
  if (full || s >= 3600) parts.unshift(Math.floor(s / 3600))
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}

function stamp(seconds, format) {
  const ms = Math.max(0, Math.round(seconds * 1000))
  return (
    clock(ms / 1000, true) + (format === 'srt' ? ',' : '.') + String(ms % 1000).padStart(3, '0')
  )
}

export function serialize(lines, format, timestamps, meta = null) {
  if (format === 'txt') {
    return lines.map((s) => (timestamps ? '[' + clock(s.start) + '] ' : '') + s.text).join('\n')
  }
  if (format === 'md') {
    const header = meta
      ? [
          `# ${meta.title || 'YouTube Transcript'}`,
          '',
          `- **Channel:** ${meta.channel || 'YouTube'}`,
          `- **Language:** ${languageName(meta.language)}`,
          `- **Duration:** ${clock(meta.duration || 0)}`,
          meta.video_id ? `- **Source:** https://www.youtube.com/watch?v=${meta.video_id}` : '',
          '',
          '---',
          '',
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n')
      : ''
    const body = lines
      .map((s) => (timestamps ? `- **[${clock(s.start)}]** ${s.text}` : s.text))
      .join(timestamps ? '\n' : '\n\n')
    return header + body
  }
  return (
    (format === 'vtt' ? 'WEBVTT\n\n' : '') +
    lines
      .map((s, i) => {
        const body = s.text
          .trim()
          .replace(/\n\s*\n/g, '\n')
          .replaceAll('-->', '→')
        return (
          (format === 'srt' ? i + 1 + '\n' : '') +
          stamp(s.start, format) +
          ' --> ' +
          stamp(s.start + s.duration, format) +
          '\n' +
          body +
          '\n'
        )
      })
      .join('\n')
  )
}

export function normalizeSegments(rows) {
  const lines = (rows || [])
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
  if (!lines.length) throw new Error('No captions available for this video.')
  return lines
}

function isAutoTrack(track) {
  return track?.kind === 'asr' || String(track?.vssId || '').startsWith('a.')
}

export function selectCaptionTrack(tracks, language = 'auto', defaultLanguage = null) {
  if (!Array.isArray(tracks) || !tracks.length) return null
  const valid = tracks.filter((t) => t && t.baseUrl && t.languageCode)
  if (!valid.length) return null

  const findExactOrPrefix = (code, preferManual = true) => {
    if (!code) return null
    const lower = code.toLowerCase()
    const base = lower.split('-')[0]
    const exact = valid.filter((t) => t.languageCode.toLowerCase() === lower)
    const prefix = valid.filter((t) => t.languageCode.toLowerCase().split('-')[0] === base)
    if (preferManual) {
      return (
        exact.find((t) => !isAutoTrack(t)) ||
        prefix.find((t) => !isAutoTrack(t)) ||
        exact[0] ||
        prefix[0] ||
        null
      )
    }
    return exact[0] || prefix[0] || null
  }

  if (language && language !== 'auto') {
    const direct = findExactOrPrefix(language, true)
    if (direct) return direct
  }

  if (defaultLanguage) {
    const def = findExactOrPrefix(defaultLanguage, true)
    if (def) return def
  }

  const manualFirst = valid.find((t) => !isAutoTrack(t))
  if (language === 'auto' && manualFirst) return manualFirst

  const english = findExactOrPrefix('en', true)
  if (english) return english

  return valid[0]
}

export function formatTrackList(tracks) {
  if (!Array.isArray(tracks)) return []
  const seen = new Set()
  return tracks
    .filter((t) => t?.languageCode && t?.baseUrl)
    .map((t) => {
      const auto = isAutoTrack(t)
      const label =
        t.name?.simpleText ||
        t.name?.runs?.map((r) => r.text).join('') ||
        languageName(t.languageCode)
      const key = `${t.languageCode}:${auto ? 'asr' : 'manual'}`
      return { key, code: t.languageCode, label, isAuto: auto, vssId: t.vssId || '' }
    })
    .filter((t) => {
      if (seen.has(t.key)) return false
      seen.add(t.key)
      return true
    })
}

export function countWords(segments) {
  if (!Array.isArray(segments)) return 0
  let total = 0
  for (const seg of segments) {
    const text = String(seg?.text || '').trim()
    if (text) total += text.split(/\s+/).length
  }
  return total
}

export function formatDurationSummary(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const hours = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  if (hours > 0) return `${hours}h ${mins}m`
  if (mins > 0) return `${mins}m`
  return `${s}s`
}

export function computeLibraryStats(items) {
  const rows = Array.isArray(items) ? items : []
  let starredCount = 0
  let totalDuration = 0
  let totalWords = 0
  const channelCounts = new Map()
  const languageCounts = new Map()

  for (const item of rows) {
    if (item.favorite) starredCount++
    totalDuration += Math.max(0, Number(item.duration) || 0)
    const words = Number.isFinite(item.word_count) ? item.word_count : countWords(item.segments)
    totalWords += words

    const channel = (item.channel || 'YouTube').trim()
    channelCounts.set(channel, (channelCounts.get(channel) || 0) + 1)

    const lang = (item.language || 'auto').split('-')[0]
    languageCounts.set(lang, (languageCounts.get(lang) || 0) + 1)
  }

  const topChannels = [...channelCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 6)

  const languageBreakdown = [...languageCounts.entries()]
    .map(([code, count]) => ({
      code,
      name: languageName(code),
      count,
      percent: rows.length ? Math.round((count / rows.length) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  return {
    totalCount: rows.length,
    starredCount,
    totalDuration,
    totalWords,
    estimatedReadMinutes: totalWords > 0 ? Math.max(1, Math.round(totalWords / 220)) : 0,
    channelCount: channelCounts.size,
    languageCount: languageCounts.size,
    topChannels,
    languageBreakdown,
  }
}

export function searchLibrarySegments(items, query, maxSnippetsPerDoc = 3) {
  const term = String(query || '').trim().toLowerCase()
  if (!term) return []
  const results = []
  for (const item of items || []) {
    const titleMatch = String(item.title || '').toLowerCase().includes(term)
    const channelMatch = String(item.channel || '').toLowerCase().includes(term)
    const snippets = []
    if (Array.isArray(item.segments)) {
      for (let i = 0; i < item.segments.length; i++) {
        const seg = item.segments[i]
        if (String(seg.text || '').toLowerCase().includes(term)) {
          snippets.push({ index: i, start: seg.start, text: seg.text })
          if (snippets.length >= maxSnippetsPerDoc) break
        }
      }
    }
    if (titleMatch || channelMatch || snippets.length > 0) {
      results.push({ item, titleMatch, channelMatch, snippets })
    }
  }
  return results
}
