import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { checkPages } from '../scripts/check-pages.mjs'

test('Pages verifier distinguishes a correct deployment from stale HTML, missing assets and wrong MIME', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'apilab-pages-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'assets'))
  const files = {
    'index.html': ['text/html', '<script src="./assets/a.js"></script><link href="./assets/a.css">'],
    'APILab.html': ['text/html', '<script>0</script>'],
    'assets/a.js': ['text/javascript', '0'],
    'assets/a.css': ['text/css', 'body{}'],
  }
  for (const [f, [, value]] of Object.entries(files)) await writeFile(join(dir, f), value)
  const server = createServer((req, res) => {
    const file = req.url.slice('/demo/'.length) || 'index.html'
    if (!req.url.startsWith('/demo/') || !files[file]) {
      res.writeHead(404)
      res.end()
      return
    }
    const [type, text] = files[file]
    res.writeHead(200, { 'content-type': type + '; charset=utf-8' })
    res.end(text)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/demo'
  const valid = await checkPages(url, dir)
  assert.equal(valid.length, 4)
  assert.ok(valid.every((r) => r.ok))
  files['index.html'][1] = '<script src="/src/main.tsx"></script>'
  files['assets/a.js'][0] = 'text/html'
  delete files['assets/a.css']
  const second = await checkPages(url, dir)
  assert.deepEqual(
    second.filter((r) => r.ok).map((r) => r.file),
    ['APILab.html'],
  )
  assert.equal(second.find((r) => r.file === 'assets/a.css').status, 404)
})
