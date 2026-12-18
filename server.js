import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { transcript } from './captions.js'

const share = process.argv.includes('--share')
const port = share ? 0 : Number(process.env.PORT || 3000)
const tunnelHost = randomUUID() + '.invalid'
let publicOrigin
if (share) process.env.APIFY_DISABLED = 'true'
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_PUBLISHABLE_KEY
const cache = new Map()
let busy = false
let starts = []
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
const languages = new Set([
  'auto',
  'en',
  'hi',
  'es',
  'fr',
  'de',
  'pt',
  'ja',
  'ko',
  'zh',
  'it',
  'ar',
  'bn',
  'ta',
  'te',
  'mr',
  'gu',
  'pa',
  'ur',
  'id',
  'nl',
  'ru',
])

const server = createServer(async (req, res) => {
  function json(status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const host = req.headers.host
  if (share) {
    if (!publicOrigin || host !== tunnelHost) return json(403, { error: 'Invalid host' })
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  } else if (!['localhost:' + port, '127.0.0.1:' + port].includes(host)) {
    return json(403, { error: 'Local access only' })
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  const path = req.url.split('?')[0]
  try {
    if (req.method === 'GET' && path === '/api/config') {
      return json(200, { url, key })
    }
    if (req.method === 'POST' && path === '/api/transcript') {
      if (
        req.headers.origin !== (share ? publicOrigin : 'http://' + host) ||
        req.headers['content-type'] !== 'application/json'
      )
        return json(403, { error: 'Invalid origin' })
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) return json(413, { error: 'Invalid request' })
      }
      let input
      try {
        input = JSON.parse(body)
      } catch {
        return json(400, { error: 'Invalid request' })
      }
      const { id, language } = input ?? {}
      if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id) || !languages.has(language))
        return json(400, { error: 'Check the video link and language.' })
      const lookup = id + ':' + language
      if (cache.has(lookup)) return json(200, cache.get(lookup))
      starts = starts.filter((t) => Date.now() - t < 60000)
      if (busy || starts.length >= 6)
        return json(429, { error: 'Please wait a moment before starting another transcript.' })
      busy = true
      starts.push(Date.now())
      const cancel = new AbortController()
      res.on('close', () => cancel.abort())
      try {
        const result = await transcript(
          id,
          language,
          AbortSignal.any([cancel.signal, AbortSignal.timeout(105000)]),
        )
        if (cache.size >= 12) cache.delete(cache.keys().next().value)
        cache.set(lookup, result)
        return json(200, result)
      } catch (e) {
        console.warn('Transcription failed:', e.message.slice(0, 120))
        if (!res.destroyed)
          return json(422, {
            error:
              'Could not retrieve captions. Check that the video is public and has captions, or try Auto-detect.',
          })
        return
      } finally {
        busy = false
      }
    }
    if (req.method !== 'GET' || !/^\/(?:index\.html|assets\/[a-zA-Z0-9._-]+)?$/.test(path))
      return json(404, { error: 'Not found' })
    const file = path === '/' ? '/index.html' : path
    if (!types[extname(file)]) return json(404, { error: 'Not found' })
    const data = await readFile('dist' + file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch {
    if (!res.headersSent) json(500, { error: 'Unable to load this resource.' })
  }
})

server.listen(port, '127.0.0.1', () => {
  if (!share) return console.log('YouTube Transcript Studio running at http://localhost:' + port)
  // Bind a dedicated loopback port before opening the temporary HTTPS tunnel.
  const tunnel = spawn(process.env.CLOUDFLARED_PATH || 'cloudflared', [
    'tunnel', '--no-autoupdate', '--protocol', 'http2',
    '--http-host-header', tunnelHost, '--url', 'http://127.0.0.1:' + server.address().port,
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
  const lines = createInterface({ input: tunnel.stderr })
  lines.on('line', (line) => {
    const link = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0]
    if (link && !publicOrigin) {
      publicOrigin = link
      console.log('Temporary public URL:', link)
    }
    if (/ ERR |Registered tunnel connection/.test(line)) console.log(line)
  })
  tunnel.on('error', (error) => console.error('Tunnel failed:', error.message))
  tunnel.on('close', (code) => {
    process.exitCode = code ?? 1
    server.close()
    server.closeAllConnections()
  })
  process.on('exit', () => { if (tunnel.exitCode === null) tunnel.kill() })
  process.on('SIGINT', () => tunnel.kill())
  process.on('SIGTERM', () => tunnel.kill())
})
