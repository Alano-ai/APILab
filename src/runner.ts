import { build, scrub, type Connection, type Params } from './protocol.ts'

import { validate } from './contract.ts'
export type Result = {
  checks?: string[]
  status: number
  duration: number
  first?: number
  input?: number
  uncachedInput?: number
  cacheRead?: number
  cacheWrite?: number
  output?: number
  total?: number
  text: string
  chunks: number[]
  raw: string
  requestId?: string
  error?: string
  notice?: string
  done: boolean
}
export const empty = (): Result => ({
  status: 0,
  duration: 0,
  text: '',
  chunks: [],
  raw: '',
  done: false,
})
export const examples = [
  {
    name: '提取结构化数据',
    system: '你是数据提取助手。仅返回合法的 JSON，不要添加解释。',
    prompt: '从这句话中提取城市、日期和活动：\n“10 月 18 日，上海将举办一场开源开发者大会。”',
  },
  {
    name: '翻译成英文',
    system: '请把中文翻译成自然、简洁的英文。',
    prompt: '好的开发工具能让复杂的问题更容易被发现。',
  },
  {
    name: '解释代码',
    system: '请用中文简短解释代码，并给出一个例子。',
    prompt: '解释 JavaScript 中的 [...new Set(items)]。',
  },
]
const mockTexts = [
  JSON.stringify({ city: '上海', date: '10月18日', event: '开源开发者大会' }, null, 2),
  'Good developer tools make complex problems easier to spot.',
  '这段代码通过 **Set** 去掉重复的元素，再用展开语法生成新数组，保留首次出现的顺序。\n\n例如，\`[3, 1, 3, 2]\` 会变成 \`[3, 1, 2]\`。',
]
const delay = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
async function mock(c: Connection, p: Params, signal: AbortSignal) {
  await delay(140, signal)
  if (c.model === 'mock-429')
    return Response.json({ error: { message: '模拟配额已用完，请稍后重试。' } }, { status: 429 })
  const index = examples.findIndex((e) => e.prompt === p.prompt)
  let text = mockTexts[index] ?? '本地回显 · 未调用模型\n\n' + p.prompt
  if (c.model === 'mock-pro')
    text =
      index === 0
        ? JSON.stringify(
            { city: '上海', date: { month: 10, day: 18 }, event: '开源开发者大会' },
            null,
            2,
          )
        : '模拟对比 B\n\n' + text
  const usage = {
    prompt_tokens: Math.ceil(JSON.stringify([p.system, p.history, p.prompt]).length / 2),
    completion_tokens: Math.ceil(text.length / 2),
  }
  if (!p.stream) return Response.json({ choices: [{ message: { content: text } }], usage })
  const parts = text.match(/[\s\S]{1,5}/gu) ?? []
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      async pull(controller) {
        await delay(c.model === 'mock-pro' ? 64 : 38, signal)
        if (parts.length) {
          controller.enqueue(
            encoder.encode(
              'data: ' + JSON.stringify({ choices: [{ delta: { content: parts.shift() } }] }) + '\n\n',
            ),
          )
        } else {
          controller.enqueue(
            encoder.encode('data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]\n\n'),
          )
          controller.close()
        }
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

// Decode UTF-8 before framing. A single SSE event may span several TCP chunks.
export async function* frames(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader(),
    decoder = new TextDecoder()
  let size = 0,
    pending = '',
    skipLF = false
  const fields: string[] = []
  function line(s: string) {
    if (!s) {
      const data = fields.join('\n')
      fields.length = 0
      return data.trim() ? data : undefined
    }
    if (s === 'data') fields.push('')
    // SSE strips exactly one optional ASCII space after the colon.
    if (s.startsWith('data:')) fields.push(s.slice(s[5] === ' ' ? 6 : 5))
  }
  try {
    while (true) {
      const { value, done } = await reader.read()
      size += value?.byteLength ?? 0
      if (size > 8 * 1024 * 1024) throw Error('响应超过 8 MiB，请降低输出上限。')
      const chunk = decoder.decode(value, { stream: !done })
      let start = 0
      for (let i = 0; i < chunk.length; i++) {
        const ch = chunk[i]
        if (skipLF) {
          skipLF = false
          if (ch === '\n') {
            start = i + 1
            continue
          }
        }
        if (ch !== '\n' && ch !== '\r') continue
        const event = line(pending + chunk.slice(start, i))
        pending = ''
        start = i + 1
        skipLF = ch === '\r'
        if (event !== undefined) yield event
      }
      pending += chunk.slice(start)
      if (done) break
    }
    // Tolerate gateways that omit the final blank line; run() checks completion separately.
    if (pending) line(pending)
    const last = line('')
    if (last !== undefined) yield last
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

type Packet = Record<string, any>
function decode(d: Packet, r: Result, protocol: Connection['protocol']) {
  if (d.error || d.type === 'error' || d.type === 'response.failed')
    throw Error(d.error?.message ?? d.response?.error?.message ?? d.message ?? '服务返回了错误事件。')
  const u = d.usage ?? d.response?.usage ?? d.message?.usage ?? d.usageMetadata
  if (u) {
    const count = (n: unknown) =>
      typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined
    if (protocol === 'claude') {
      // The counters are cumulative and later message_delta events can omit the input fields.
      r.uncachedInput = count(u.input_tokens) ?? r.uncachedInput
      r.cacheRead = count(u.cache_read_input_tokens) ?? r.cacheRead
      r.cacheWrite = count(u.cache_creation_input_tokens) ?? r.cacheWrite
      if (r.uncachedInput !== undefined)
        r.input = r.uncachedInput + (r.cacheRead ?? 0) + (r.cacheWrite ?? 0)
    } else {
      r.input = count(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount) ?? r.input
    }
    r.output = count(u.completion_tokens ?? u.output_tokens ?? u.candidatesTokenCount) ?? r.output
    r.total =
      count(u.total_tokens ?? u.totalTokenCount) ??
      (r.input != null && r.output != null ? r.input + r.output : undefined)
  }
  const choice = d.choices?.[0],
    candidate = d.candidates?.[0]
  if (
    choice?.finish_reason === 'length' ||
    candidate?.finishReason === 'MAX_TOKENS' ||
    d.type === 'response.incomplete' ||
    d.status === 'incomplete' ||
    (d.stop_reason ?? d.delta?.stop_reason) === 'max_tokens'
  ) {
    r.notice = '输出可能被截断，请检查输出上限和原始事件。'
  }
  if (d.type === 'response.output_text.delta' || d.type === 'response.refusal.delta') return d.delta
  if (d.type === 'content_block_delta') return d.delta?.text
  const parts = (arr: Packet[]) =>
    arr
      ?.filter((x) => !x.thought)
      .map((x) => x.text ?? x.refusal ?? '')
      .join('')
  return (
    choice?.delta?.content ??
    choice?.message?.content ??
    choice?.message?.refusal ??
    parts(candidate?.content?.parts) ??
    parts(d.content) ??
    d.output_text ??
    d.output?.map((o: Packet) => parts(o.content)).join('') ??
    ''
  )
}
const tips: Record<number, string> = {
  400: '检查协议和扩展参数，可尝试关闭温度或流式输出。',
  401: '核对密钥和目标服务，切换地址后需要重填密钥。',
  403: '检查项目权限或模型访问范围。',
  404: '核对基础地址的版本路径和模型 ID。',
  429: '请求频率或额度受限，请检查配额后再试。',
  502: '检查上游服务或本机连接。',
}
export async function run(
  c: Connection,
  p: Params,
  parent: AbortSignal,
  update: (v: Result) => void,
): Promise<Result> {
  const r = empty(),
    started = performance.now(),
    elapsed = () => Math.round(performance.now() - started)
  const controller = new AbortController(),
    signal = controller.signal
  const stop = () => controller.abort()
  if (parent.aborted) stop()
  parent.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, p.timeout * 1000)
  const clean = (s: string) => scrub(s, c.key)
  let last = -100,
    raw = '',
    text = ''
  const emit = () => {
    r.duration = elapsed()
    r.raw = clean(raw)
    r.text = clean(text)
    update({ ...r, chunks: [...r.chunks] })
  }
  try {
    const w = build(c, p)
    signal.throwIfAborted()
    const response =
      c.mode === 'mock'
        ? await mock(c, p, signal)
        : await fetch(c.mode === 'local' ? '/__lab' + w.path : w.url, {
            method: 'POST',
            headers: w.headers,
            body: JSON.stringify(w.body),
            signal,
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
          })
    r.status = response.status
    r.requestId = clean(response.headers.get('x-request-id') ?? response.headers.get('request-id') ?? '')
    const isStream = response.headers.get('content-type')?.includes('text/event-stream')
    function accept(data: string) {
      if (raw.length < 200000) raw += data.slice(0, 200000 - raw.length) + '\n'
      let d: Packet
      try {
        d = JSON.parse(data)
      } catch {
        throw Error('返回内容不是合法 JSON。请检查地址、协议和原始数据。')
      }
      const delta = decode(d, r, c.protocol)
      if (typeof delta === 'string' && delta) {
        text += delta
        r.first ??= elapsed()
        if (r.chunks.length < 4000) r.chunks.push(elapsed())
      }
      if (elapsed() - last > 40) {
        last = elapsed()
        emit()
      }
      return d
    }
    if (!response.ok) {
      raw = (await response.text()).slice(0, 12000)
      let msg = ''
      try {
        const d = JSON.parse(raw)
        msg = d.error?.message ?? d.message ?? ''
      } catch {
        /* non-JSON gateway error */
      }
      throw Error([tips[r.status] ?? '服务请求失败。', msg].join(' ').trim())
    }
    if (isStream && response.body) {
      let completed = false
      for await (const event of frames(response.body)) {
        if (event.trim() === '[DONE]') {
          completed = true
          break
        }
        const d = accept(event)
        if (
          ['response.completed', 'response.incomplete', 'message_stop'].includes(d.type) ||
          d.candidates?.[0]?.finishReason ||
          d.choices?.[0]?.finish_reason
        )
          completed = true
      }
      if (!completed) throw Error('流已断开，未收到完成标记。已保留部分输出。')
    } else {
      const data = await response.text()
      if (data.length > 8 * 1024 * 1024) throw Error('响应过大，请降低输出上限。')
      accept(data)
      if (p.stream && !r.notice) r.notice = '服务返回普通 JSON，未使用流式传输。'
    }
    if (!text) r.notice = r.notice ?? '未收到文本内容，检查原始数据里的工具调用或过滤信息。'
    if (p.contract.trim()) r.checks = validate(text, p.contract)
  } catch (e) {
    r.error = parent.aborted
      ? '已停止本次请求。'
      : signal.aborted
        ? '请求超时，检查连接或延长超时时间。'
        : e instanceof TypeError
          ? '连接失败。检查网络、地址和服务的跨域限制，或改用本机服务。'
          : clean((e as Error).message)
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', stop)
    r.done = true
    emit()
  }
  return r
}
