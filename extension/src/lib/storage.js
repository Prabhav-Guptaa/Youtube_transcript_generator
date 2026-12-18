import { countWords, extensionDefaults, videoId } from '../../../src/shared/transcriptUtils.js'

const KEYS = {
  library: 'studio.library.v1',
  preferences: 'studio.preferences',
  appearance: 'studio.appearance',
  activeDocId: 'studio.activeDocId',
}

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && !!chrome.storage?.local
}

async function readKey(key, fallback) {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(key)
    return result[key] ?? fallback
  }
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

async function writeKey(key, value) {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value })
    return
  }
  localStorage.setItem(key, JSON.stringify(value))
}

export function normalizeDoc(doc) {
  const segments = Array.isArray(doc.segments) ? doc.segments : []
  return {
    id: doc.id || crypto.randomUUID(),
    video_id: doc.video_id,
    title: String(doc.title || `YouTube video ${doc.video_id}`),
    channel: String(doc.channel || 'YouTube'),
    language: String(doc.language || 'auto'),
    duration: Math.max(0, Math.ceil(Number(doc.duration) || 0)),
    segments,
    word_count: Number.isFinite(doc.word_count) ? doc.word_count : countWords(segments),
    segment_count: Number.isFinite(doc.segment_count) ? doc.segment_count : segments.length,
    available_tracks: Array.isArray(doc.available_tracks) ? doc.available_tracks : [],
    source: doc.source || 'chrome',
    favorite: !!doc.favorite,
    updated_at: doc.updated_at || new Date().toISOString(),
  }
}

export async function loadLibrary() {
  const rows = await readKey(KEYS.library, [])
  return Array.isArray(rows)
    ? rows
        .map(normalizeDoc)
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    : []
}

export async function loadPreferences() {
  const saved = await readKey(KEYS.preferences, null)
  return { ...extensionDefaults, ...(saved || {}) }
}

export async function savePreferences(values) {
  const next = { ...extensionDefaults, ...values }
  await writeKey(KEYS.preferences, next)
  return next
}

export async function loadStudioState() {
  const [items, prefs] = await Promise.all([loadLibrary(), loadPreferences()])
  return [items, prefs]
}

export async function saveTranscript(doc, mode = 'save') {
  const current = await loadLibrary()
  const clean = normalizeDoc(doc)
  let next
  if (mode === 'delete') {
    next = current.filter((item) => item.id !== clean.id)
  } else if (mode === 'star') {
    next = current.map((item) =>
      item.id === clean.id ? { ...item, favorite: clean.favorite } : item,
    )
  } else {
    const existing = current.find((item) => item.id === clean.id)
    const merged = existing ? { ...existing, ...clean } : clean
    next = [merged, ...current.filter((item) => item.id !== merged.id)]
  }
  await writeKey(KEYS.library, next)
  return next
}

export async function findByVideoId(vid) {
  const items = await loadLibrary()
  return items.find((item) => item.video_id === vid) || null
}

export async function setActiveDocId(id) {
  await writeKey(KEYS.activeDocId, id || null)
}

export async function getActiveDocId() {
  return readKey(KEYS.activeDocId, null)
}

export async function getStorageBytes() {
  if (hasChromeStorage() && chrome.storage.local.getBytesInUse) {
    return chrome.storage.local.getBytesInUse(null)
  }
  return 0
}

export async function clearLibrary() {
  await writeKey(KEYS.library, [])
  await writeKey(KEYS.activeDocId, null)
}

export async function exportBackupPayload() {
  const [items, preferences] = await Promise.all([loadLibrary(), loadPreferences()])
  return {
    app: 'youtube-transcript-studio-extension',
    version: 1,
    exported_at: new Date().toISOString(),
    preferences,
    transcripts: items,
  }
}

export async function importBackupPayload(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.transcripts)) {
    throw new Error('Invalid backup file format.')
  }
  const existing = await loadLibrary()
  const byId = new Map(existing.map((item) => [item.id, item]))
  let importedCount = 0

  for (const raw of payload.transcripts) {
    if (!raw || typeof raw !== 'object') continue
    const vid = raw.video_id && /^[\w-]{11}$/.test(raw.video_id)
      ? raw.video_id
      : videoId(raw.url || '')
    if (!vid || !Array.isArray(raw.segments) || !raw.segments.length) continue
    const clean = normalizeDoc({ ...raw, video_id: vid })
    byId.set(clean.id, clean)
    importedCount++
  }

  const merged = [...byId.values()].sort((a, b) =>
    String(b.updated_at).localeCompare(String(a.updated_at)),
  )
  await writeKey(KEYS.library, merged)
  return { merged, importedCount }
}

export const appearanceStorageAdapter = {
  async load() {
    return readKey(KEYS.appearance, null)
  },
  async save(values) {
    await writeKey(KEYS.appearance, values)
  },
  subscribe(listener) {
    if (!hasChromeStorage()) return () => {}
    const onChanged = (changes, area) => {
      if (area === 'local' && changes[KEYS.appearance]?.newValue) {
        listener(changes[KEYS.appearance].newValue)
      }
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  },
}

export function subscribeLibraryChanges(listener) {
  if (!hasChromeStorage()) return () => {}
  const onChanged = (changes, area) => {
    if (area !== 'local') return
    if (changes[KEYS.library] || changes[KEYS.preferences]) {
      listener({
        items: changes[KEYS.library]?.newValue?.map(normalizeDoc),
        prefs: changes[KEYS.preferences]?.newValue
          ? { ...extensionDefaults, ...changes[KEYS.preferences].newValue }
          : undefined,
      })
    }
  }
  chrome.storage.onChanged.addListener(onChanged)
  return () => chrome.storage.onChanged.removeListener(onChanged)
}
