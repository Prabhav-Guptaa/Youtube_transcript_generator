import { apify } from '../captions.js'
import { languages } from '../src/shared/transcriptUtils.js'

const recent = new Map()
const windowMs = 60_000

export default async function transcript(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const send = (status, error) => res.status(status).json({ error })
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return send(405, 'Method not allowed.')
  }
  if (req.headers.origin !== 'https://' + req.headers.host ||
      req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return send(403, 'Invalid request origin or content type.')
  }

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY
  if (!process.env.APIFY_TOKEN ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url ?? '') ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    return send(503, 'Online transcript generation has not been configured yet.')
  }
  const authorization = req.headers.authorization
  if (!authorization?.startsWith('Bearer ')) {
    return send(401, 'Sign in to generate transcripts on the website.')
  }
  const { id, language } = req.body ?? {}
  if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id) ||
      typeof language !== 'string' || !Object.hasOwn(languages, language)) {
    return send(400, 'Check the video link and language.')
  }

  let user
  try {
    const response = await fetch(new URL('/auth/v1/user', url), {
      headers: { apikey: key, Authorization: authorization },
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401 || response.status === 403) {
      return send(401, 'Your session expired. Sign in again to generate a transcript.')
    }
    if (!response.ok) return send(503, 'Sign-in verification is temporarily unavailable.')
    user = await response.json()
  } catch {
    return send(503, 'Sign-in verification is temporarily unavailable.')
  }
  if (!user?.id) return send(401, 'Sign in to generate transcripts on the website.')

  const now = Date.now()
  for (const [userId, last] of recent) {
    if (now - last >= windowMs) recent.delete(userId)
  }
  if (recent.has(user.id) || recent.size >= 30) {
    res.setHeader('Retry-After', '60')
    return send(429, 'Please wait a minute before generating another transcript.')
  }
  recent.set(user.id, now)
  try {
    const result = await apify(id, language, AbortSignal.timeout(53_000))
    return res.status(200).json(result)
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return send(504, 'Caption retrieval timed out. Please try again.')
    }
    return send(422, 'Could not retrieve captions. Check that the video is public and has captions.')
  }
}
