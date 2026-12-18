import { createClient } from '@supabase/supabase-js'
import { defaults } from './shared/transcriptUtils.js'

export {
  defaults,
  languages,
  languageName,
  videoId,
  clock,
  serialize,
} from './shared/transcriptUtils.js'

const { url, key } = await fetch('/api/config').then((r) => r.json())
export const supabase = url && key ? createClient(url, key) : null
export function googleEnabled() {
  return fetch(url + '/auth/v1/settings', { headers: { apikey: key }, cache: 'no-store' })
    .then((r) => r.json())
    .then((data) => !!data.external?.google)
    .catch(() => false)
}

const localKey = 'studio.library.v1'
function readGuest() {
  return JSON.parse(localStorage.getItem(localKey) || '[]')
}
function checked(result) {
  if (result.error) throw result.error
  return result.data
}
export async function loadLibrary(user) {
  if (!user)
    return [
      readGuest(),
      JSON.parse(localStorage.getItem('studio.preferences') || 'null') || defaults,
    ]
  const [rows, prefs] = await Promise.all([
    supabase
      .from('transcripts')
      .select('id,title,channel,language,video_id,duration,favorite,updated_at')
      .order('updated_at', { ascending: false }),
    supabase.from('preferences').select('language,timestamps,autosave,format').maybeSingle(),
  ])
  return [checked(rows), checked(prefs) || defaults]
}
export async function getDocument(row) {
  if (row.segments) return row
  return checked(await supabase.from('transcripts').select('*').eq('id', row.id).single())
}
export async function savePreferences(user, values) {
  if (!user) return localStorage.setItem('studio.preferences', JSON.stringify(values))
  checked(await supabase.from('preferences').upsert({ ...values, user_id: user.id }))
}
export async function persist(user, row, mode) {
  if (!user) {
    const items = readGuest().filter((item) => item.id !== row.id)
    if (mode !== 'delete') items.unshift(row)
    localStorage.setItem(localKey, JSON.stringify(items))
    return
  }
  const table = supabase.from('transcripts')
  if (mode === 'delete') checked(await table.delete().eq('id', row.id))
  else if (mode === 'star') checked(await table.update({ favorite: row.favorite }).eq('id', row.id))
  else checked(await table.upsert({ ...row, user_id: user.id }))
}
