import test from 'node:test'
import assert from 'node:assert/strict'
import { demoFor, exampleContract } from '../src/demos.ts'
import { run, examples } from '../src/runner.ts'

test('only exact demo identifiers are accepted', () => {
  for (const hash of [
    '',
    '#COMPARE',
    '#compare?key=test',
    '#rate-limit&url=https://example.org',
    '#unknown',
  ]) {
    assert.equal(demoFor(hash), undefined)
  }
  assert.equal(demoFor('#compare').contract, exampleContract)
})

test('built-in comparisons distinguish structural errors from HTTP failures without network', async (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw Error('No fetch expected')
  })
  async function compare(hash) {
    const d = demoFor(hash)
    const params = {
      ...examples[0],
      history: [],
      stream: false,
      temperature: 0.7,
      max: 1024,
      timeout: 5,
      extra: '',
      contract: d.contract,
    }
    return Promise.all(
      ['mock-fast', d.modelB].map((model) =>
        run(
          { mode: 'mock', protocol: 'chat', model, base: '', key: '' },
          params,
          new AbortController().signal,
          () => {},
        ),
      ),
    )
  }
  const [a, b] = await compare('#compare')
  assert.deepEqual([a.status, b.status], [200, 200])
  assert.deepEqual(a.checks, [])
  assert.deepEqual(b.checks, ['$.date 需要 string，实际为 object'])
  const [ok, limited] = await compare('#rate-limit')
  assert.deepEqual([ok.status, limited.status], [200, 429])
  assert.match(limited.error, /配额/)
  assert.equal(fetch.mock.callCount(), 0)
})
