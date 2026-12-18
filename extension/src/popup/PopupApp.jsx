import React, { useEffect, useState } from 'react'
import {
  ArrowRight,
  Copy,
  LayoutDashboard,
  LoaderCircle,
  PanelRight,
  Radio,
  Sparkles,
} from 'lucide-react'
import { useAppearance } from '../../../src/Appearance'
import {
  clock,
  extensionDefaults,
  languageName,
  serialize,
} from '../../../src/shared/transcriptUtils'
import {
  fetchTranscriptFromChrome,
  getActiveYouTubeTabs,
  openDashboard,
} from '../lib/extensionClient'
import {
  appearanceStorageAdapter,
  loadStudioState,
  normalizeDoc,
  saveTranscript,
} from '../lib/storage'

export default function PopupApp() {
  useAppearance(appearanceStorageAdapter)
  const [prefs, setPrefs] = useState(extensionDefaults)
  const [items, setItems] = useState([])
  const [activeTab, setActiveTab] = useState(null)
  const [previewDoc, setPreviewDoc] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    loadStudioState()
      .then(([rows, settings]) => {
        setItems(rows)
        setPrefs(settings)
      })
      .catch(() => {})
    getActiveYouTubeTabs()
      .then((tabs) => setActiveTab(tabs[0] || null))
      .catch(() => {})
  }, [])

  async function capture(copyAfter = false) {
    if (!activeTab?.videoId) return
    setLoading(true)
    setError('')
    setStatus('')
    try {
      const result = await fetchTranscriptFromChrome({
        id: activeTab.videoId,
        language: prefs.language,
        tabId: activeTab.tabId,
      })
      const existing = items.find((i) => i.video_id === activeTab.videoId)
      const doc = normalizeDoc({
        ...result,
        id: existing?.id || crypto.randomUUID(),
        video_id: activeTab.videoId,
        favorite: existing?.favorite || false,
        updated_at: new Date().toISOString(),
      })
      setPreviewDoc(doc)
      if (prefs.autosave) {
        const nextList = await saveTranscript(doc, 'save')
        setItems(nextList)
      }
      if (copyAfter) {
        await navigator.clipboard.writeText(serialize(doc.segments, 'txt', prefs.timestamps))
        setStatus('Transcript fetched & copied!')
      } else {
        setStatus(`Fetched ${doc.segments.length} lines (${languageName(doc.language)})`)
      }
    } catch (err) {
      setError(err.message || 'Could not fetch transcript.')
    } finally {
      setLoading(false)
    }
  }

  async function launchSidePanel() {
    if (typeof chrome !== 'undefined' && chrome.sidePanel?.open && chrome.windows?.getCurrent) {
      try {
        const win = await chrome.windows.getCurrent()
        await chrome.sidePanel.open({ windowId: win.id })
        window.close()
        return
      } catch {
        // Fallback to dashboard if sidePanel.open isn't supported
      }
    }
    await openDashboard()
    window.close()
  }

  async function launchDashboard(extra = {}) {
    await openDashboard(extra)
    window.close()
  }

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <div className="popup-brand">
          <img src="/assets/studio.svg" alt="" />
          <span>Transcript Studio</span>
        </div>
        <button className="primary" onClick={() => launchDashboard()}>
          <LayoutDashboard size={15} />
          Dashboard
        </button>
      </header>

      <div className="popup-body">
        {activeTab ? (
          <section className="popup-video-card">
            <div className="popup-video-row">
              <span className="thumb">
                <img alt="" src={`https://i.ytimg.com/vi/${activeTab.videoId}/mqdefault.jpg`} />
              </span>
              <div style={{ minWidth: 0, display: 'grid', gap: 4 }}>
                <span className="pill-live">
                  <Radio size={11} />
                  YouTube active
                </span>
                <strong
                  style={{
                    fontSize: '0.9286rem',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {activeTab.title || activeTab.videoId}
                </strong>
              </div>
            </div>

            <div className="popup-actions-grid">
              <button className="primary" disabled={loading} onClick={() => capture(false)}>
                {loading ? <LoaderCircle size={15} className="spinner" style={{ margin: 0 }} /> : <Sparkles size={15} />}
                Fetch &amp; Show
              </button>
              <button className="outline" disabled={loading} onClick={() => capture(true)}>
                <Copy size={15} />
                Fetch &amp; Copy
              </button>
            </div>
            <button className="outline" onClick={launchSidePanel}>
              <PanelRight size={15} />
              Open Live Side Panel
            </button>
          </section>
        ) : (
          <section className="popup-video-card">
            <strong>No active YouTube video tab</strong>
            <p style={{ fontSize: '0.9286rem' }}>
              Open a YouTube video to extract its transcript directly, or launch the Dashboard to paste any link and search your library.
            </p>
            <button className="primary" onClick={() => launchDashboard()}>
              Open Studio Dashboard <ArrowRight size={15} />
            </button>
          </section>
        )}

        {error && (
          <div className="error" role="alert" style={{ marginTop: 0, padding: 10 }}>
            {error}
          </div>
        )}
        {status && (
          <div style={{ fontSize: '0.8571rem', color: 'var(--blue)', fontWeight: 600 }}>
            {status}
          </div>
        )}

        {previewDoc && (
          <section aria-label="Transcript preview" style={{ display: 'grid', gap: 6 }}>
            <div className="between">
              <strong style={{ fontSize: '0.9286rem' }}>Preview</strong>
              <button
                className="link"
                onClick={() => launchDashboard({ docId: previewDoc.id })}
              >
                Open in Editor <ArrowRight size={14} />
              </button>
            </div>
            <div className="popup-preview">
              {previewDoc.segments.slice(0, 25).map((seg, i) => (
                <div className="popup-line" key={i}>
                  <span className="time" style={{ paddingTop: 1 }}>
                    {clock(seg.start)}
                  </span>
                  <span>{seg.text}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {!previewDoc && items.length > 0 && (
          <section style={{ display: 'grid', gap: 6 }}>
            <div className="between">
              <strong style={{ fontSize: '0.9286rem' }}>Recent transcripts</strong>
              <button className="link" onClick={() => launchDashboard()}>
                View all ({items.length})
              </button>
            </div>
            <div className="rows">
              {items.slice(0, 3).map((row) => (
                <article key={row.id} style={{ padding: '10px 0' }}>
                  <button
                    className="video"
                    onClick={() => launchDashboard({ docId: row.id })}
                  >
                    <span className="caption">
                      <strong style={{ fontSize: '0.9286rem' }}>{row.title}</strong>
                      <span style={{ fontSize: '0.7857rem' }}>
                        {row.channel} · {clock(row.duration)}
                      </span>
                    </span>
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
