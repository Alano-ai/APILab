import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex')
const types = { js: /^(?:text|application)\/javascript$/i, html: /^text\/html$/i, css: /^text\/css$/i }

// Only request known local build outputs. Do not follow remote HTML links or redirects.
export async function checkPages(base, dir = 'dist') {
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  const assets = [...html.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+\.(?:js|css))"/g)].map((m) => m[1])
  if (!assets.some((file) => file.endsWith('.js')) || !assets.some((file) => file.endsWith('.css')))
    throw Error('Expected the built index.html. Run npm run build first.')
  const root = new URL(base)
  if (!root.pathname.endsWith('/')) root.pathname += '/'
  const files = ['index.html', 'APILab.html', ...new Set(assets)]
  return Promise.all(
    files.map(async (file) => {
      const expected = sha(await readFile(join(dir, file)))
      const url = new URL(file === 'index.html' ? '' : file, root)
      try {
        const r = await fetch(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
          cache: 'no-store',
        })
        const type = r.headers.get('content-type')?.split(';')[0].trim() ?? ''
        const mimeOk = types[file.split('.').pop()].test(type)
        const actual = sha(Buffer.from(await r.arrayBuffer()))
        return {
          file,
          expected,
          actual,
          type,
          status: r.status,
          ok: r.status === 200 && mimeOk && actual === expected,
        }
      } catch (e) {
        return { file, expected, ok: false, error: e.cause?.message ?? e.message }
      }
    }),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = await checkPages(process.argv[2] || 'https://alano-ai.github.io/APILab/')
  for (const row of rows) {
    console.log(
      row.ok ? 'PASS' : 'FAIL',
      row.file,
      row.error ?? [row.status, row.type, row.actual].join(' '),
    )
    if (!row.ok) {
      console.error('Expected SHA-256:', row.expected)
      process.exitCode = 1
    }
  }
}
