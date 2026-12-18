import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Save,
  Search,
  X,
} from 'lucide-react'
import { clock, countWords, languageName, serialize } from './shared/transcriptUtils'
import Toggle from './Toggle'

const FORMAT_LABELS = {
  txt: 'Plain text',
  srt: 'SubRip',
  vtt: 'WebVTT',
  md: 'Markdown',
}

function ExportDialog({ doc, lines, format, timestamps, close, formats = ['txt', 'srt', 'vtt'] }) {
  const dialog = useRef(null)
  const [type, setType] = useState(formats.includes(format) ? format : formats[0])
  const [times, setTimes] = useState(timestamps)
  const [name, setName] = useState(doc.title.replace(/[<>:"/\\|?*]/g, '').slice(0, 120))
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  function download(e) {
    e.preventDefault()
    const mime =
      type === 'vtt'
        ? 'text/vtt;charset=utf-8'
        : type === 'md'
          ? 'text/markdown;charset=utf-8'
          : 'text/plain;charset=utf-8'
    const blob = new Blob([serialize(lines, type, times, doc)], { type: mime })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (name.trim().replace(/\.(txt|srt|vtt|md)$/i, '') || 'transcript') + '.' + type
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 3000)
    close()
  }
  return (
    <dialog ref={dialog} onCancel={close} aria-labelledby="exportTitle">
      <form onSubmit={download}>
        <div className="between">
          <h2 id="exportTitle">Export transcript</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <p>{doc.title}</p>
        <label>
          Filename
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <fieldset>
          <legend>Format</legend>
          {formats.map((key) => (
            <label key={key}>
              <input
                type="radio"
                name="format"
                checked={key === type}
                onChange={() => setType(key)}
              />
              {FORMAT_LABELS[key] || key.toUpperCase()} (.{key})
            </label>
          ))}
        </fieldset>
        {(type === 'txt' || type === 'md') && (
          <div className="between">
            Include timestamps
            <Toggle label="Export timestamps" value={times} set={setTimes} />
          </div>
        )}
        <div className="actions">
          <button type="button" className="outline" onClick={close}>
            Cancel
          </button>
          <button className="primary">
            <Download />
            Download {type.toUpperCase()}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export default function Editor({
  doc,
  save,
  dirty,
  setDirty,
  timestamps,
  format,
  notify,
  player = null,
  mediaTop = null,
  initialSegmentIndex = -1,
  formats = ['txt', 'srt', 'vtt'],
  onLinesChange = null,
}) {
  const [lines, setLines] = useState(doc.segments)
  const [editing, edit] = useState(false)
  const unsavedBeforeEdit = useRef(false)
  const [exporting, setExport] = useState(false)
  const [query, search] = useState('')
  const [follow, setFollow] = useState(true)
  const [match, setMatch] = useState(0)
  const [saving, setSaving] = useState(false)
  const [focusedSegment, setFocusedSegment] = useState(initialSegmentIndex)
  const active = player ? player.active : -1
  const seek =
    player?.seek ||
    ((start) =>
      window.open(
        'https://www.youtube.com/watch?v=' + doc.video_id + '&t=' + Math.floor(start),
        '_blank',
        'noopener',
      ))
  const list = useRef(null)
  useEffect(() => {
    setLines(doc.segments)
    edit(false)
    setFocusedSegment(initialSegmentIndex)
  }, [doc.id, doc.segments, initialSegmentIndex])
  useEffect(() => {
    onLinesChange?.(lines)
  }, [lines, onLinesChange])
  const term = query.trim().toLowerCase()
  const matches = term
    ? lines.flatMap((s, i) => (s.text.toLowerCase().includes(term) ? [i] : []))
    : []
  const target = term
    ? matches[match]
    : focusedSegment >= 0 && active < 0
      ? focusedSegment
      : follow
        ? active
        : -1
  useEffect(() => {
    if (target == null || target < 0 || editing || !list.current) return
    const row = list.current.children[target]
    if (row)
      list.current.scrollTo({
        top: row.offsetTop - list.current.clientHeight / 3,
        behavior: 'smooth',
      })
  }, [target, editing])
  async function commit() {
    if (lines.some((line) => !line.text.trim()))
      return notify('Each caption needs text before saving.')
    setSaving(true)
    if (
      await save({
        ...doc,
        segments: lines,
        word_count: countWords(lines),
        segment_count: lines.length,
        updated_at: new Date().toISOString(),
      })
    ) {
      edit(false)
      notify('Saved to library')
    }
    setSaving(false)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(serialize(lines, 'txt', timestamps))
      notify('Transcript copied')
    } catch {
      notify('Clipboard unavailable. Export as plain text instead.')
    }
  }
  return (
    <div className="editor">
      <div className="editorHead">
        <h2 title={doc.title}>{doc.title}</h2>
        <div className="actions">
          {dirty || editing ? (
            <button className="outline" disabled={saving} onClick={commit}>
              <Save />
              Save
            </button>
          ) : (
            <span className="saved">
              <Check /> Saved
            </span>
          )}
          <button className="outline" onClick={copy}>
            <Copy />
            Copy text
          </button>
          <button className="primary" onClick={() => setExport(true)}>
            <Download />
            Export
          </button>
        </div>
      </div>
      <div className="split">
        <div className="media">
          {player?.renderMedia ? (
            player.renderMedia()
          ) : (
            <a
              className="player ext-thumb-fallback"
              href={'https://www.youtube.com/watch?v=' + doc.video_id}
              target="_blank"
              rel="noreferrer"
            >
              <img alt="" src={'https://i.ytimg.com/vi/' + doc.video_id + '/hqdefault.jpg'} />
            </a>
          )}
          {mediaTop}
          <a
            className="link"
            href={'https://www.youtube.com/watch?v=' + doc.video_id}
            target="_blank"
            rel="noreferrer"
          >
            Open on YouTube <ExternalLink size={15} />
          </a>
          <dl>
            {Object.entries({
              Channel: doc.channel,
              Duration: clock(doc.duration),
              Language: doc.language === 'auto' ? 'Auto-detected' : languageName(doc.language),
              Words: `${countWords(lines).toLocaleString()} (${lines.length} lines)`,
              Date: new Date(doc.updated_at).toLocaleDateString(),
            }).map(([key, value]) => (
              <div className="between" key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <section className="transcript">
          <div className="tools">
            <div className="search">
              <Search />
              <input
                type="search"
                aria-label="Search transcript"
                placeholder="Search transcript…"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  setMatch(0)
                }}
              />
              {term && (
                <>
                  <small>
                    {matches.length ? match + 1 : 0}/{matches.length}
                  </small>
                  {[-1, 1].map((n) => (
                    <button
                      key={n}
                      aria-label={n < 0 ? 'Previous match' : 'Next match'}
                      disabled={!matches.length}
                      className="icon"
                      onClick={() => setMatch((match + n + matches.length) % matches.length)}
                    >
                      {n < 0 ? <ChevronUp /> : <ChevronDown />}
                    </button>
                  ))}
                </>
              )}
            </div>
            {!term && (
              <label>
                Auto-scroll
                <Toggle label="Auto-scroll" value={follow} set={setFollow} />
              </label>
            )}
            <button
              className="outline"
              disabled={saving}
              onClick={() => {
                if (editing) {
                  setLines(doc.segments)
                  setDirty(unsavedBeforeEdit.current)
                } else unsavedBeforeEdit.current = dirty
                edit(!editing)
              }}
            >
              {editing ? (
                <>
                  <X />
                  Cancel
                </>
              ) : (
                <>
                  <Pencil />
                  Edit
                </>
              )}
            </button>
          </div>
          <div ref={list} className="lines">
            {lines.map((s, i) => (
              <div className={'line ' + (i === target ? 'active' : '')} key={i}>
                <button
                  className="time"
                  onClick={() => {
                    setFocusedSegment(i)
                    seek(s.start)
                  }}
                >
                  {clock(s.start)}
                </button>
                {editing ? (
                  <textarea
                    aria-label={'Caption ' + (i + 1)}
                    disabled={saving}
                    rows={Math.max(2, Math.ceil(s.text.length / 55))}
                    value={s.text}
                    onChange={(e) => {
                      const next = [...lines]
                      next[i] = { ...s, text: e.target.value }
                      setLines(next)
                      setDirty(true)
                    }}
                  />
                ) : (
                  <span>{s.text}</span>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
      {exporting && (
        <ExportDialog
          doc={doc}
          lines={lines}
          format={format}
          timestamps={timestamps}
          formats={formats}
          close={() => setExport(false)}
        />
      )}
    </div>
  )
}
