import {
  formatTrackList,
  normalizeSegments,
  selectCaptionTrack,
} from '../../../src/shared/transcriptUtils.js'

export function extractJsonObjectAfter(source, markers) {
  const list = Array.isArray(markers) ? markers : [markers]
  for (const marker of list) {
    const idx = source.indexOf(marker)
    if (idx === -1) continue
    const start = source.indexOf('{', idx + marker.length)
    if (start === -1) continue

    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < source.length; i++) {
      const ch = source[i]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === '"') {
          inString = false
        }
        continue
      }
      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        depth++
      } else if (ch === '}') {
        depth--
        if (depth === 0) {
          const slice = source.slice(start, i + 1)
          try {
            return JSON.parse(slice)
          } catch {
            break
          }
        }
      }
    }
  }
  return null
}

export function extractInnertubeConfig(html) {
  const apiKey =
    html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1] ||
    html.match(/INNERTUBE_API_KEY['"]?\s*:\s*['"]([^'"]+)['"]/)?.[1] ||
    null
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/)?.[1] ||
    '2.20250101.00.00'
  return { apiKey, clientVersion }
}

export function findGetTranscriptParams(root, maxDepth = 16) {
  const stack = [{ node: root, depth: 0 }]
  const seen = new Set()

  while (stack.length) {
    const { node, depth } = stack.pop()
    if (!node || typeof node !== 'object' || depth > maxDepth) continue
    if (seen.has(node)) continue
    seen.add(node)

    if (typeof node.getTranscriptEndpoint?.params === 'string') {
      return node.getTranscriptEndpoint.params
    }

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push({ node: node[i], depth: depth + 1 })
      }
    } else {
      const keys = Object.keys(node)
      for (let i = keys.length - 1; i >= 0; i--) {
        stack.push({ node: node[keys[i]], depth: depth + 1 })
      }
    }
  }
  return null
}

export function parseJson3(json3) {
  if (!json3 || !Array.isArray(json3.events)) {
    throw new Error('Empty json3 caption payload')
  }
  const rows = json3.events
    .filter((e) => Array.isArray(e?.segs) && e.segs.length > 0)
    .map((e) => ({
      start: (Number(e.tStartMs) || 0) / 1000,
      dur: (Number(e.dDurationMs) || 0) / 1000,
      text: e.segs.map((s) => s?.utf8 || '').join(''),
    }))
  return normalizeSegments(rows)
}

function parseAttributes(raw) {
  const attrs = {}
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(raw))) {
    attrs[m[1]] = m[2]
  }
  return attrs
}

function stripXmlTags(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
}

export function parseTimedTextXml(xml) {
  const source = String(xml || '').trim()
  if (!source) throw new Error('Empty XML caption payload')

  const rows = []

  // srv1 format: <text start="12.34" dur="3.21">Caption</text>
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi
  let match
  while ((match = textRegex.exec(source))) {
    const attrs = parseAttributes(match[1])
    rows.push({
      start: Number(attrs.start),
      dur: Number(attrs.dur ?? attrs.d ?? 0),
      text: stripXmlTags(match[2]),
    })
  }

  // srv3 format: <p t="12340" d="3210"><s>Caption</s></p>
  if (!rows.length) {
    const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi
    while ((match = pRegex.exec(source))) {
      const attrs = parseAttributes(match[1])
      if (attrs.t == null) continue
      rows.push({
        start: Number(attrs.t) / 1000,
        dur: Number(attrs.d || 0) / 1000,
        text: stripXmlTags(match[2]),
      })
    }
  }

  return normalizeSegments(rows)
}

export function parseGetTranscriptResponse(payload) {
  const actions = payload?.actions
  if (!Array.isArray(actions)) throw new Error('No transcript actions returned')

  let rawSegments = null
  for (const action of actions) {
    const panel =
      action?.updateEngagementPanelAction?.content?.transcriptRenderer?.content
        ?.transcriptSearchPanelRenderer?.body?.transcriptSegmentListRenderer?.initialSegments ||
      action?.elementsCommand?.transformEntityCommand?.arguments
    if (Array.isArray(panel)) {
      rawSegments = panel
      break
    }
  }

  if (!Array.isArray(rawSegments) || !rawSegments.length) {
    throw new Error('No transcript segments found in get_transcript response')
  }

  const rows = rawSegments
    .map((entry) => entry?.transcriptSegmentRenderer)
    .filter(Boolean)
    .map((seg) => {
      const startMs = Number(seg.startMs)
      const endMs = Number(seg.endMs)
      const text =
        seg.snippet?.runs?.map((r) => r?.text || '').join('') ||
        seg.snippet?.simpleText ||
        ''
      return {
        start: startMs / 1000,
        dur: Number.isFinite(endMs) && endMs > startMs ? (endMs - startMs) / 1000 : 0,
        text,
      }
    })

  return normalizeSegments(rows)
}

export function parseCaptionPayload(rawText, hint = 'auto') {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) throw new Error('Empty caption response')

  if (hint === 'json3' || trimmed.startsWith('{')) {
    try {
      return parseJson3(JSON.parse(trimmed))
    } catch {
      // Fall through to XML if json3 parse fails
    }
  }

  return parseTimedTextXml(trimmed)
}

export function buildTranscriptResult({
  id,
  playerResponse,
  chosenTrack,
  segments,
  language,
  oembed = null,
  source = 'chrome',
}) {
  const details = playerResponse?.videoDetails || {}
  const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []
  const last = segments.at(-1)
  const fallbackDuration = last ? Math.ceil(last.start + last.duration) : 0
  const rawDuration = Number(details.lengthSeconds)
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.ceil(rawDuration) : fallbackDuration

  const resolvedLang =
    chosenTrack?.languageCode ||
    (language && language !== 'auto' ? language : details.defaultAudioLanguage || 'en')

  return {
    title: details.title || oembed?.title || `YouTube video ${id}`,
    channel: details.author || oembed?.author_name || 'YouTube',
    language: String(resolvedLang).replace('-orig', ''),
    duration,
    segments,
    available_tracks: formatTrackList(tracks),
    source,
  }
}

export function appendFmt(baseUrl, fmt) {
  const url = new URL(baseUrl)
  if (fmt) url.searchParams.set('fmt', fmt)
  else url.searchParams.delete('fmt')
  return url.toString()
}

export function isTrustedCaptionUrl(url) {
  return /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|googlevideo\.com)\//i.test(String(url || ''))
}

export async function fetchTrackTextDirect(baseUrl, signal) {
  if (!isTrustedCaptionUrl(baseUrl)) throw new Error('Untrusted caption track URL')

  // Try json3 first
  const jsonUrl = appendFmt(baseUrl, 'json3')
  try {
    const res = await fetch(jsonUrl, { signal, credentials: 'include' })
    if (res.ok) {
      const text = await res.text()
      if (text.trim()) {
        return parseCaptionPayload(text, 'json3')
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err
  }

  // Fallback to default XML (srv1/srv3)
  const xmlUrl = appendFmt(baseUrl, null)
  const xmlRes = await fetch(xmlUrl, { signal, credentials: 'include' })
  if (!xmlRes.ok) throw new Error(`Caption track returned ${xmlRes.status}`)
  const xmlText = await xmlRes.text()
  return parseCaptionPayload(xmlText, 'xml')
}

export async function fetchOembedMetadata(id, signal) {
  try {
    const res = await fetch(
      'https://www.youtube.com/oembed?format=json&url=' +
        encodeURIComponent(`https://www.youtube.com/watch?v=${id}`),
      { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000) },
    )
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

const INNERTUBE_CLIENTS = [
  {
    name: 'ANDROID',
    context: {
      client: {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        androidSdkVersion: 30,
        hl: 'en',
        gl: 'US',
      },
    },
  },
  {
    name: 'IOS',
    context: {
      client: {
        clientName: 'IOS',
        clientVersion: '20.10.4',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        hl: 'en',
        gl: 'US',
      },
    },
  },
]

export async function fetchPlayerViaInnerTube(id, signal) {
  let lastPlayer = null
  for (const client of INNERTUBE_CLIENTS) {
    signal?.throwIfAborted?.()
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: client.context,
          videoId: id,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
        signal,
      })
      if (!res.ok) continue
      const data = await res.json()
      if (!lastPlayer && data?.videoDetails) lastPlayer = data
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks
      if (Array.isArray(tracks) && tracks.length > 0) {
        return { playerResponse: data, clientName: client.name }
      }
    } catch (err) {
      if (signal?.aborted) throw err
    }
  }
  return { playerResponse: lastPlayer, clientName: null }
}

export async function fetchWatchHtmlData(id, signal) {
  const res = await fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, {
    credentials: 'include',
    signal,
  })
  if (!res.ok) throw new Error(`YouTube returned HTTP ${res.status}`)
  const html = await res.text()
  const playerResponse = extractJsonObjectAfter(html, [
    'var ytInitialPlayerResponse = ',
    'ytInitialPlayerResponse = ',
    '"ytInitialPlayerResponse":',
  ])
  const initialData = extractJsonObjectAfter(html, [
    'var ytInitialData = ',
    'ytInitialData = ',
  ])
  const { apiKey, clientVersion } = extractInnertubeConfig(html)
  return { playerResponse, initialData, apiKey, clientVersion }
}

export async function fetchViaGetTranscript({ params, apiKey, clientVersion, signal }) {
  if (!params || !apiKey) throw new Error('Missing get_transcript params')
  const res = await fetch(`https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: clientVersion || '2.20250101.00.00',
        },
      },
      params,
    }),
    signal,
  })
  if (!res.ok) throw new Error(`get_transcript returned ${res.status}`)
  const data = await res.json()
  return parseGetTranscriptResponse(data)
}

export async function extractInBackground(id, language, signal) {
  let sawCaptionTracks = false
  let bestPlayer = null

  // Strategy 2A: InnerTube ANDROID / IOS clients (often avoids web PoToken gating)
  const { playerResponse: mobilePlayer, clientName } = await fetchPlayerViaInnerTube(id, signal)
  if (mobilePlayer) bestPlayer = mobilePlayer

  const mobileTracks = mobilePlayer?.captions?.playerCaptionsTracklistRenderer?.captionTracks
  if (Array.isArray(mobileTracks) && mobileTracks.length > 0) {
    sawCaptionTracks = true
    const chosen = selectCaptionTrack(
      mobileTracks,
      language,
      mobilePlayer?.videoDetails?.defaultAudioLanguage,
    )
    if (chosen) {
      try {
        const segments = await fetchTrackTextDirect(chosen.baseUrl, signal)
        return buildTranscriptResult({
          id,
          playerResponse: mobilePlayer,
          chosenTrack: chosen,
          segments,
          language,
          source: `chrome-${(clientName || 'innertube').toLowerCase()}`,
        })
      } catch (err) {
        if (signal?.aborted) throw err
      }
    }
  }

  // Strategy 2B: Watch HTML ytInitialPlayerResponse + timedtext + get_transcript
  const watch = await fetchWatchHtmlData(id, signal)
  if (watch.playerResponse?.videoDetails?.videoId === id) {
    bestPlayer = watch.playerResponse
  }

  const webTracks = watch.playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks
  if (Array.isArray(webTracks) && webTracks.length > 0) {
    sawCaptionTracks = true
    const chosen = selectCaptionTrack(
      webTracks,
      language,
      watch.playerResponse?.videoDetails?.defaultAudioLanguage,
    )
    if (chosen) {
      try {
        const segments = await fetchTrackTextDirect(chosen.baseUrl, signal)
        return buildTranscriptResult({
          id,
          playerResponse: watch.playerResponse,
          chosenTrack: chosen,
          segments,
          language,
          source: 'chrome-watch',
        })
      } catch (err) {
        if (signal?.aborted) throw err
      }
    }
  }

  // Strategy 2C: InnerTube get_transcript endpoint from watch ytInitialData
  const transcriptParams = findGetTranscriptParams(watch.initialData)
  if (transcriptParams && watch.apiKey) {
    try {
      const segments = await fetchViaGetTranscript({
        params: transcriptParams,
        apiKey: watch.apiKey,
        clientVersion: watch.clientVersion,
        signal,
      })
      const oembed = bestPlayer?.videoDetails?.title ? null : await fetchOembedMetadata(id, signal)
      return buildTranscriptResult({
        id,
        playerResponse: bestPlayer,
        chosenTrack: null,
        segments,
        language,
        oembed,
        source: 'chrome-innertube-transcript',
      })
    } catch (err) {
      if (signal?.aborted) throw err
    }
  }

  const playability = bestPlayer?.playabilityStatus
  if (playability?.status && playability.status !== 'OK' && !sawCaptionTracks) {
    throw new Error(playability.reason || `Video unavailable (${playability.status}).`)
  }

  if (sawCaptionTracks) {
    const error = new Error(
      'YouTube required an active browser tab session to download captions for this video.',
    )
    error.code = 'NEEDS_TAB'
    throw error
  }

  throw new Error('No captions or transcript were found for this video.')
}
