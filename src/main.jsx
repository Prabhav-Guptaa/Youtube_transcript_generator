import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  CircleAlert,
  CirclePlus,
  CircleUserRound,
  Clock3,
  Languages,
  LoaderCircle,
  Menu,
  Search,
  Settings,
  Star,
  Trash2,
  X,
  SquarePlay as Youtube,
  ChevronRight,
  LogOut,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import studioLogo from '../YouTube-Transcript-Studio-logo.png'
import './style.css'
import {
  defaults,
  clock,
  languageName,
  languages,
  loadLibrary,
  getDocument,
  persist,
  savePreferences,
  supabase,
  videoId,
} from './data'
import Editor from './WebEditor'
import { ChangePasswordDialog, Login, SignOutDialog } from './Auth'
import Appearance, { useAppearance } from './Appearance'

const pages = {
  home: ['New transcript', CirclePlus],
  library: ['Library', BookOpen],
  settings: ['Settings', Settings],
}
const date = (value) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const brand = <img className="brand" src="/assets/studio.svg" alt="YouTube Transcript Studio" />

import Toggle from './Toggle'
function Language({ value, set }) {
  return (
    <label className="select">
      <Languages size={16} />
      <select aria-label="Language" value={value} onChange={(e) => set(e.target.value)}>
        {Object.entries(languages).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

function Preferences({ prefs, save, user, account, appearance }) {
  const [draft, set] = useState(prefs)
  const [changingPassword, setChangingPassword] = useState(false)
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const change = (field, value) => set({ ...draft, [field]: value })
  return (
    <div className="content settings">
      <h1>Settings</h1>
      <p>Manage your appearance, account, and transcript preferences.</p>
      <Appearance {...appearance} />
      <h2>Account</h2>
      <div className="setting">
        <div>
          <strong>{user?.email || 'Guest'}</strong>
          <p>{user ? 'Saved to your account' : 'Saved in this browser on this device'}</p>
        </div>
        <div className="actions">
          {user && (
            <button className="outline" onClick={() => {
              setPasswordUpdated(false)
              setChangingPassword(true)
            }}>
              Change password
            </button>
          )}
          <button className="outline" onClick={account}>
            {user ? 'Sign out' : 'Sign in'}
          </button>
        </div>
      </div>
      {passwordUpdated && <p role="status">Password updated.</p>}
      {changingPassword && (
        <ChangePasswordDialog
          cancel={() => setChangingPassword(false)}
          complete={() => {
            setChangingPassword(false)
            setPasswordUpdated(true)
          }}
        />
      )}
      <h2>Transcript preferences</h2>
      <div className="setting">
        Default language
        <Language value={draft.language} set={(v) => change('language', v)} />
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
        Auto-save to library
        <Toggle label="Auto-save" value={draft.autosave} set={(v) => change('autosave', v)} />
      </div>
      <div className="setting">
        Default export format
        <select
          aria-label="Default export format"
          value={draft.format}
          onChange={(e) => change('format', e.target.value)}
        >
          {['txt', 'srt', 'vtt'].map((f) => (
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

function List({ items, open, update, recent = false }) {
  return (
    <div className="rows">
      {items.map((row) => (
        <article key={row.id}>
          <button className="video" onClick={() => open(row)}>
            <span className="thumb">
              <img alt="" src={'https://i.ytimg.com/vi/' + row.video_id + '/mqdefault.jpg'} />
              <small>{clock(row.duration)}</small>
            </span>
            <span className="caption">
              <strong>{row.title}</strong>
              <span>
                {row.channel} · {date(row.updated_at)}
              </span>
            </span>
          </button>
          {!recent && <span className="badge">{languageName(row.language)}</span>}
          <button
            aria-label={row.favorite ? 'Unstar' : 'Star'}
            className={'icon ' + (row.favorite ? 'blue' : '')}
            onClick={() => update({ ...row, favorite: !row.favorite }, 'star')}
          >
            <Star size={18} fill={row.favorite ? 'currentColor' : 'none'} />
          </button>
          {!recent && (
            <button
              aria-label="Delete transcript"
              className="icon"
              onClick={() => {
                if (confirm('Delete “' + row.title + '” from your library?')) update(row, 'delete')
              }}
            >
              <Trash2 size={17} />
            </button>
          )}
        </article>
      ))}
    </div>
  )
}

function Library({ items, open, update, create }) {
  const [query, setQuery] = useState('')
  const [lang, setLang] = useState('')
  const [star, setStar] = useState(false)
  const [sort, setSort] = useState('Recent')
  const [limit, setLimit] = useState(12)
  const filtered = items.filter(
    (item) =>
      (!star || item.favorite) &&
      (!lang || lang === item.language) &&
      (item.title + ' ' + item.channel).toLowerCase().includes(query.trim().toLowerCase()),
  )
  if (sort === 'Title') filtered.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'Oldest') filtered.reverse()
  return (
    <div className="content library">
      <div className="between">
        <h1>Library</h1>
        <button className="primary" onClick={create}>
          <CirclePlus />
          New transcript
        </button>
      </div>
      <div className="tools">
        <label className="search">
          <Search />
          <input
            aria-label="Search library"
            placeholder="Search saved transcripts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label="Filter language" value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="">All languages</option>
          {[...new Set(items.map((i) => i.language))].map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option>Recent</option>
          <option>Oldest</option>
          <option>Title</option>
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
      <List items={filtered.slice(0, limit)} open={open} update={update} />
      {!filtered.length && (
        <p>
          {items.length
            ? 'No matches. Try a different search or filter.'
            : 'Your saved transcripts will appear here.'}
        </p>
      )}
      {filtered.length > limit && (
        <button className="outline" onClick={() => setLimit(limit + 12)}>
          Show more
        </button>
      )}
    </div>
  )
}

function Workspace({ user, appearance }) {
  const [page, go] = useState(!user && location.hash === '#sign-in' ? 'login' : 'home')
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [items, setItems] = useState([])
  const [prefs, setPrefs] = useState(defaults)
  const [url, setUrl] = useState('')
  const [language, setLanguage] = useState('auto')
  const [timestamps, setTimestamps] = useState(true)
  const [doc, setDoc] = useState(null)
  const [error, setError] = useState('')
  const [toast, notify] = useState('')
  const [loading, setLoading] = useState(true)
  const [dirty, setDirty] = useState(false)
  const request = useRef(null)
  const writes = useRef(new Set())
  const ordered = [...items].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  function configure(options) {
    setPrefs(options)
    setLanguage(options.language)
    setTimestamps(options.timestamps)
  }
  useEffect(() => {
    let alive = true
    loadLibrary(user)
      .then(([rows, settings]) => {
        if (alive) {
          setItems(rows)
          configure(settings)
        }
      })
      .catch(() => {
        if (alive) notify('Could not load the library. Try refreshing.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
      request.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => notify(''), 4800)
    return () => clearTimeout(timeout)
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
  function navigate(target) {
    if (dirty && !confirm('Leave without saving changes?')) return
    setDirty(false)
    request.current?.abort()
    request.current = null
    go(target)
    setDrawer(false)
    setError('')
    window.scrollTo(0, 0)
  }
  async function update(row, mode = 'save') {
    if (writes.current.has(row.id)) return false
    writes.current.add(row.id)
    try {
      await persist(user, row, mode)
      setItems((prev) => [
        ...(mode === 'delete' ? [] : [row]),
        ...prev.filter((i) => i.id !== row.id),
      ])
      if (mode === 'save') {
        setDoc(row)
        setDirty(false)
      }
      return true
    } catch {
      notify('Could not save changes. Check your connection or browser storage.')
      return false
    } finally {
      writes.current.delete(row.id)
    }
  }
  async function open(row) {
    try {
      const result = await getDocument(row)
      setDoc(result)
      setTimestamps(prefs.timestamps)
      navigate('editor')
    } catch {
      notify('Unable to open this transcript. Please refresh.')
    }
  }
  async function generate(e) {
    e.preventDefault()
    const id = videoId(url)
    if (!id) return setError('Enter a valid YouTube video, Shorts, or live recording link.')
    if (request.current) return
    const current = new AbortController()
    request.current = current
    go('progress')
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (user && supabase) {
        const { data } = await supabase.auth.getSession()
        if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token
      }
      const response = await fetch('/api/transcript', {
        method: 'POST',
        headers,
        signal: current.signal,
        body: JSON.stringify({ id, language }),
      })
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw Error('The transcript service is unavailable. Please try again later.')
      }
      const body = await response.json()
      if (!response.ok) throw Error(body.error)
      if (current !== request.current) return
      const row = {
        ...body,
        id: crypto.randomUUID(),
        video_id: id,
        favorite: false,
        updated_at: new Date().toISOString(),
      }
      setDoc(row)
      setDirty(true)
      if (prefs.autosave) await update(row)
      if (request.current === current) go('editor')
    } catch (err) {
      if (!current.signal.aborted) {
        go('home')
        setError(err.message || 'Could not connect to Studio.')
      }
    } finally {
      if (request.current === current) request.current = null
    }
  }
  function account() {
    if (user) setConfirmLogout(true)
    else navigate('login')
  }
  async function savePrefs(values) {
    try {
      await savePreferences(user, values)
      configure(values)
      notify('Settings saved')
    } catch {
      notify('Could not save settings. Try again.')
    }
  }
  useEffect(() => {
    if (page === 'login') history.replaceState(null, '', '#sign-in')
    else if (location.hash === '#sign-in') history.replaceState(null, '', location.pathname)
  }, [page])
  if (page === 'login') return <Login close={() => navigate('home')} />
  const current = page === 'progress' ? 'home' : page === 'editor' ? 'library' : page
  return (
    <div className="shell">
      <header className="phone">
        {brand}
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
              aria-current={current === id ? 'page' : undefined}
              onClick={() => navigate(id)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        {user ? (
          <button className="account" onClick={account} title={user.email} aria-haspopup="dialog">
            <CircleUserRound />
            <span>
              <span className="account-name">{user.email}</span>
              <small>Sign out</small>
            </span>
            <LogOut size={16} />
          </button>
        ) : (
          <a
            className="account"
            href="#sign-in"
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey) return
              event.preventDefault()
              account()
            }}
          >
            <CircleUserRound />
            <span>
              Sign in<small>Sync your transcripts</small>
            </span>
            <ChevronRight />
          </a>
        )}
      </aside>
      <main>
        {loading ? (
          <LoaderCircle className="spinner" />
        ) : (
          <>
            {page === 'home' && (
              <div className="content home">
                <h1>Generate a transcript</h1>
                <p>Extract timestamped text from a YouTube video with captions.</p>
                <form onSubmit={generate}>
                  <div className={'url ' + (error ? 'invalid' : '')}>
                    <Youtube />
                    <input
                      aria-label="YouTube URL"
                      placeholder="Paste a YouTube URL"
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value)
                        setError('')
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
                    <Language value={language} set={setLanguage} />
                    <label>
                      <Toggle label="Include timestamps" value={timestamps} set={setTimestamps} />{' '}
                      Include timestamps
                    </label>
                  </div>
                  {error && (
                    <div role="alert" className="error">
                      <CircleAlert />
                      {error}
                    </div>
                  )}
                </form>
                <section className="recent">
                  <div className="between">
                    <h2>Recent transcripts</h2>
                    {items.length > 0 && (
                      <button className="link" onClick={() => navigate('library')}>
                        View all <ArrowRight />
                      </button>
                    )}
                  </div>
                  {items.length ? (
                    <List recent items={ordered.slice(0, 3)} open={open} update={update} />
                  ) : (
                    <div className="empty">
                      <Clock3 />
                      <div>
                        <strong>No saved transcripts yet</strong>
                        <p>
                          {user
                            ? 'Your saved transcripts will appear here.'
                            : 'Guest transcripts are saved in this browser.'}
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
                <h2>Generating transcript</h2>
                <p>Retrieving and formatting captions…</p>
                <button className="outline" onClick={() => navigate('home')}>
                  Cancel
                </button>
              </div>
            )}
            {page === 'library' && (
              <Library
                items={ordered}
                open={open}
                update={update}
                create={() => navigate('home')}
              />
            )}
            {page === 'settings' && (
              <Preferences prefs={prefs} save={savePrefs} user={user} account={account} appearance={appearance} />
            )}
            {page === 'editor' && doc && (
              <Editor
                doc={doc}
                dirty={dirty}
                setDirty={setDirty}
                save={update}
                timestamps={timestamps}
                format={prefs.format}
                notify={notify}
              />
            )}
          </>
        )}
      </main>
      {confirmLogout && <SignOutDialog dirty={dirty} cancel={() => setConfirmLogout(false)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
function App() {
  const appearance = useAppearance()
  const [user, setUser] = useState(supabase ? undefined : null)
  const [recovery, setRecovery] = useState(false)
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (!session) setRecovery(false)
      setUser(session?.user ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (user === undefined) return <LoaderCircle className="spinner" />
  if (recovery && user) return <Login recovery close={() => setRecovery(false)} />
  return <Workspace key={user?.id || 'guest'} user={user} appearance={appearance} />
}
createRoot(document.getElementById('root')).render(<App />)
