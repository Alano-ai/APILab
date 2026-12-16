// Optional same-origin relay for one operator-configured upstream only.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { baseUrl } from './src/protocol.ts'

export function labServer({ base, key, protocol, model }) {
  const upstream = baseUrl(base)
  const routes = {
    chat: /^\/chat\/completions$/,
    responses: /^\/responses$/,
    claude: /^\/messages$/,
    gemini: /^\/models\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*:(generateContent|streamGenerateContent\?alt=sse)$/,
  }
  if (!Object.hasOwn(routes, protocol)) throw Error('Invalid LAB_PROTOCOL')
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    const path = req.url
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return send(403, {})
    try {
      if (req.method === 'GET') {
        if (path === '/__lab') return send(200, { base: upstream, protocol, model, relayAuth: !!key })
        if (path !== '/' && path !== '/index.html') return send(404, {})
        const html = await readFile(new URL('./dist/APILab.html', import.meta.url))
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      }
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json' ||
        !path.startsWith('/__lab/') ||
        !routes[protocol].test(path.slice(6))
      )
        return send(403, {})
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 2 * 1024 * 1024) return send(413, {})
        chunks.push(chunk)
      }
      const headers = { 'Content-Type': 'application/json' }
      if (protocol === 'claude') headers['anthropic-version'] = '2023-06-01'
      if (key) {
        if (protocol === 'gemini') headers['x-goog-api-key'] = key
        else if (protocol === 'claude') headers['x-api-key'] = key
        else headers.Authorization = 'Bearer ' + key
      }
      const abort = new AbortController()
      res.on('close', () => abort.abort())
      const r = await fetch(upstream + path.slice(6), {
        method: 'POST',
        redirect: 'error',
        headers,
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(610000)]),
        body: Buffer.concat(chunks),
      })
      const type = r.headers.get('content-type')?.includes('text/event-stream')
        ? 'text/event-stream'
        : 'application/json'
      res.writeHead(r.status, {
        'Content-Type': type,
        'X-Request-Id': r.headers.get('x-request-id') ?? r.headers.get('request-id') ?? '',
      })
      if (r.body) await pipeline(Readable.fromWeb(r.body), res)
      else res.end()
    } catch {
      if (!res.headersSent) send(502, { error: { message: '本机服务无法读取构建文件或连接指定上游。' } })
      else res.destroy()
    }
  })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LAB_PORT || 4317)
  labServer({
    base: process.env.LAB_BASE || 'http://127.0.0.1:11434/v1',
    key: process.env.LAB_KEY,
    protocol: process.env.LAB_PROTOCOL || 'chat',
    model: process.env.LAB_MODEL || '',
  }).listen(port, '127.0.0.1', () => console.log('APILab: http://127.0.0.1:' + port))
}
