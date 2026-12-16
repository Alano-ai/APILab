import { parseContract } from './contract.ts'
export type Protocol = 'chat' | 'responses' | 'claude' | 'gemini'
export type Mode = 'mock' | 'direct' | 'local'
export type Connection = {
  mode: Mode
  protocol: Protocol
  base: string
  model: string
  key: string
  relayAuth?: boolean
}
export type Turn = { role: 'user' | 'assistant'; content: string }
export type Params = {
  system: string
  prompt: string
  history: Turn[]
  stream: boolean
  temperature: number | null
  max: number
  timeout: number
  extra: string
  contract: string
}
export type Wire = {
  url: string
  path: string
  headers: Record<string, string>
  body: Record<string, unknown>
}
export const names = {
  chat: 'Chat Completions',
  responses: 'Responses',
  claude: 'Claude Messages',
  gemini: 'Gemini',
}
export const presets: [string, Protocol, string, string][] = [
  ['OpenAI · Responses', 'responses', 'https://api.openai.com/v1', ''],
  ['OpenAI · Chat', 'chat', 'https://api.openai.com/v1', ''],
  ['DeepSeek', 'chat', 'https://api.deepseek.com/v1', ''],
  ['通义千问', 'chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1', ''],
  ['Anthropic', 'claude', 'https://api.anthropic.com/v1', ''],
  ['Google Gemini', 'gemini', 'https://generativelanguage.googleapis.com/v1beta', ''],
  ['Ollama', 'chat', 'http://127.0.0.1:11434/v1', ''],
]
export function baseUrl(base: string) {
  let u: URL
  try {
    u = new URL(base.trim())
  } catch {
    throw Error('请输入完整的 API 基础地址。')
  }
  if (
    u.protocol !== 'https:' &&
    !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
  ) {
    throw Error('请使用 HTTPS，本机回环地址可以使用 HTTP。')
  }
  if (u.search || u.hash || u.username || u.password) throw Error('地址不能包含凭据、查询参数或锚点。')
  return u.href.replace(/\/+$/, '')
}

function options(extra: string): Record<string, unknown> {
  if (!extra.trim()) return {}
  let value
  try {
    value = JSON.parse(extra)
  } catch {
    throw Error('扩展参数需要合法的 JSON 对象。')
  }
  if (value === null || Array.isArray(value) || typeof value !== 'object')
    throw Error('扩展参数需要 JSON 对象。')
  const reserved =
    /^(model|messages|input|contents|instructions|system|systemInstruction|stream|store|__proto__|constructor|prototype|authorization|api[_-]?key|headers|url)$/i
  for (const k of Object.keys(value)) if (reserved.test(k)) throw Error('扩展参数中不可覆盖 ' + k)
  return value
}

export function build(c: Connection, p: Params): Wire {
  if (p.contract.trim()) parseContract(p.contract)
  const model = c.model.trim(),
    system = p.system.trim(),
    key = c.key.trim()
  if (!model) throw Error('填写模型 ID 后再运行。')
  if (!p.prompt.trim()) throw Error('请输入用户消息。')
  if (!Number.isInteger(p.max) || p.max < 1 || p.max > 1000000)
    throw Error('最大输出需要在 1 到 1000000 之间。')
  if (!Number.isInteger(p.timeout) || p.timeout < 1 || p.timeout > 600)
    throw Error('超时时间需要在 1 到 600 秒之间。')
  const base = c.mode === 'mock' ? 'https://mock.invalid/v1' : baseUrl(c.base)
  const messages = [...p.history, { role: 'user', content: p.prompt }]
  const temp = p.temperature == null ? {} : { temperature: p.temperature }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const extra = options(p.extra)
  let path: string, body: Wire['body']
  const stream = p.stream
  if (c.protocol === 'gemini') {
    if (!/^[a-zA-Z0-9._-]+$/.test(model) || model === '..' || model === '.')
      throw Error('请填写 Gemini 模型短名，不含 models/ 前缀。')
    path = '/models/' + model + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent')
    if (key) headers['x-goog-api-key'] = key
    const { generationConfig = {}, ...other } = extra
    if (!generationConfig || typeof generationConfig !== 'object' || Array.isArray(generationConfig)) {
      throw Error('Gemini 的 generationConfig 必须是 JSON 对象。')
    }
    if ('generation_config' in other || 'max_output_tokens' in generationConfig) {
      throw Error('Gemini 扩展字段请使用 generationConfig 和 maxOutputTokens。')
    }
    if ('maxOutputTokens' in generationConfig && generationConfig.maxOutputTokens !== p.max) {
      throw Error('扩展参数与最大输出不一致，请通过最大输出设置 maxOutputTokens。')
    }
    if (
      'temperature' in generationConfig &&
      p.temperature !== null &&
      generationConfig.temperature !== p.temperature
    ) {
      throw Error('扩展参数与温度不一致，请通过温度滑块设置或选择服务默认值。')
    }
    body = {
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      ...(system && { systemInstruction: { parts: [{ text: system }] } }),
      generationConfig: { ...temp, maxOutputTokens: p.max, ...generationConfig },
      ...other,
    }
  } else if (c.protocol === 'claude') {
    path = '/messages'
    headers['anthropic-version'] = '2023-06-01'
    if (c.mode === 'direct') headers['anthropic-dangerous-direct-browser-access'] = 'true'
    if (key) headers['x-api-key'] = key
    if (p.temperature !== null && p.temperature > 1)
      throw Error('Claude 的温度上限为 1，可关闭温度设置。')
    body = { model, messages, ...(system && { system }), max_tokens: p.max, stream, ...temp, ...extra }
  } else {
    if (key) headers.Authorization = 'Bearer ' + key
    if (c.protocol === 'responses') {
      path = '/responses'
      body = {
        model,
        input: messages,
        ...(system && { instructions: system }),
        stream,
        store: false,
        max_output_tokens: p.max,
        ...temp,
        ...extra,
      }
    } else {
      path = '/chat/completions'
      const limit =
        new URL(base).hostname === 'api.openai.com'
          ? { max_completion_tokens: p.max }
          : { max_tokens: p.max }
      body = {
        model,
        messages: system ? [{ role: 'system', content: system }, ...messages] : messages,
        stream,
        ...(stream && { stream_options: { include_usage: true } }),
        ...limit,
        ...temp,
        ...extra,
      }
    }
  }
  return { url: base.endsWith(path) ? base : base + path, path, headers, body }
}

export function scrub(s: string, key = '') {
  const cleaned = key.trim() ? s.split(key.trim()).join('[REDACTED]') : s
  return cleaned
    .replace(/\b(?:sk-[\w-]{10,}|AIza[\w-]{20,}|gh[pousr]_[\w-]{20,})/gi, '[REDACTED]')
    .replace(/(Bearer\s+)[^\s"']+/gi, '$1[REDACTED]')
    .replace(
      /("(?:[a-z-]*api[_-]?key|authorization|access_token|password|secret)"\s*:\s*")[^"]*"/gi,
      '$1[REDACTED]"',
    )
}
export function curl(
  c: Connection,
  p: Params,
  variable: 'API_KEY' | 'API_KEY_A' | 'API_KEY_B' = 'API_KEY',
) {
  // Reproduce the upstream request. Never forward a shell credential to an anonymous endpoint.
  const authenticated = c.mode === 'local' ? c.relayAuth : c.mode === 'direct' && !!c.key.trim()
  const w = build({ ...c, key: authenticated ? 'API_KEY' : '' }, p)
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
  return [
    'curl -N ' + quote(scrub(w.url, c.key)),
    ...Object.entries(w.headers).map(
      ([k, v]) => '-H "' + k + ': ' + v.replace('API_KEY', '${' + variable + '}') + '"',
    ),
    '--data-raw ' + quote(scrub(JSON.stringify(w.body, null, 2), c.key)),
  ].join(' \\\n  ')
}
