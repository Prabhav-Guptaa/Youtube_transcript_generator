import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  LoaderCircle,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react'
import { useAppearance } from '../../../src/Appearance'
import Toggle from '../../../src/Toggle'
import {
  clock,
  countWords,
  extensionDefaults,
  languageName,
  serialize,
} from '../../../src/shared/transcriptUtils'
import {
  fetchTranscriptFromChrome,
  getActiveYouTubeTabs,
  getTabPlaybackTime,
  openDashboard,
  seekYouTubeTab,
} from '../lib/extensionClient'
import {
  appearanceStorageAdapter,
  loadStudioState,
  normalizeDoc,
  saveTranscript,
  subscribeLibraryChanges,
} from '../lib/storage'

export default function SidePanelApp() {
  useAppearance(appearanceStorageAdapter)
  const [prefs, setPrefs] = useState(extensionDefaults)
  const [items, setItems] = useState([])
  const [activeTab, setActiveTab] = useState(null)
  const [doc, setDoc] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [matchIdx, setMatchIdx] = useState(0)
  const [follow, setFollow] = useState(true)
  const [activeLine, setActiveLine] = useState(-1)
  const [toast, setToast] = useState('')
  const listRef = useRef(null)
  const activeVideoRef = useRef(null)

  async function refreshActiveTab() {
    const tabs = await getActiveYouTubeTabs().catch(() => [])
    const top = tabs[0] || null
    setActiveTab(top)
    return top
  }

  useEffect(() => {
    loadStudioState()
      .then(([rows, settings]) => {
        setItems(rows)
        setPrefs(settings)
      })
      .catch(() => {})
    refreshActiveTab()

    const unsub = subscribeLibraryChanges(({ items: nextItems, prefs: nextPrefs }) => {
      if (nextItems) setItems(nextItems)
      if (nextPrefs) setPrefs(nextPrefs)
    })

    const onTabChange = () => refreshActiveTab()
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.onActivated.addListener(onTabChange)
      chrome.tabs.onUpdated.addListener(onTabChange)
      chrome.tabs.onRemoved.addListener(onTabChange)
    }
    return () => {
      unsub()
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.onActivated.removeListener(onTabChange)
        chrome.tabs.onUpdated.removeListener(onTabChange)
        chrome.tabs.onRemoved.removeListener(onTabChange)
      }
    }
  }, [])

  // Load saved transcript if current active YouTube video is already in library
  useEffect(() => {
    if (!activeTab?.videoId) return
    const saved = items.find((i) => i.video_id === activeTab.videoId) || null
    if (activeVideoRef.current !== activeTab.videoId) {
      activeVideoRef.current = activeTab.videoId
      setError('')
      setActiveLine(-1)
      setQuery('')
      setDoc(saved)
      return
    }
    if (!doc && saved) {
      setDoc(saved)
    }
  }, [activeTab?.videoId, items, doc])

  // Poll playback position of active YouTube video
  useEffect(() => {
    if (!doc?.video_id) return
    let alive = true
    const poll = async () => {
      try {
        const state = await getTabPlaybackTime(doc.video_id)
        if (!alive || !state?.ok || !Number.isFinite(state.currentTime)) return
        setActiveLine(doc.segments.findLastIndex((s) => s.start <= state.currentTime))
      } catch {
        // Ignore when tab is unavailable
      }
    }
    poll()
    const timer = setInterval(poll, 700)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [doc?.video_id, doc?.segments])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3200)
    return () => clearTimeout(timer)
  }, [toast])

  const term = query.trim().toLowerCase()
  const matches = useMemo(
    () =>
      term && doc?.segments
        ? doc.segments.flatMap((s, i) => (s.text.toLowerCase().includes(term) ? [i] : []))
        : [],
    [term, doc],
  )
  const target = term ? matches[matchIdx] : follow ? activeLine : -1

  useEffect(() => {
    if (target == null || target < 0 || !listRef.current) return
    const row = listRef.current.children[target]
    if (row) {
      listRef.current.scrollTo({
        top: row.offsetTop - listRef.current.clientHeight / 3,
        behavior: 'smooth',
      })
    }
  }, [target])

  async function fetchCurrent() {
    const tab = activeTab || (await refreshActiveTab())
    if (!tab?.videoId) {
      setError('Open a YouTube video tab to capture its transcript.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await fetchTranscriptFromChrome({
        id: tab.videoId,
        language: prefs.language,
        tabId: tab.tabId,
      })
      const existing = items.find((i) => i.video_id === tab.videoId)
      const nextDoc = normalizeDoc({
        ...result,
        id: existing?.id || crypto.randomUUID(),
        video_id: tab.videoId,
        favorite: existing?.favorite || false,
        updated_at: new Date().toISOString(),
      })
      setDoc(nextDoc)
      if (prefs.autosave) {
        const nextList = await saveTranscript(nextDoc, 'save')
        setItems(nextList)
      }
    } catch (err) {
      setError(err.message || 'Could not fetch transcript from YouTube.')
    } finally {
      setLoading(false)
    }
  }

  async function copyTranscript() {
    if (!doc) return
    await navigator.clipboard.writeText(serialize(doc.segments, 'txt', prefs.timestamps))
    setToast('Copied to clipboard')
  }

  function exportTranscript() {
    if (!doc) return
    const fmt = prefs.format || 'txt'
    const blob = new Blob([serialize(doc.segments, fmt, prefs.timestamps, doc)], {
      type: 'text/plain;charset=utf-8',
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${doc.title.replace(/[<>:"/\\|?*]/g, '').slice(0, 80) || 'transcript'}.${fmt}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 3000)
  }

  async function toggleStar() {
    if (!doc) return
    const updated = { ...doc, favorite: !doc.favorite }
    setDoc(updated)
    const nextList = await saveTranscript(updated, 'save')
    setItems(nextList)
  }

  return (
    <div className="sidepanel-shell">
      <header className="sidepanel-header">
        <div className="between">
          <div className="popup-brand">
            <img src="/assets/studio.svg" alt="" />
            <span>Transcript Studio</span>
          </div>
          <button
            className="outline"
            onClick={() => openDashboard(doc ? { docId: doc.id } : {})}
          >
            Dashboard <ArrowUpRight size={15} />
          </button>
        </div>
      </header>

      <div className="sidepanel-video">
        {activeTab ? (
          <>
            <div className="between">
              <span className="pill-live">
                <Radio size={12} />
                Active YouTube tab
              </span>
              <button
                className="icon"
                aria-label="Refresh tab"
                onClick={refreshActiveTab}
              >
                <RefreshCw size={15} />
              </button>
            </div>
            <strong style={{ fontSize: '0.9286rem' }}>{activeTab.title || activeTab.videoId}</strong>
            <div className="actions" style={{ justifyContent: 'flex-start' }}>
              <button className="primary" disabled={loading} onClick={fetchCurrent}>
                {loading ? <LoaderCircle size={15} className="spinner" style={{ margin: 0 }} /> : <Sparkles size={15} />}
                {doc ? 'Refresh transcript' : 'Fetch transcript'}
              </button>
              {doc && (
                <>
                  <button className="outline" title="Copy" onClick={copyTranscript}>
                    <Copy size={15} />
                  </button>
                  <button className="outline" title="Export" onClick={exportTranscript}>
                    <Download size={15} />
                  </button>
                  <button
                    className={'outline ' + (doc.favorite ? 'blue' : '')}
                    title={doc.favorite ? 'Unstar' : 'Star'}
                    onClick={toggleStar}
                  >
                    <Star size={15} fill={doc.favorite ? 'currentColor' : 'none'} />
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <p>Switch to a YouTube video tab or open the Dashboard to paste a link.</p>
        )}
        {error && (
          <div className="error" role="alert" style={{ marginTop: 4, padding: 10 }}>
            {error}
          </div>
        )}
      </div>

      {doc && (
        <>
          <div className="sidepanel-tools">
            <div className="search" style={{ flex: 1 }}>
              <Search size={15} />
              <input
                type="search"
                aria-label="Search transcript"
                placeholder="Search captions…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setMatchIdx(0)
                }}
              />
              {term && (
                <>
                  <small>
                    {matches.length ? matchIdx + 1 : 0}/{matches.length}
                  </small>
                  <button
                    className="icon"
                    disabled={!matches.length}
                    onClick={() =>
                      setMatchIdx((matchIdx - 1 + matches.length) % matches.length)
                    }
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    className="icon"
                    disabled={!matches.length}
                    onClick={() => setMatchIdx((matchIdx + 1) % matches.length)}
                  >
                    <ChevronDown size={15} />
                  </button>
                </>
              )}
            </div>
            {!term && (
              <label style={{ fontSize: '0.8571rem' }}>
                Follow
                <Toggle label="Follow playback" value={follow} set={setFollow} />
              </label>
            )}
          </div>
          <div
            style={{
              padding: '6px 14px',
              borderBottom: '1px solid var(--line)',
              fontSize: '0.7857rem',
              color: 'var(--muted)',
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>{languageName(doc.language)}</span>
            <span>
              {countWords(doc.segments).toLocaleString()} words · {doc.segments.length} lines
            </span>
          </div>
          <div ref={listRef} className="sidepanel-lines">
            {doc.segments.map((seg, i) => (
              <div key={i} className={'line ' + (i === target ? 'active' : '')}>
                <button
                  className="time"
                  onClick={() => seekYouTubeTab(doc.video_id, seg.start, false)}
                >
                  {clock(seg.start)}
                </button>
                <span>{seg.text}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
