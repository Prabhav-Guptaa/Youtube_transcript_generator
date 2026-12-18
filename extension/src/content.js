(() => {
  const BUTTON_ID = 'yt-transcript-studio-btn'
  const PREFS_KEY = 'studio.preferences'
  let showButton = true

  function parseVideoId(href) {
    try {
      const link = new URL(href)
      const host = link.hostname.replace(/^(www\.|m\.|music\.)/, '')
      const [, type, video] = link.pathname.split('/')
      let id = null
      if (host === 'youtu.be') id = type
      else if (host === 'youtube.com') {
        if (type === 'watch') id = link.searchParams.get('v')
        else if (['live', 'shorts', 'embed'].includes(type)) id = video
      }
      return id && /^[\w-]{11}$/.test(id) ? id : null
    } catch {
      return null
    }
  }

  function parseTimestampToSeconds(raw) {
    const parts = String(raw || '')
      .trim()
      .split(':')
      .map((p) => Number(p))
    if (parts.some((n) => !Number.isFinite(n))) return NaN
    if (parts.length === 2) return parts[0] * 60 + parts[1]
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return NaN
  }

  function readDomSegments() {
    const renderers = document.querySelectorAll('ytd-transcript-segment-renderer')
    if (!renderers.length) return []
    const rows = []
    renderers.forEach((el) => {
      const ts = el.querySelector('.segment-timestamp')?.textContent?.trim()
      const text = el.querySelector('.segment-text')?.textContent?.trim()
      const start = parseTimestampToSeconds(ts)
      if (text && Number.isFinite(start)) {
        rows.push({ start, dur: 0, text })
      }
    })
    return rows
  }

  async function extractTranscriptFromDom() {
    const existing = readDomSegments()
    if (existing.length) return existing

    const openBtn =
      document.querySelector('ytd-video-description-transcript-section-renderer button') ||
      document.querySelector('button[aria-label*="Show transcript" i]') ||
      document.querySelector('button[aria-label*="transcript" i]')

    if (!openBtn) return []
    openBtn.click()

    const deadline = Date.now() + 4500
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250))
      const rows = readDomSegments()
      if (rows.length) return rows
    }
    return []
  }

  function removeButton() {
    document.getElementById(BUTTON_ID)?.remove()
  }

  function ensureButton() {
    if (!showButton) {
      removeButton()
      return
    }
    const id = parseVideoId(location.href)
    if (!id || !location.pathname.startsWith('/watch')) {
      removeButton()
      return
    }
    if (document.getElementById(BUTTON_ID)) return

    const host =
      document.querySelector('#top-level-buttons-computed') ||
      document.querySelector('ytd-watch-metadata #actions-inner #top-row') ||
      document.querySelector('ytd-watch-metadata #actions')

    if (!host) return

    const btn = document.createElement('button')
    btn.id = BUTTON_ID
    btn.type = 'button'
    btn.title = 'Open in YouTube Transcript Studio'
    btn.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:6px',
      'height:36px',
      'padding:0 14px',
      'margin-left:8px',
      'border-radius:18px',
      'border:1px solid rgba(29,78,216,0.28)',
      'background:#1d4ed8',
      'color:#ffffff',
      'font-family:inherit',
      'font-size:13px',
      'font-weight:600',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';')

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', '15')
    svg.setAttribute('height', '15')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2.2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p1.setAttribute('d', 'M4 6h16M4 12h16M4 18h10')
    svg.appendChild(p1)

    const label = document.createElement('span')
    label.textContent = 'Transcript Studio'
    btn.append(svg, label)

    btn.addEventListener('click', () => {
      const currentId = parseVideoId(location.href)
      if (!currentId) return
      chrome.runtime.sendMessage({
        type: 'OPEN_DASHBOARD',
        video: currentId,
        auto: true,
      })
    })

    host.appendChild(btn)
  }

  chrome.storage.local.get(PREFS_KEY, (res) => {
    if (res?.[PREFS_KEY]?.showYoutubeButton === false) {
      showButton = false
      removeButton()
    } else {
      ensureButton()
    }
  })

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[PREFS_KEY]) return
    showButton = changes[PREFS_KEY].newValue?.showYoutubeButton !== false
    if (showButton) ensureButton()
    else removeButton()
  })

  window.addEventListener('yt-navigate-finish', () => {
    removeButton()
    setTimeout(ensureButton, 450)
  })

  let ensureTimer = null
  const observer = new MutationObserver(() => {
    if (!showButton || !location.pathname.startsWith('/watch') || document.getElementById(BUTTON_ID)) {
      return
    }
    if (ensureTimer) return
    ensureTimer = setTimeout(() => {
      ensureTimer = null
      ensureButton()
    }, 250)
  })
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true })
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false

    if (msg.type === 'GET_VIDEO_STATE') {
      const video =
        document.querySelector('video.html5-main-video') || document.querySelector('video')
      sendResponse({
        videoId: parseVideoId(location.href),
        currentTime: video ? Number(video.currentTime) || 0 : 0,
        duration: video && Number.isFinite(video.duration) ? video.duration : 0,
        paused: video ? video.paused : true,
        title: document.title.replace(/\s*-\s*YouTube$/i, '').trim(),
      })
      return false
    }

    if (msg.type === 'SEEK_TO') {
      const video =
        document.querySelector('video.html5-main-video') || document.querySelector('video')
      if (!video) {
        sendResponse({ ok: false })
        return false
      }
      video.currentTime = Math.max(0, Number(msg.seconds) || 0)
      if (msg.play) video.play().catch(() => {})
      sendResponse({ ok: true, currentTime: video.currentTime })
      return false
    }

    if (msg.type === 'EXTRACT_TRANSCRIPT_DOM') {
      if (parseVideoId(location.href) !== msg.videoId) {
        sendResponse({ ok: false, rows: [] })
        return false
      }
      extractTranscriptFromDom()
        .then((rows) => sendResponse({ ok: rows.length > 0, rows }))
        .catch(() => sendResponse({ ok: false, rows: [] }))
      return true
    }

    return false
  })
})()
