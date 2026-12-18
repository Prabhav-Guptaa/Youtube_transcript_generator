export default function config(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY
  const publishable = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')
  return res.status(200).json(url && publishable ? { url, key } : {})
}
