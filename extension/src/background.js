import { normalizeSegments, selectCaptionTrack, videoId } from '../../src/shared/transcriptUtils.js'
import {
  buildTranscriptResult,
  extractInBackground,
  fetchOembedMetadata,
  parseCaptionPayload,
  parseGetTranscriptResponse,
} from './lib/youtubeExtractor.js'

// Self-contained function serialized into YouTube's MAIN world via chrome.scripting.executeScript
async function mainWorldExtractYouTube(targetId, preferredLanguage) {
  const isAuto = (t) => t?.kind === 'asr' || String(t?.vssId || '').startsWith('a.')

  function pickTrack(tracks, lang, defaultLang) {
    if (!Array.isArray(tracks) || !tracks.length) return null
    const valid = tracks.filter((t) => t && t.baseUrl && t.languageCode)
    if (!valid.length) return null

    const matchPool = (code) => {
      if (!code) return null
      const lower = code.toLowerCase()
      const base = lower.split('-')[0]
      const exact = valid.filter((t) => t.languageCode.toLowerCase() === lower)
      const prefix = valid.filter((t) => t.languageCode.toLowerCase().split('-')[0] === base)
      return (
        exact.find((t) => !isAuto(t)) ||
        prefix.find((t) => !isAuto(t)) ||
        exact[0] ||
        prefix[0] ||
        null
      )
    }

    if (lang && lang !== 'auto') {
      const direct = matchPool(lang)
      if (direct) return direct
    }
    if (defaultLang) {
      const def = matchPool(defaultLang)
      if (def) return def
    }
    const manual = valid.find((t) => !isAuto(t))
    if (lang === 'auto' && manual) return manual
    const en = matchPool('en')
    return en || valid[0]
  }

  function extractJsonAfter(source, markers) {
    for (const marker of markers) {
      const idx = source.indexOf(marker)
      if (idx === -1) continue
      const start = source.indexOf('{', idx + marker.length)
      if (start === -1) continue
      let depth = 0
      let inStr = false
      let esc = false
      for (let i = start; i < source.length; i++) {
        const ch = source[i]
        if (inStr) {
          if (esc) esc = false
          else if (ch === '\\') esc = true
          else if (ch === '"') inStr = false
          continue
        }
        if (ch === '"') inStr = true
        else if (ch === '{') depth++
        else if (ch === '}') {
          depth--
          if (depth === 0) {
            try {
              return JSON.parse(source.slice(start, i + 1))
            } catch {
              break
            }
          }
        }
      }
    }
    return null
  }

  function findTranscriptParams(root) {
    const stack = [{ node: root, depth: 0 }]
    const seen = new Set()
    while (stack.length) {
      const { node, depth } = stack.pop()
      if (!node || typeof node !== 'object' || depth > 16 || seen.has(node)) continue
      seen.add(node)
      if (typeof node.getTranscriptEndpoint?.params === 'string') {
        return node.getTranscriptEndpoint.params
      }
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], depth: depth + 1 })
      } else {
        for (const k of Object.keys(node)) stack.push({ node: node[k], depth: depth + 1 })
      }
    }
    return null
  }

  let playerResponse = null
  let initialData = window.ytInitialData || null

  const moviePlayer = document.querySelector('#movie_player')
  const liveResp = moviePlayer?.getPlayerResponse?.()
  if (liveResp?.videoDetails?.videoId === targetId) {
    playerResponse = liveResp
  } else if (window.ytInitialPlayerResponse?.videoDetails?.videoId === targetId) {
    playerResponse = window.ytInitialPlayerResponse
  }

  let apiKey = window.ytcfg?.get?.('INNERTUBE_API_KEY') || null
  let innertubeContext = window.ytcfg?.get?.('INNERTUBE_CONTEXT') || null

  const hasTracks =
    Array.isArray(playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks) &&
    playerResponse.captions.playerCaptionsTracklistRenderer.captionTracks.length > 0

  if (!playerResponse || !hasTracks) {
    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${targetId}&hl=en`, {
        credentials: 'include',
      })
      if (res.ok) {
        const html = await res.text()
        const parsedPlayer = extractJsonAfter(html, [
          'var ytInitialPlayerResponse = ',
          'ytInitialPlayerResponse = ',
        ])
        if (parsedPlayer?.videoDetails?.videoId === targetId) {
          playerResponse = parsedPlayer
        }
        const parsedData = extractJsonAfter(html, ['var ytInitialData = ', 'ytInitialData = '])
        if (parsedData) initialData = parsedData
        if (!apiKey) {
          apiKey = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1] || null
        }
      }
    } catch {
      // Continue with whatever playerResponse was available
    }
  }

  const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []
  const chosenTrack = pickTrack(
    tracks,
    preferredLanguage,
    playerResponse?.videoDetails?.defaultAudioLanguage,
  )

  if (chosenTrack?.baseUrl) {
    try {
      const urlJson = new URL(chosenTrack.baseUrl)
      urlJson.searchParams.set('fmt', 'json3')
      const res = await fetch(urlJson.toString(), { credentials: 'include' })
      if (res.ok) {
        const text = await res.text()
        if (text.trim()) {
          return {
            ok: true,
            mode: 'json3',
            rawText: text,
            playerResponse,
            chosenTrack,
          }
        }
      }
    } catch {
      // Fallback to XML
    }

    try {
      const urlXml = new URL(chosenTrack.baseUrl)
      urlXml.searchParams.delete('fmt')
      const res = await fetch(urlXml.toString(), { credentials: 'include' })
      if (res.ok) {
        const text = await res.text()
        if (text.trim()) {
          return {
            ok: true,
            mode: 'xml',
            rawText: text,
            playerResponse,
            chosenTrack,
          }
        }
      }
    } catch {
      // Fallback to get_transcript
    }
  }

  const params = findTranscriptParams(initialData)
  if (params && apiKey) {
    try {
      const res = await fetch(
        `https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: innertubeContext || {
              client: { clientName: 'WEB', clientVersion: '2.20250101.00.00' },
            },
            params,
          }),
        },
      )
      if (res.ok) {
        const payload = await res.json()
        return {
          ok: true,
          mode: 'get_transcript',
          payload,
          playerResponse,
          chosenTrack,
        }
      }
    } catch {
      // Fall through to DOM extraction
    }
  }

  return {
    ok: false,
    playerResponse,
    hasTracks: tracks.length > 0,
  }
}

async function extractFromTab(tabId, id, language) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: mainWorldExtractYouTube,
    args: [id, language],
  })

  const data = results?.[0]?.result
  if (data?.ok) {
    if (data.mode === 'get_transcript') {
      const segments = parseGetTranscriptResponse(data.payload)
      const oembed = data.playerResponse?.videoDetails?.title
        ? null
        : await fetchOembedMetadata(id)
      return buildTranscriptResult({
        id,
        playerResponse: data.playerResponse,
        chosenTrack: data.chosenTrack,
        segments,
        language,
        oembed,
        source: 'chrome-tab-innertube',
      })
    }

    const segments = parseCaptionPayload(data.rawText, data.mode)
    return buildTranscriptResult({
      id,
      playerResponse: data.playerResponse,
      chosenTrack: data.chosenTrack,
      segments,
      language,
      source: 'chrome-tab-timedtext',
    })
  }

  // Strategy 3B: Native DOM transcript panel fallback via content script
  try {
    const domResult = await chrome.tabs.sendMessage(tabId, {
      type: 'EXTRACT_TRANSCRIPT_DOM',
      videoId: id,
    })
    if (domResult?.ok && Array.isArray(domResult.rows) && domResult.rows.length) {
      const segments = normalizeSegments(domResult.rows)
      const oembed = data?.playerResponse?.videoDetails?.title
        ? null
        : await fetchOembedMetadata(id)
      return buildTranscriptResult({
        id,
        playerResponse: data?.playerResponse || null,
        chosenTrack: selectCaptionTrack(
          data?.playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [],
          language,
        ),
        segments,
        language,
        oembed,
        source: 'chrome-tab-dom',
      })
    }
  } catch {
    // Content script may not be ready on older tabs
  }

  return null
}

async function findYouTubeTabs() {
  const tabs = await chrome.tabs.query({
    url: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
  })
  const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  const activeId = activeTabs[0]?.id

  return tabs
    .map((tab) => ({
      tabId: tab.id,
      windowId: tab.windowId,
      active: tab.id === activeId || tab.active,
      title: String(tab.title || '').replace(/\s*-\s*YouTube$/i, '').trim(),
      url: tab.url,
      videoId: videoId(tab.url),
    }))
    .filter((t) => !!t.videoId)
    .sort((a, b) => Number(b.active) - Number(a.active))
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const tab = await chrome.tabs.get(tabId)
  if (tab.status === 'complete') return
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated)
      resolve()
    }, timeoutMs)
    function onUpdated(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
  })
}

async function handleFetchTranscript({ id, language = 'auto', tabId = null, openTabIfNeeded = false }) {
  if (!id || !/^[\w-]{11}$/.test(id)) {
    throw new Error('Enter a valid YouTube video, Shorts, or live recording link.')
  }

  const ytTabs = await findYouTubeTabs()
  const matchingTab =
    (tabId && ytTabs.find((t) => t.tabId === tabId && t.videoId === id)) ||
    ytTabs.find((t) => t.videoId === id)

  if (matchingTab) {
    try {
      const fromTab = await extractFromTab(matchingTab.tabId, id, language)
      if (fromTab) return fromTab
    } catch {
      // Fall through to background fetch
    }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30000)
  try {
    return await extractInBackground(id, language, controller.signal)
  } catch (err) {
    if (err.code === 'NEEDS_TAB' && openTabIfNeeded) {
      const created = await chrome.tabs.create({
        url: `https://www.youtube.com/watch?v=${id}`,
        active: false,
      })
      await waitForTabComplete(created.id)
      // Give YouTube player a brief moment to initialize #movie_player
      await new Promise((r) => setTimeout(r, 1200))
      const fromNewTab = await extractFromTab(created.id, id, language)
      if (fromNewTab) return fromNewTab
    }
    throw err
  } finally {
    clearTimeout(timeout)
  }
}

async function openOrFocusDashboard(params = {}) {
  const baseUrl = chrome.runtime.getURL('dashboard.html')
  const query = new URLSearchParams()
  if (params.video) query.set('video', params.video)
  if (params.docId) query.set('doc', params.docId)
  if (params.auto) query.set('auto', '1')
  const targetUrl = query.toString() ? `${baseUrl}?${query.toString()}` : baseUrl

  const existing = await chrome.tabs.query({ url: [`${baseUrl}*`] })
  if (existing.length) {
    const tab = existing[0]
    await chrome.tabs.update(tab.id, { active: true, url: query.toString() ? targetUrl : undefined })
    await chrome.windows.update(tab.windowId, { focused: true })
    return { tabId: tab.id }
  }
  const created = await chrome.tabs.create({ url: targetUrl })
  return { tabId: created.id }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false

  if (message.type === 'GET_ACTIVE_YOUTUBE_TABS') {
    findYouTubeTabs()
      .then((tabs) => sendResponse({ ok: true, tabs }))
      .catch((err) => sendResponse({ ok: false, error: err.message }))
    return true
  }

  if (message.type === 'FETCH_TRANSCRIPT') {
    handleFetchTranscript(message)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err.message || 'Could not retrieve captions from YouTube.',
          code: err.code || 'FETCH_FAILED',
        }),
      )
    return true
  }

  if (message.type === 'GET_TAB_PLAYBACK_TIME') {
    findYouTubeTabs()
      .then(async (tabs) => {
        const match = tabs.find((t) => t.videoId === message.videoId)
        if (!match) return sendResponse({ ok: false, connected: false })
        try {
          const state = await chrome.tabs.sendMessage(match.tabId, { type: 'GET_VIDEO_STATE' })
          sendResponse({ ok: true, connected: true, tabId: match.tabId, ...state })
        } catch {
          sendResponse({ ok: false, connected: false })
        }
      })
      .catch(() => sendResponse({ ok: false, connected: false }))
    return true
  }

  if (message.type === 'SEEK_YOUTUBE_TAB') {
    findYouTubeTabs()
      .then(async (tabs) => {
        const match = tabs.find((t) => t.videoId === message.videoId)
        if (!match) {
          const tab = await chrome.tabs.create({
            url: `https://www.youtube.com/watch?v=${message.videoId}&t=${Math.floor(message.seconds)}s`,
          })
          return sendResponse({ ok: true, opened: true, tabId: tab.id })
        }
        await chrome.tabs.sendMessage(match.tabId, {
          type: 'SEEK_TO',
          seconds: message.seconds,
          play: true,
        })
        if (message.focusTab) {
          await chrome.tabs.update(match.tabId, { active: true })
          await chrome.windows.update(match.windowId, { focused: true })
        }
        sendResponse({ ok: true, opened: false, tabId: match.tabId })
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }))
    return true
  }

  if (message.type === 'OPEN_DASHBOARD') {
    openOrFocusDashboard(message)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err.message }))
    return true
  }

  return false
})
