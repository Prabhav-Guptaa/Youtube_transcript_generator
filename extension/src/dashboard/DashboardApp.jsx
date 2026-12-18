import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleAlert,
  CirclePlus,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Languages,
  LayoutDashboard,
  LoaderCircle,
  Menu,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
  SquarePlay as Youtube,
} from 'lucide-react'
import studioLogo from '../../../YouTube-Transcript-Studio-logo.png'
import Appearance, { useAppearance } from '../../../src/Appearance'
import Editor from '../../../src/Editor'
import Toggle from '../../../src/Toggle'
import {
  clock,
  computeLibraryStats,
  countWords,
  extensionDefaults,
  formatDurationSummary,
  languageName,
  languages,
  searchLibrarySegments,
  serialize,
  videoId,
} from '../../../src/shared/transcriptUtils'
import {
  fetchTranscriptFromChrome,
  getActiveYouTubeTabs,
  useExtensionPlayer,
} from '../lib/extensionClient'
import {
  appearanceStorageAdapter,
  clearLibrary,
  exportBackupPayload,
  getStorageBytes,
  importBackupPayload,
  loadStudioState,
  normalizeDoc,
  savePreferences,
  saveTranscript,
  setActiveDocId,
  subscribeLibraryChanges,
} from '../lib/storage'

const pages = {
  dashboard: ['Dashboard', LayoutDashboard],
  library: ['Library', BookOpen],
  settings: ['Settings', Settings],
}

const dateLabel = (value) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function formatBytes(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

function LanguageSelect({ value, set, label = 'Language' }) {
  return (
    <label className="select">
      <Languages size={16} />
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {Object.entries(languages).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

function TranscriptRow({ row, open, update, copyRow, quickExport, compact = false }) {
  const words = Number.isFinite(row.word_count) ? row.word_count : countWords(row.segments)
  const segs = Number.isFinite(row.segment_count) ? row.segment_count : row.segments?.length || 0
  return (
    <article>
      <button className="video" onClick={() => open(row)}>
        <span className="thumb">
          <img alt="" src={`https://i.ytimg.com/vi/${row.video_id}/mqdefault.jpg`} />
          <small>{clock(row.duration)}</small>
        </span>
        <span className="caption">
          <strong>{row.title}</strong>
          <span>
            {row.channel} · {dateLabel(row.updated_at)} · {words.toLocaleString()} words ({segs} lines)
          </span>
        </span>
      </button>
      <span className="badge">{languageName(row.language)}</span>
      <div className="row-actions">
        <button
          aria-label="Copy transcript text"
          className="icon"
          title="Copy text"
          onClick={() => copyRow(row)}
        >
          <Copy size={16} />
        </button>
        <button
          aria-label="Quick export"
          className="icon"
          title="Quick export"
          onClick={() => quickExport(row)}
        >
          <Download size={16} />
        </button>
        <button
          aria-label={row.favorite ? 'Unstar' : 'Star'}
          className={'icon ' + (row.favorite ? 'blue' : '')}
          title={row.favorite ? 'Unstar' : 'Star'}
          onClick={() => update({ ...row, favorite: !row.favorite }, 'star')}
        >
          <Star size={17} fill={row.favorite ? 'currentColor' : 'none'} />
        </button>
        {!compact && (
          <a
            className="icon"
            title="Open on YouTube"
            aria-label="Open on YouTube"
            href={`https://www.youtube.com/watch?v=${row.video_id}`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} />
          </a>
        )}
        <button
          aria-label="Delete transcript"
          className="icon"
          title="Delete"
          onClick={() => {
            if (confirm(`Delete “${row.title}” from your library?`)) update(row, 'delete')
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>
    </article>
  )
}

function LibraryView({
  items,
  open,
  update,
  create,
  copyRow,
  quickExport,
  initialChannel = '',
  initialLanguage = '',
  onExportBackup,
  onImportBackup,
}) {
  const [query, setQuery] = useState('')
  const [lang, setLang] = useState(initialLanguage)
  const [channel, setChannel] = useState(initialChannel)
  const [star, setStar] = useState(false)
  const [sort, setSort] = useState('Recent')
  const [limit, setLimit] = useState(15)
  const fileRef = useRef(null)

  useEffect(() => {
    setChannel(initialChannel)
  }, [initialChannel])

  useEffect(() => {
    setLang(initialLanguage)
  }, [initialLanguage])

  const channels = useMemo(
    () => [...new Set(items.map((i) => i.channel).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [items],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = items.filter(
      (item) =>
        (!star || item.favorite) &&
        (!lang || lang === (item.language || '').split('-')[0]) &&
        (!channel || channel === item.channel) &&
        (!q ||
          (item.title + ' ' + item.channel).toLowerCase().includes(q) ||
          item.segments?.some((s) => s.text.toLowerCase().includes(q))),
    )
    if (sort === 'Title') list.sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === 'Oldest') list.reverse()
    else if (sort === 'Duration') list.sort((a, b) => (b.duration || 0) - (a.duration || 0))
    else if (sort === 'Words') list.sort((a, b) => (b.word_count || 0) - (a.word_count || 0))
    return list
  }, [items, star, lang, channel, query, sort])

  return (
    <div className="content library">
      <div className="between">
        <h1>Library</h1>
        <div className="actions">
          <button className="outline" onClick={onExportBackup}>
            <Download size={16} />
            Backup JSON
          </button>
          <button className="outline" onClick={() => fileRef.current?.click()}>
            <Upload size={16} />
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onImportBackup(file)
              e.target.value = ''
            }}
          />
          <button className="primary" onClick={create}>
            <CirclePlus />
            New transcript
          </button>
        </div>
      </div>

      <div className="tools">
        <label className="search">
          <Search />
          <input
            aria-label="Search library"
            placeholder="Search titles, channels, or caption text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label="Filter channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="">All channels</option>
          {channels.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>
        <select aria-label="Filter language" value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="">All languages</option>
          {[...new Set(items.map((i) => (i.language || '').split('-')[0]).filter(Boolean))].map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option>Recent</option>
          <option>Oldest</option>
          <option>Title</option>
          <option>Duration</option>
          <option>Words</option>
        </select>
        <button
          aria-label="Starred only"
          aria-pressed={star}
          className={'outline ' + (star ? 'blue' : '')}
          onClick={() => setStar(!star)}
        >
          <Star fill={star ? 'currentColor' : 'none'} />
        </button>
      </div>

      <div className="rows">
        {filtered.slice(0, limit).map((row) => (
          <TranscriptRow
            key={row.id}
            row={row}
            open={open}
            update={update}
            copyRow={copyRow}
            quickExport={quickExport}
          />
        ))}
      </div>

      {!filtered.length && (
        <p>
          {items.length
            ? 'No matches. Try a different search or filter.'
            : 'Your saved transcripts will appear here.'}
        </p>
      )}
      {filtered.length > limit && (
        <button className="outline" onClick={() => setLimit(limit + 15)}>
          Show more
        </button>
      )}
    </div>
  )
}

function SettingsView({
  prefs,
  save,
  appearance,
  storageBytes,
  onExportBackup,
  onImportBackup,
  onClearLibrary,
}) {
  const [draft, setDraft] = useState(prefs)
  const fileRef = useRef(null)

  useEffect(() => {
    setDraft(prefs)
  }, [prefs])

  const change = (field, value) => setDraft({ ...draft, [field]: value })

  return (
    <div className="content settings">
      <h1>Settings</h1>
      <p>Manage appearance, Chrome extension behavior, transcript defaults, and local backups.</p>
      <Appearance {...appearance} />

      <h2>Chrome Extension &amp; Storage</h2>
      <div className="setting">
        <div>
          <strong>Show “Transcript Studio” button on YouTube watch pages</strong>
          <p>Adds a quick-launch pill next to Like &amp; Share on youtube.com/watch</p>
        </div>
        <Toggle
          label="Show YouTube page button"
          value={draft.showYoutubeButton !== false}
          set={(v) => change('showYoutubeButton', v)}
        />
      </div>
      <div className="setting">
        <div>
          <strong>Local Chrome storage</strong>
          <p>Saved directly on this device ({formatBytes(storageBytes)} used) — zero external servers or Apify</p>
        </div>
        <div className="actions">
          <button type="button" className="outline" onClick={onExportBackup}>
            <Download size={16} />
            Backup JSON
          </button>
          <button type="button" className="outline" onClick={() => fileRef.current?.click()}>
            <Upload size={16} />
            Restore
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onImportBackup(file)
              e.target.value = ''
            }}
          />
          <button type="button" className="outline" onClick={onClearLibrary}>
            <Trash2 size={16} />
            Clear all
          </button>
        </div>
      </div>

      <h2>Transcript preferences</h2>
      <div className="setting">
        Default language
        <LanguageSelect value={draft.language} set={(v) => change('language', v)} label="Default language" />
      </div>
      <div className="setting">
        Include timestamps in text
        <Toggle
          label="Include timestamps"
          value={draft.timestamps}
          set={(v) => change('timestamps', v)}
        />
      </div>
      <div className="setting">
        Auto-save fetched transcripts to library
        <Toggle label="Auto-save" value={draft.autosave} set={(v) => change('autosave', v)} />
      </div>
      <div className="setting">
        Default export format
        <select
          aria-label="Default export format"
          value={draft.format}
          onChange={(e) => change('format', e.target.value)}
        >
          {['txt', 'srt', 'vtt', 'md'].map((f) => (
            <option key={f} value={f}>
              {f.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      <button className="primary" onClick={() => save(draft)}>
        Save changes
      </button>
    </div>
  )
}

function ExtensionEditor({
  doc,
  dirty,
  setDirty,
  save,
  timestamps,
  format,
  notify,
  initialSegmentIndex,
  onSwitchLanguage,
  switchingTrack,
}) {
  const player = useExtensionPlayer(doc.video_id, doc.segments, notify)
  const tracks = doc.available_tracks || []
  const selectedTrackValue =
    tracks.find((t) => t.code === doc.language)?.code ||
    tracks.find((t) => t.code.split('-')[0] === String(doc.language || '').split('-')[0])?.code ||
    doc.language
  const hasSelectedInTracks = tracks.some((t) => t.code === selectedTrackValue)

  const mediaTop = (
    <div className="track-switcher">
      <span>
        Caption track: <strong>{languageName(doc.language)}</strong>
      </span>
      <select
        aria-label="Switch caption language"
        disabled={switchingTrack}
        value={selectedTrackValue}
        onChange={(e) => onSwitchLanguage(e.target.value)}
      >
        {tracks.length > 0 ? (
          <>
            {!hasSelectedInTracks && (
              <option value={doc.language}>{languageName(doc.language)}</option>
            )}
            {tracks.map((t) => (
              <option key={t.key} value={t.code}>
                {t.label}
                {t.isAuto ? ' (Auto)' : ''}
              </option>
            ))}
          </>
        ) : (
          Object.entries(languages)
            .filter(([k]) => k !== 'auto')
            .map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))
        )}
      </select>
    </div>
  )

  return (
    <Editor
      doc={doc}
      dirty={dirty}
      setDirty={setDirty}
      save={save}
      timestamps={timestamps}
      format={format}
      notify={notify}
      player={player}
      mediaTop={mediaTop}
      initialSegmentIndex={initialSegmentIndex}
      formats={['txt', 'srt', 'vtt', 'md']}
    />
  )
}

export default function DashboardApp() {
  const appearance = useAppearance(appearanceStorageAdapter)
  const [page, setPage] = useState('dashboard')
  const [drawer, setDrawer] = useState(false)
  const [items, setItems] = useState([])
  const [prefs, setPrefs] = useState(extensionDefaults)
  const [url, setUrl] = useState('')
  const [language, setLanguage] = useState('auto')
  const [timestamps, setTimestamps] = useState(true)
  const [doc, setDoc] = useState(null)
  const [jumpSegment, setJumpSegment] = useState(-1)
  const [error, setError] = useState('')
  const [needsTabId, setNeedsTabId] = useState(null)
  const [toast, notify] = useState('')
  const [loading, setLoading] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [ytTabs, setYtTabs] = useState([])
  const [selectedTabId, setSelectedTabId] = useState('')
  const [globalQuery, setGlobalQuery] = useState('')
  const [libraryFilter, setLibraryFilter] = useState({ channel: '', language: '' })
  const [storageBytes, setStorageBytes] = useState(0)
  const [switchingTrack, setSwitchingTrack] = useState(false)
  const busyRef = useRef(false)
  const autoParamHandled = useRef(false)

  const ordered = useMemo(
    () => [...items].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))),
    [items],
  )
  const stats = useMemo(() => computeLibraryStats(ordered), [ordered])
  const starredItems = useMemo(() => ordered.filter((i) => i.favorite), [ordered])
  const searchHits = useMemo(
    () => (globalQuery.trim() ? searchLibrarySegments(ordered, globalQuery, 3) : []),
    [ordered, globalQuery],
  )

  const activeYtTab = useMemo(() => {
    if (!ytTabs.length) return null
    if (selectedTabId) {
      return ytTabs.find((t) => String(t.tabId) === String(selectedTabId)) || ytTabs[0]
    }
    return ytTabs[0]
  }, [ytTabs, selectedTabId])

  const savedMatchForActiveTab = useMemo(
    () => (activeYtTab ? ordered.find((i) => i.video_id === activeYtTab.videoId) || null : null),
    [ordered, activeYtTab],
  )

  async function refreshTabsAndUsage() {
    const [tabs, bytes] = await Promise.all([getActiveYouTubeTabs().catch(() => []), getStorageBytes().catch(() => 0)])
    setYtTabs(tabs)
    setStorageBytes(bytes)
  }

  useEffect(() => {
    let alive = true
    loadStudioState()
      .then(([rows, settings]) => {
        if (!alive) return
        setItems(rows)
        setPrefs(settings)
        setLanguage(settings.language)
        setTimestamps(settings.timestamps)
      })
      .catch(() => {
        if (alive) notify('Could not load local Chrome storage.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    refreshTabsAndUsage()
    const unsubscribe = subscribeLibraryChanges(({ items: nextItems, prefs: nextPrefs }) => {
      if (nextItems) setItems(nextItems)
      if (nextPrefs) setPrefs(nextPrefs)
      getStorageBytes().then(setStorageBytes).catch(() => {})
    })

    const onFocus = () => refreshTabsAndUsage()
    window.addEventListener('focus', onFocus)

    const onTabChanged = () => refreshTabsAndUsage()
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.onUpdated.addListener(onTabChanged)
      chrome.tabs.onRemoved.addListener(onTabChanged)
      chrome.tabs.onActivated.addListener(onTabChanged)
    }

    return () => {
      alive = false
      unsubscribe()
      window.removeEventListener('focus', onFocus)
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.onUpdated.removeListener(onTabChanged)
        chrome.tabs.onRemoved.removeListener(onTabChanged)
        chrome.tabs.onActivated.removeListener(onTabChanged)
      }
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => notify(''), 4500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!dirty) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Handle ?video=...&auto=1 or ?doc=... deep links from YouTube content button or Popup
  useEffect(() => {
    if (loading || autoParamHandled.current) return
    autoParamHandled.current = true
    const params = new URLSearchParams(location.search)
    const docParam = params.get('doc')
    const videoParam = params.get('video')
    const autoParam = params.get('auto')

    if (docParam) {
      const found = items.find((i) => i.id === docParam)
      if (found) {
        openDoc(found)
        return
      }
    }
    if (videoParam && /^[\w-]{11}$/.test(videoParam)) {
      const existing = items.find((i) => i.video_id === videoParam)
      if (existing && autoParam !== '1') {
        openDoc(existing)
      } else if (autoParam === '1') {
        setUrl(`https://www.youtube.com/watch?v=${videoParam}`)
        runFetch(videoParam, prefs.language)
      }
    }
  }, [loading])

  function navigate(target) {
    if (dirty && !confirm('Leave without saving changes?')) return
    setDirty(false)
    setPage(target)
    setDrawer(false)
    setError('')
    setNeedsTabId(null)
    window.scrollTo(0, 0)
  }

  function openDoc(row, segmentIndex = -1) {
    if (dirty && !confirm('Leave without saving changes?')) return
    setDirty(false)
    setDoc(row)
    setJumpSegment(segmentIndex)
    setActiveDocId(row.id).catch(() => {})
    setPage('editor')
    setDrawer(false)
    window.scrollTo(0, 0)
  }

  async function updateDoc(row, mode = 'save') {
    if (busyRef.current && mode === 'save') return false
    try {
      const next = await saveTranscript(row, mode)
      setItems(next)
      if (mode === 'save') {
        const clean = normalizeDoc(row)
        setDoc(clean)
        setDirty(false)
        setActiveDocId(clean.id).catch(() => {})
      } else if (mode === 'delete' && doc?.id === row.id) {
        setDoc(null)
        setPage('dashboard')
      }
      getStorageBytes().then(setStorageBytes).catch(() => {})
      return true
    } catch {
      notify('Could not save changes to Chrome storage.')
      return false
    }
  }

  async function runFetch(targetVideoId, lang, tabId = null, openTabIfNeeded = false) {
    if (busyRef.current) return
    busyRef.current = true
    setError('')
    setNeedsTabId(null)
    setPage('progress')
    try {
      const result = await fetchTranscriptFromChrome({
        id: targetVideoId,
        language: lang,
        tabId,
        openTabIfNeeded,
      })
      const existing = items.find((i) => i.video_id === targetVideoId)
      const nextDoc = normalizeDoc({
        ...result,
        id: existing?.id || crypto.randomUUID(),
        video_id: targetVideoId,
        favorite: existing?.favorite || false,
        updated_at: new Date().toISOString(),
      })
      setDoc(nextDoc)
      setJumpSegment(-1)
      if (prefs.autosave) {
        const nextList = await saveTranscript(nextDoc, 'save')
        setItems(nextList)
        setDirty(false)
      } else {
        setDirty(true)
      }
      setActiveDocId(nextDoc.id).catch(() => {})
      setPage('editor')
      getStorageBytes().then(setStorageBytes).catch(() => {})
    } catch (err) {
      setPage('dashboard')
      setError(err.message || 'Could not retrieve captions from YouTube.')
      if (err.code === 'NEEDS_TAB') setNeedsTabId(targetVideoId)
    } finally {
      busyRef.current = false
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault()
    const id = videoId(url)
    if (!id) {
      setError('Enter a valid YouTube video, Shorts, or live recording link.')
      return
    }
    const matchingTab = ytTabs.find((t) => t.videoId === id)
    await runFetch(id, language, matchingTab?.tabId || null, false)
  }

  async function handleSwitchTrack(nextLang) {
    if (!doc || switchingTrack) return
    setSwitchingTrack(true)
    try {
      const matchingTab = ytTabs.find((t) => t.videoId === doc.video_id)
      const result = await fetchTranscriptFromChrome({
        id: doc.video_id,
        language: nextLang,
        tabId: matchingTab?.tabId || null,
      })
      const updated = normalizeDoc({
        ...doc,
        ...result,
        id: doc.id,
        favorite: doc.favorite,
        updated_at: new Date().toISOString(),
      })
      await updateDoc(updated, 'save')
      notify(`Switched to ${languageName(updated.language)}`)
    } catch (err) {
      notify(err.message || 'Could not switch caption track.')
    } finally {
      setSwitchingTrack(false)
    }
  }

  async function copyRow(row) {
    try {
      await navigator.clipboard.writeText(serialize(row.segments, 'txt', prefs.timestamps))
      notify('Transcript copied')
    } catch {
      notify('Clipboard unavailable.')
    }
  }

  function quickExport(row) {
    const fmt = prefs.format || 'txt'
    const base = row.title.replace(/[<>:"/\\|?*]/g, '').slice(0, 100) || 'transcript'
    const mime =
      fmt === 'vtt'
        ? 'text/vtt;charset=utf-8'
        : fmt === 'md'
          ? 'text/markdown;charset=utf-8'
          : 'text/plain;charset=utf-8'
    downloadTextFile(`${base}.${fmt}`, serialize(row.segments, fmt, prefs.timestamps, row), mime)
    notify(`Exported ${fmt.toUpperCase()}`)
  }

  async function handleSavePrefs(values) {
    try {
      const saved = await savePreferences(values)
      setPrefs(saved)
      setLanguage(saved.language)
      setTimestamps(saved.timestamps)
      notify('Settings saved')
    } catch {
      notify('Could not save settings.')
    }
  }

  async function handleExportBackup() {
    const payload = await exportBackupPayload()
    const stamp = new Date().toISOString().slice(0, 10)
    downloadTextFile(
      `youtube-transcript-studio-backup-${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    )
    notify(`Exported ${payload.transcripts.length} transcripts`)
  }

  async function handleImportBackup(file) {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const { merged, importedCount } = await importBackupPayload(parsed)
      setItems(merged)
      getStorageBytes().then(setStorageBytes).catch(() => {})
      notify(`Imported ${importedCount} transcript${importedCount === 1 ? '' : 's'}`)
    } catch (err) {
      notify(err.message || 'Could not import backup JSON.')
    }
  }

  async function handleClearLibrary() {
    if (!confirm('Clear all saved transcripts from this Chrome extension?')) return
    await clearLibrary()
    setItems([])
    setDoc(null)
    setStorageBytes(await getStorageBytes().catch(() => 0))
    notify('Library cleared')
  }

  const currentNav = page === 'progress' ? 'dashboard' : page === 'editor' ? 'library' : page

  return (
    <div className="shell">
      <header className="phone">
        <img className="brand" src="/assets/studio.svg" alt="YouTube Transcript Studio" />
        <button aria-label="Menu" className="icon" onClick={() => setDrawer(true)}>
          <Menu />
        </button>
      </header>
      {drawer && (
        <button className="shade" aria-label="Close navigation" onClick={() => setDrawer(false)} />
      )}
      <aside className={drawer ? 'visible' : ''}>
        <div className="between">
          <img className="sidebar-logo" src={studioLogo} alt="YouTube Transcript Studio" />
          <button className="icon phone" aria-label="Close" onClick={() => setDrawer(false)}>
            <X />
          </button>
        </div>
        <nav>
          {Object.entries(pages).map(([id, [label, Icon]]) => (
            <button
              key={id}
              aria-current={currentNav === id ? 'page' : undefined}
              onClick={() => {
                if (id === 'library') setLibraryFilter({ channel: '', language: '' })
                navigate(id)
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>

        <div className="sidebar-status">
          <strong>
            <Radio size={14} className="blue" />
            Direct Chrome Mode
          </strong>
          <small>
            {ytTabs.length
              ? `${ytTabs.length} YouTube tab${ytTabs.length === 1 ? '' : 's'} detected`
              : 'No active YouTube tabs'}
          </small>
          <small>{items.length} saved · {formatBytes(storageBytes)}</small>
        </div>
      </aside>

      <main>
        {loading ? (
          <LoaderCircle className="spinner" />
        ) : (
          <>
            {page === 'dashboard' && (
              <div className="content dashboard">
                <div className="dashboard-header">
                  <div>
                    <h1>Studio Dashboard</h1>
                    <p>Capture transcripts directly from YouTube in Chrome, search across everything, and export.</p>
                  </div>
                  <span className="dashboard-badge">
                    <Sparkles size={14} />
                    <strong>Direct YouTube</strong> · No Apify
                  </span>
                </div>

                <div className="capture-grid">
                  {activeYtTab && (
                    <section className="active-tab-card" aria-label="Detected YouTube tab">
                      <div className="active-tab-main">
                        <span className="thumb">
                          <img
                            alt=""
                            src={`https://i.ytimg.com/vi/${activeYtTab.videoId}/mqdefault.jpg`}
                          />
                        </span>
                        <div className="active-tab-meta">
                          <span className="pill-live">
                            <Radio size={12} />
                            {savedMatchForActiveTab ? 'Detected in Chrome · Already saved' : 'Detected in Chrome'}
                          </span>
                          <strong>{activeYtTab.title || `YouTube Video (${activeYtTab.videoId})`}</strong>
                          {ytTabs.length > 1 && (
                            <select
                              aria-label="Choose open YouTube tab"
                              value={activeYtTab.tabId}
                              onChange={(e) => setSelectedTabId(e.target.value)}
                            >
                              {ytTabs.map((t) => (
                                <option key={t.tabId} value={t.tabId}>
                                  {t.title || t.videoId}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                      <div className="actions">
                        <button
                          type="button"
                          className="icon"
                          aria-label="Refresh YouTube tabs"
                          title="Refresh detected tabs"
                          onClick={refreshTabsAndUsage}
                        >
                          <RefreshCw size={16} />
                        </button>
                        {savedMatchForActiveTab && (
                          <button
                            type="button"
                            className="outline"
                            onClick={() => openDoc(savedMatchForActiveTab)}
                          >
                            Open saved
                          </button>
                        )}
                        <button
                          type="button"
                          className="primary"
                          onClick={() => runFetch(activeYtTab.videoId, language, activeYtTab.tabId)}
                        >
                          {savedMatchForActiveTab ? 'Re-fetch' : 'Fetch & show'}
                          <ArrowRight />
                        </button>
                      </div>
                    </section>
                  )}

                  <form onSubmit={handleFormSubmit}>
                    <div className={'url ' + (error ? 'invalid' : '')}>
                      <Youtube />
                      <input
                        aria-label="YouTube URL"
                        placeholder="Paste any YouTube URL (video, Shorts, or live)"
                        value={url}
                        onChange={(e) => {
                          setUrl(e.target.value)
                          setError('')
                          setNeedsTabId(null)
                        }}
                      />
                      {url && (
                        <button
                          type="button"
                          className="icon"
                          aria-label="Clear"
                          onClick={() => {
                            setUrl('')
                            setError('')
                            setNeedsTabId(null)
                          }}
                        >
                          <X />
                        </button>
                      )}
                      <button className="primary">
                        Generate <ArrowRight />
                      </button>
                    </div>
                    <div className="options">
                      <LanguageSelect value={language} set={setLanguage} />
                      <label>
                        <Toggle label="Include timestamps" value={timestamps} set={setTimestamps} />
                        Include timestamps
                      </label>
                    </div>
                    {error && (
                      <div role="alert" className="error">
                        <CircleAlert />
                        <span style={{ flex: 1 }}>{error}</span>
                        {needsTabId && (
                          <button
                            type="button"
                            className="outline"
                            onClick={() => runFetch(needsTabId, language, null, true)}
                          >
                            Open video tab &amp; capture
                          </button>
                        )}
                      </div>
                    )}
                  </form>
                </div>

                {/* Zone 2: KPI Summary Strip */}
                <section className="kpi-grid" aria-label="Library overview metrics">
                  <div className="kpi-card">
                    <div className="kpi-top">
                      <span>Saved transcripts</span>
                      <FileText size={16} />
                    </div>
                    <div className="kpi-value">{stats.totalCount}</div>
                    <div className="kpi-sub">{stats.starredCount} starred favorites</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-top">
                      <span>Video time indexed</span>
                      <Clock3 size={16} />
                    </div>
                    <div className="kpi-value">{formatDurationSummary(stats.totalDuration)}</div>
                    <div className="kpi-sub">Total runtime transcribed</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-top">
                      <span>Words captured</span>
                      <BookOpen size={16} />
                    </div>
                    <div className="kpi-value">{stats.totalWords.toLocaleString()}</div>
                    <div className="kpi-sub">~{stats.estimatedReadMinutes.toLocaleString()} min read</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-top">
                      <span>Coverage</span>
                      <Languages size={16} />
                    </div>
                    <div className="kpi-value">
                      {stats.channelCount} ch · {stats.languageCount} lang
                    </div>
                    <div className="kpi-sub">Channels &amp; caption languages</div>
                  </div>
                </section>

                {/* Zone 3: Cross-Transcript Full-Text Search */}
                {items.length > 0 && (
                  <section className="dashboard-section" aria-label="Search across all transcripts">
                    <div className="between">
                      <h2>Search across all transcripts</h2>
                      {globalQuery && (
                        <button className="link" onClick={() => setGlobalQuery('')}>
                          Clear search
                        </button>
                      )}
                    </div>
                    <label className="search">
                      <Search />
                      <input
                        aria-label="Search inside all saved transcripts"
                        placeholder="Find any quote, topic, channel, or keyword across your library…"
                        value={globalQuery}
                        onChange={(e) => setGlobalQuery(e.target.value)}
                      />
                    </label>
                    {globalQuery.trim() && (
                      <div className="global-search-results">
                        {searchHits.length ? (
                          searchHits.map(({ item, snippets }) => (
                            <div className="global-search-hit" key={item.id}>
                              <div className="between">
                                <button className="link" onClick={() => openDoc(item)}>
                                  {item.title}
                                </button>
                                <small>{item.channel}</small>
                              </div>
                              {snippets.length > 0 && (
                                <div className="snippet-list">
                                  {snippets.map((snip) => (
                                    <button
                                      key={snip.index}
                                      className="snippet-btn"
                                      onClick={() => openDoc(item, snip.index)}
                                    >
                                      <code>[{clock(snip.start)}]</code>
                                      <span>{snip.text}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))
                        ) : (
                          <div className="global-search-hit">
                            <small>No matching captions or video metadata for “{globalQuery}”.</small>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {/* Zone 4: Starred Quick-Access & Channel / Language Insights */}
                {items.length > 0 && (
                  <section className="dashboard-section" aria-label="Insights and pinned transcripts">
                    {starredItems.length > 0 && (
                      <div style={{ marginBottom: 20 }}>
                        <div className="between" style={{ marginBottom: 10 }}>
                          <h2>Starred transcripts</h2>
                        </div>
                        <div className="pinned-grid">
                          {starredItems.slice(0, 4).map((row) => (
                            <button
                              key={row.id}
                              className="pinned-card"
                              onClick={() => openDoc(row)}
                            >
                              <span className="thumb">
                                <img
                                  alt=""
                                  src={`https://i.ytimg.com/vi/${row.video_id}/mqdefault.jpg`}
                                />
                                <small>{clock(row.duration)}</small>
                              </span>
                              <span>
                                <strong>{row.title}</strong>
                                <small>{row.channel}</small>
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="insights-grid">
                      <div className="insight-card">
                        <h2>Top channels</h2>
                        <div className="chip-row">
                          {stats.topChannels.map((ch) => (
                            <button
                              key={ch.name}
                              className="chip"
                              onClick={() => {
                                setLibraryFilter({ channel: ch.name, language: '' })
                                navigate('library')
                              }}
                            >
                              <span>{ch.name}</span>
                              <small>({ch.count})</small>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="insight-card">
                        <h2>Languages captured</h2>
                        <div className="chip-row">
                          {stats.languageBreakdown.map((langItem) => (
                            <button
                              key={langItem.code}
                              className="chip"
                              onClick={() => {
                                setLibraryFilter({ channel: '', language: langItem.code })
                                navigate('library')
                              }}
                            >
                              <span>{langItem.name}</span>
                              <small>
                                {langItem.count} ({langItem.percent}%)
                              </small>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* Zone 5: Recent Transcripts Activity Feed */}
                <section className="dashboard-section" aria-label="Recent transcripts">
                  <div className="between">
                    <h2>Recent transcripts</h2>
                    {items.length > 0 && (
                      <button
                        className="link"
                        onClick={() => {
                          setLibraryFilter({ channel: '', language: '' })
                          navigate('library')
                        }}
                      >
                        View all ({items.length}) <ArrowRight />
                      </button>
                    )}
                  </div>
                  {ordered.length ? (
                    <div className="rows">
                      {ordered.slice(0, 6).map((row) => (
                        <TranscriptRow
                          key={row.id}
                          row={row}
                          open={openDoc}
                          update={updateDoc}
                          copyRow={copyRow}
                          quickExport={quickExport}
                          compact
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="empty">
                      <Clock3 />
                      <div>
                        <strong>No saved transcripts yet</strong>
                        <p>
                          Open any YouTube video or paste a link above to capture captions directly in Chrome.
                        </p>
                      </div>
                      <button
                        className="link"
                        onClick={() => {
                          setUrl('https://www.youtube.com/watch?v=M7lc1UVf-VE')
                          setError('')
                        }}
                      >
                        Use a sample URL <ArrowRight />
                      </button>
                    </div>
                  )}
                </section>
              </div>
            )}

            {page === 'progress' && (
              <div className="progress">
                <LoaderCircle className="spinner" />
                <h2>Fetching transcript in Chrome</h2>
                <p>Extracting captions directly from YouTube without external APIs…</p>
                <button
                  className="outline"
                  onClick={() => {
                    busyRef.current = false
                    navigate('dashboard')
                  }}
                >
                  Back to Dashboard
                </button>
              </div>
            )}

            {page === 'library' && (
              <LibraryView
                items={ordered}
                open={openDoc}
                update={updateDoc}
                create={() => navigate('dashboard')}
                copyRow={copyRow}
                quickExport={quickExport}
                initialChannel={libraryFilter.channel}
                initialLanguage={libraryFilter.language}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
              />
            )}

            {page === 'settings' && (
              <SettingsView
                prefs={prefs}
                save={handleSavePrefs}
                appearance={appearance}
                storageBytes={storageBytes}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onClearLibrary={handleClearLibrary}
              />
            )}

            {page === 'editor' && doc && (
              <ExtensionEditor
                doc={doc}
                dirty={dirty}
                setDirty={setDirty}
                save={updateDoc}
                timestamps={timestamps}
                format={prefs.format}
                notify={notify}
                initialSegmentIndex={jumpSegment}
                onSwitchLanguage={handleSwitchTrack}
                switchingTrack={switchingTrack}
              />
            )}
          </>
        )}
      </main>

      {toast && (
        <div className="toast" role="status">
          <Check size={16} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
          {toast}
        </div>
      )}
    </div>
  )
}
