import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { labServer } from '../server.mjs'
import { build, curl, scrub } from '../src/protocol.ts'
import { frames, run } from '../src/runner.ts'
import { validate } from '../src/contract.ts'

const c = {
  base: 'https://example.test/v1',
  protocol: 'chat',
  mode: 'direct',
  model: 'demo',
  key: 'temporary-test-key',
}
const p = {
  system: 'system',
  prompt: 'hello',
  history: [],
  max: 80,
  timeout: 5,
  temperature: null,
  stream: true,
  extra: '',
  contract: '',
}
const fake = 'temporary-test-key'
test('wire format, endpoints, role mapping and optional parameters', () => {
  const a = build(c, p)
  assert.equal(a.headers.Authorization, 'Bearer ' + fake)
  assert.equal(a.url, c.base + '/chat/completions')
  assert.equal(a.body.messages[0].role, 'system')
  assert.ok(!('temperature' in a.body))
  assert.equal(build({ ...c, base: a.url }, p).url, a.url)
  const b = build({ ...c, protocol: 'responses' }, p)
  assert.equal(b.body.store, false)
  assert.equal(b.body.instructions, 'system')
  assert.equal(b.body.max_output_tokens, 80)
  const d = build({ ...c, protocol: 'claude' }, p)
  assert.equal(d.body.system, 'system')
  assert.equal(d.headers['x-api-key'], fake)
  const g = build(
    { ...c, protocol: 'gemini' },
    { ...p, history: [{ role: 'assistant', content: 'ok' }] },
  )
  assert.equal(g.body.contents[0].role, 'model')
  assert.equal(g.headers['x-goog-api-key'], fake)
  assert.equal(g.url, c.base + '/models/demo:streamGenerateContent?alt=sse')
  assert.equal(
    build({ ...c, protocol: 'gemini' }, { ...p, stream: false }).path,
    '/models/demo:generateContent',
  )
  assert.equal(build({ ...c, base: 'https://api.openai.com/v1' }, p).body.max_completion_tokens, 80)
})
test('Gemini merges generation options without dropping the configured limits', () => {
  const gemini = { ...c, protocol: 'gemini' }
  const config = { topP: 0.95, responseMimeType: 'application/json', responseSchema: { type: 'STRING' } }
  const args = {
    ...p,
    temperature: 0.5,
    extra: JSON.stringify({ generationConfig: config, safetySettings: [] }),
  }
  for (const stream of [true, false]) {
    const { body } = build(gemini, { ...args, stream })
    assert.deepEqual(body.generationConfig, { ...config, temperature: 0.5, maxOutputTokens: 80 })
    assert.deepEqual(body.safetySettings, [])
  }
  for (const generationConfig of [
    null,
    [],
    1,
    { temperature: 1 },
    { maxOutputTokens: 9999 },
    { max_output_tokens: 10 },
  ]) {
    assert.throws(() => build(gemini, { ...args, extra: JSON.stringify({ generationConfig }) }))
  }
  assert.equal(
    build(gemini, { ...p, extra: '{"generationConfig":{"temperature":0}}' }).body.generationConfig
      .temperature,
    0,
  )
})
test('no key in cURL, blocks credentials and URL overrides', () => {
  assert.ok(!curl(c, p).includes(fake))
  assert.match(curl(c, p), /API_KEY/)
  assert.ok(!scrub('Bearer super_secret_value').includes('super_secret_value'))
  for (const base of [
    'https://bob:pass@example.test',
    'http://example.test',
    'https://example.test?k=x',
    'bad',
  ])
    assert.throws(() => build({ ...c, base }, p))
  for (const extra of ['{', 'null', '[]', '{"stream":false}', '{"authorization":"X"}'])
    assert.throws(() => build(c, { ...p, extra }))
  assert.throws(() => build(c, { ...p, contract: '{' }))
})
test('cURL never adds auth to anonymous requests and separates comparison credentials', () => {
  for (const protocol of ['chat', 'responses', 'claude', 'gemini']) {
    const anonymous = { ...c, protocol, key: ' ' }
    for (const mode of ['mock', 'direct', 'local']) {
      assert.doesNotMatch(curl({ ...anonymous, mode }, p), /Authorization|api-key|API_KEY/i)
    }
    const relay = curl({ ...anonymous, mode: 'local', relayAuth: true }, p, 'API_KEY_A')
    assert.match(relay, /API_KEY_A/)
    const direct = curl({ ...c, protocol }, p, 'API_KEY_B')
    assert.match(direct, /API_KEY_B/)
    assert.ok(!direct.includes(fake))
  }
})
test('required JSON fields, types, nested arrays and invalid JSON', () => {
  assert.deepEqual(validate('{"a":[{"b":42}],"more":2}', '{"a":[{"b":0}]}'), [])
  assert.deepEqual(validate('{"a":[{},{"b":false}]}', '{"a":[{"b":0}]}'), [
    '$.a[0].b 缺失',
    '$.a[1].b 需要 number，实际为 boolean',
  ])
  assert.equal(validate('```json\n{}\n```', '{}').length, 1)
})
test('multibyte SSE framing, CRLF, multiline fields, no terminal newline', async () => {
  const data = new TextEncoder().encode(': keepalive\r\ndata: 你好\r\ndata: 世界\r\n\r\ndata: [DONE]')
  const stream = new ReadableStream({
    start(s) {
      for (const b of data) s.enqueue(new Uint8Array([b]))
      s.close()
    },
  })
  assert.deepEqual(await Array.fromAsync(frames(stream)), ['你好\n世界', '[DONE]'])
})
test('SSE supports CR, LF and split CRLF even in the same UTF-8 event', async () => {
  for (const eol of ['\r', '\n', '\r\n']) {
    const input = [
      ': ping',
      'event: message',
      'data:   中文',
      'data',
      'data: 下行',
      '',
      'data: [DONE]',
      '',
      '',
    ].join(eol)
    const bytes = new TextEncoder().encode(input)
    for (let cut = 1; cut < bytes.length; cut++) {
      const stream = new ReadableStream({
        start(s) {
          s.enqueue(bytes.slice(0, cut))
          s.enqueue(bytes.slice(cut))
          s.close()
        },
      })
      assert.deepEqual(await Array.fromAsync(frames(stream)), ['  中文\n\n下行', '[DONE]'])
    }
  }
  const mixed = new Response('data: hello\r\ndata: world\r\rdata: next\n\n')
  assert.deepEqual(await Array.fromAsync(frames(mixed.body)), ['hello\nworld', 'next'])
})
const payloads = {
  chat: [
    { choices: [{ delta: { content: '你好' } }] },
    { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } },
    '[DONE]',
  ],
  responses: [
    { type: 'response.output_text.delta', delta: '你好' },
    { type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 2 } } },
  ],
  claude: [
    { type: 'message_start', message: { usage: { input_tokens: 5 } } },
    { type: 'content_block_delta', delta: { text: '你好' } },
    { type: 'message_delta', usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ],
  gemini: [
    {
      candidates: [{ content: { parts: [{ text: '你好' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
    },
  ],
}
async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return 'http://127.0.0.1:' + server.address().port
}
for (const protocol of Object.keys(payloads))
  test(protocol + ' round trip, SSE and JSON', async (t) => {
    const base = await listen(
      t,
      createServer((req, res) => {
        const url = req.url
        res.setHeader('x-request-id', 'rid')
        if (url.startsWith('/plain')) {
          res.setHeader('content-type', 'application/json')
          res.end(
            JSON.stringify(
              {
                chat: { choices: [{ message: { content: 'ok' } }] },
                responses: { output: [{ content: [{ text: 'ok' }] }] },
                claude: { content: [{ text: 'ok' }] },
                gemini: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] },
              }[protocol],
            ),
          )
        } else {
          res.setHeader('content-type', 'text/event-stream')
          for (const d of payloads[protocol])
            res.write('data: ' + (typeof d === 'string' ? d : JSON.stringify(d)) + '\n\n')
          res.end()
        }
      }),
    )
    const call = (stream) =>
      run(
        { ...c, protocol, base: base + (stream ? '' : '/plain') },
        { ...p, stream },
        new AbortController().signal,
        () => {},
      )
    const result = await call(true)
    assert.equal(result.error, undefined)
    assert.equal(result.text, '你好')
    assert.equal(result.requestId, 'rid')
    assert.equal(result.total, 7)
    assert.ok(result.duration >= result.first)
    assert.equal((await call(false)).text, 'ok')
  })
test('Claude cache reads and writes count once in regular and cumulative SSE usage', async (t) => {
  const usage = {
    input_tokens: 20,
    cache_creation_input_tokens: 60,
    cache_read_input_tokens: 100,
    output_tokens: 5,
  }
  const base = await listen(
    t,
    createServer((req, res) => {
      if (req.url.startsWith('/stream')) {
        res.setHeader('content-type', 'text/event-stream')
        for (const data of [
          { type: 'message_start', message: { usage: { ...usage, output_tokens: 1 } } },
          { type: 'content_block_delta', delta: { text: 'ok' } },
          { type: 'message_delta', usage },
          { type: 'message_delta', usage: { output_tokens: 5 } },
          { type: 'message_stop' },
        ])
          res.write('data: ' + JSON.stringify(data) + '\n\n')
        res.end()
      } else res.end(JSON.stringify({ content: [{ text: 'ok' }], usage }))
    }),
  )
  for (const stream of [true, false]) {
    const r = await run(
      { ...c, protocol: 'claude', base: base + (stream ? '/stream' : '') },
      { ...p, stream },
      new AbortController().signal,
      () => {},
    )
    assert.equal(r.error, undefined)
    assert.deepEqual(
      [r.uncachedInput, r.cacheWrite, r.cacheRead, r.input, r.output, r.total],
      [20, 60, 100, 180, 5, 185],
    )
  }
  const other = await run(
    { ...c, protocol: 'responses', base },
    { ...p, stream: false },
    new AbortController().signal,
    () => {},
  )
  assert.equal(other.input, 20)
})
test('partial output, HTTP errors, key redaction and timeout', async (t) => {
  const base = await listen(
    t,
    createServer((req, res) => {
      if (req.url.startsWith('/timeout')) return
      if (req.url.startsWith('/limit')) {
        res.writeHead(429)
        res.end(JSON.stringify({ error: { message: 'failed ' + fake } }))
        return
      }
      res.setHeader('content-type', 'text/event-stream')
      res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')
    }),
  )
  const call = (path) =>
    run({ ...c, base: base + path }, { ...p, timeout: 1 }, new AbortController().signal, () => {})
  const a = await call('')
  assert.match(a.error, /断开/)
  assert.equal(a.text, 'partial')
  const b = await call('/limit')
  assert.equal(b.status, 429)
  assert.ok(!JSON.stringify(b).includes(fake))
  assert.match((await call('/timeout')).error, /超时/)
})
test('mock requests make no network calls, support cancel and independent checks', async () => {
  const ac = new AbortController()
  const pending = run({ ...c, mode: 'mock' }, p, ac.signal, () => {})
  ac.abort()
  assert.match((await pending).error, /停止/)
  const r = await run(
    { ...c, mode: 'mock' },
    { ...p, stream: false, contract: '{}' },
    new AbortController().signal,
    () => {},
  )
  assert.equal(r.checks.length, 1)
})
test('loopback relay restricts origin, path and upstream; never serves secrets or follows redirects', async (t) => {
  const upstream = await listen(
    t,
    createServer((req, res) => {
      assert.equal(req.headers.authorization, 'Bearer ' + fake)
      if (req.url.startsWith('/redirect')) {
        res.writeHead(302, { location: '/other' })
        res.end()
        return
      }
      assert.equal(req.url, '/v1/chat/completions')
      res.end('{"ok":true}')
    }),
  )
  const config = { key: fake, model: 'demo', protocol: 'chat', base: upstream + '/v1' }
  const base = await listen(t, labServer(config))
  const metadata = await (await fetch(base + '/__lab')).json()
  assert.equal(metadata.key, undefined)
  assert.equal((await fetch(base + '/.env.local')).status, 404)
  const call = (url, origin = base, path = '/chat/completions') =>
    fetch(url + '/__lab' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: '{}',
    })
  assert.equal((await call(base, 'https://example.test')).status, 403)
  assert.equal((await call(base, base, '/messages')).status, 403)
  assert.deepEqual(await (await call(base)).json(), { ok: true })
  const redirect = await listen(t, labServer({ ...config, base: upstream + '/redirect' }))
  assert.equal((await call(redirect, redirect)).status, 502)
})
