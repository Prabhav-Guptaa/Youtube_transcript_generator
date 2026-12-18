import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, Radio } from 'lucide-react'

export function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      reject(new Error('Chrome extension runtime is unavailable.'))
      return
    }
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message))
        return
      }
      resolve(response)
    })
  })
}

export async function getActiveYouTubeTabs() {
  const res = await sendRuntimeMessage({ type: 'GET_ACTIVE_YOUTUBE_TABS' })
  if (!res?.ok) return []
  return res.tabs || []
}

export async function fetchTranscriptFromChrome({
  id,
  language = 'auto',
  tabId = null,
  openTabIfNeeded = false,
}) {
  const res = await sendRuntimeMessage({
    type: 'FETCH_TRANSCRIPT',
    id,
    language,
    tabId,
    openTabIfNeeded,
  })
  if (!res?.ok) {
    const err = new Error(res?.error || 'Could not retrieve captions from YouTube.')
    err.code = res?.code
    throw err
  }
  return res.result
}

export async function openDashboard(params = {}) {
  return sendRuntimeMessage({ type: 'OPEN_DASHBOARD', ...params })
}

export async function seekYouTubeTab(videoId, seconds, focusTab = false) {
  return sendRuntimeMessage({ type: 'SEEK_YOUTUBE_TAB', videoId, seconds, focusTab })
}

export async function getTabPlaybackTime(videoId) {
  return sendRuntimeMessage({ type: 'GET_TAB_PLAYBACK_TIME', videoId })
}

export function useExtensionPlayer(id, lines, notify) {
  const iframeRef = useRef(null)
  const linesRef = useRef(lines)
  const embedFailedRef = useRef(false)
  const [active, setActive] = useState(-1)
  const [tabConnected, setTabConnected] = useState(false)
  const [embedFailed, setEmbedFailed] = useState(false)

  linesRef.current = lines
  embedFailedRef.current = embedFailed

  useEffect(() => {
    setActive(-1)
    setEmbedFailed(false)
    embedFailedRef.current = false
    let alive = true

    async function poll() {
      if (!alive) return
      const currentLines = linesRef.current || []
      try {
        const res = await getTabPlaybackTime(id)
        if (!alive) return
        if (res?.ok && res.connected) {
          setTabConnected(true)
          if (Number.isFinite(res.currentTime)) {
            setActive(currentLines.findLastIndex((line) => line.start <= res.currentTime))
          }
          return
        }
        setTabConnected(false)
      } catch {
        if (alive) setTabConnected(false)
      }

      if (iframeRef.current?.contentWindow && !embedFailedRef.current) {
        iframeRef.current.contentWindow.postMessage(
          JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
          '*',
        )
      }
    }

    function onMessage(event) {
      if (
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://www.youtube.com'
      ) {
        return
      }
      let data = event.data
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data)
        } catch {
          return
        }
      }
      if (!data || typeof data !== 'object') return
      if (data.event === 'onError') {
        setEmbedFailed(true)
        embedFailedRef.current = true
      }
      if (data.event === 'infoDelivery' && Number.isFinite(data.info?.currentTime)) {
        const currentLines = linesRef.current || []
        setActive(currentLines.findLastIndex((line) => line.start <= data.info.currentTime))
      }
    }

    window.addEventListener('message', onMessage)
    poll()
    const timer = setInterval(poll, 700)

    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('message', onMessage)
    }
  }, [id])

  async function seek(start) {
    const currentLines = linesRef.current || []
    if (tabConnected) {
      try {
        await seekYouTubeTab(id, start, false)
        setActive(currentLines.findLastIndex((line) => line.start <= start))
        return
      } catch {
        // Fallback below
      }
    }
    if (!embedFailedRef.current && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [start, true] }),
        '*',
      )
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*',
      )
      setActive(currentLines.findLastIndex((line) => line.start <= start))
      return
    }
    notify?.('Opening video timestamp in YouTube…')
    await seekYouTubeTab(id, start, true).catch(() => {
      window.open(
        `https://www.youtube.com/watch?v=${id}&t=${Math.floor(start)}s`,
        '_blank',
        'noopener',
      )
    })
  }

  function renderMedia() {
    return (
      <div className="ext-media-box">
        {tabConnected && (
          <div className="tab-sync-pill" title="Timestamps control your open YouTube tab directly">
            <Radio size={14} />
            <span>Synced with open YouTube tab</span>
            <button
              type="button"
              className="link"
              onClick={() => seekYouTubeTab(id, 0, true)}
            >
              Focus tab
            </button>
          </div>
        )}
        {embedFailed ? (
          <a
            className="player ext-thumb-fallback"
            href={`https://www.youtube.com/watch?v=${id}`}
            target="_blank"
            rel="noreferrer"
          >
            <img alt="" src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} />
            <span className="ext-thumb-overlay">
              <ExternalLink size={16} />
              Watch on YouTube
            </span>
          </a>
        ) : (
          <div className="player">
            <iframe
              ref={iframeRef}
              title={`YouTube video ${id}`}
              src={`https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&playsinline=1&rel=0`}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              onLoad={() => {
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                  '*',
                )
              }}
            />
          </div>
        )}
      </div>
    )
  }

  return { active, seek, renderMedia, tabConnected }
}
