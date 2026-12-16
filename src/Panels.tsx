import { useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Box,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Globe2,
  Server,
  Timer,
  Clock3,
  Coins,
  SlidersHorizontal,
  RotateCcw,
  CornerDownLeft,
  Check,
  AlertCircle,
  Download,
  Activity,
  FileJson2,
} from 'lucide-react'
import { names, presets, type Connection, type Params, type Protocol } from './protocol.ts'
import type { Result } from './runner.ts'

export function Icon({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  )
}
export function CopyButton({ text }: { text: string }) {
  const [state, set] = useState('')
  return (
    <button
      className="icon"
      title="复制"
      aria-label="复制"
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set('已复制')
        } catch {
          set('请手动选择复制')
        }
        setTimeout(() => set(''), 1800)
      }}
    >
      {state ? <span className="copied">{state}</span> : <Copy />}
    </button>
  )
}
export function Toggle({
  active,
  onChange,
  label,
}: {
  active: boolean
  onChange: () => void
  label: string
}) {
  return (
    <button
      type="button"
      className="switch"
      aria-label={label || '流式输出'}
      role="switch"
      aria-checked={active}
      onClick={onChange}
    >
      <i />
      {label}
    </button>
  )
}
export function Code({ text }: { text: string }) {
  return (
    <pre className="code">
      {text.split('\n').map((line, i) => (
        <div key={i}>
          <span>{i + 1}</span>
          <code>
            {line.split(/("(?:[^"\\]|\\.)*"\s*:?)/g).map((t, j) =>
              j % 2 ? (
                <b key={j} className={t.endsWith(':') ? 'prop' : 'str'}>
                  {t}
                </b>
              ) : (
                t
              ),
            )}
            {!line && ' '}
          </code>
        </div>
      ))}
    </pre>
  )
}
type Inputs = {
  c: Connection
  set: (next: Connection) => void
  local?: Connection
  letter: string
}
function Connect({ c, set, local, letter }: Inputs) {
  const [visible, reveal] = useState(false)
  const direct = c.mode === 'direct',
    mock = c.mode === 'mock'
  function change(mode: Connection['mode']) {
    reveal(false)
    if (mode === 'local' && local) set(local)
    else if (mode === 'direct')
      set({ mode: 'direct', base: presets[0][2], model: '', key: '', protocol: 'responses' })
    else
      set({
        mode: 'mock',
        base: '',
        model: letter === 'B' ? 'mock-pro' : 'mock-fast',
        key: '',
        protocol: 'chat',
      })
  }
  const preset = presets.findIndex((x) => x[2] === c.base && x[1] === c.protocol)
  return (
    <div className="stack">
      <label>
        连接方式 {letter && <strong className="letter">{letter}</strong>}
        <div className="select">
          {mock ? <Box /> : direct ? <Globe2 /> : <Server />}
          <select
            aria-label={'连接方式' + letter}
            value={c.mode}
            onChange={(e) => change(e.target.value as Connection['mode'])}
          >
            <option value="mock">本地模拟</option>
            <option value="direct">浏览器直连</option>
            {local && <option value="local">本机服务</option>}
          </select>
          <ChevronDown />
        </div>
      </label>
      {direct && (
        <>
          <label>
            服务预设
            <select
              value={preset}
              onChange={(e) => {
                const row = presets[+e.target.value]
                reveal(false)
                set({
                  ...c,
                  base: row?.[2] ?? '',
                  key: '',
                  model: row?.[3] ?? '',
                  protocol: row?.[1] ?? 'chat',
                })
              }}
            >
              <option value={-1}>自定义</option>
              {presets.map(([name], i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            接口协议
            <select
              value={c.protocol}
              onChange={(e) => set({ ...c, protocol: e.target.value as Protocol, key: '' })}
            >
              {Object.entries(names).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Base URL
            <input
              type="url"
              spellCheck={false}
              placeholder="https://api.example.com/v1"
              value={c.base}
              onChange={(e) => set({ ...c, base: e.target.value, key: '' })}
            />
          </label>
          <label>
            API Key <small>仅本页内存</small>
            <div className="secret">
              <input
                autoComplete="off"
                spellCheck={false}
                type={visible ? 'text' : 'password'}
                placeholder="可留空 · 建议使用短期密钥"
                value={c.key}
                onChange={(e) => set({ ...c, key: e.target.value })}
              />
              <Icon label="显示或隐藏密钥" onClick={() => reveal(!visible)}>
                {visible ? <EyeOff /> : <Eye />}
              </Icon>
            </div>
          </label>
          <p className="muted">仅连接可信地址。浏览器跨域受限或需使用长期密钥时，请用本机服务。</p>
        </>
      )}
      {c.mode === 'local' && (
        <div className="hint">
          {names[c.protocol]} · {c.base}
        </div>
      )}
      <label>
        模型{' '}
        {mock ? (
          <div className="select">
            <select
              aria-label={'模型' + letter}
              value={c.model}
              onChange={(e) => set({ ...c, model: e.target.value })}
            >
              <option value="mock-fast">Mock Fast</option>
              <option value="mock-pro">Mock Pro</option>
              <option value="mock-429">模拟限流 · 429</option>
            </select>
            <ChevronDown />
          </div>
        ) : (
          <input
            spellCheck={false}
            value={c.model}
            placeholder="输入模型 ID"
            onChange={(e) => set({ ...c, model: e.target.value })}
          />
        )}
      </label>
    </div>
  )
}

export function Settings({
  profiles,
  change,
  local,
  p,
  patch,
  reset,
  busy,
}: {
  profiles: Connection[]
  change: (c: Connection, index: number) => void
  local?: Connection
  p: Params
  patch: (a: Partial<Params>) => void
  reset: () => void
  busy: boolean
}) {
  const [active, select] = useState(0)
  const idx = profiles.length > 1 ? active : 0
  return (
    <aside className="card settings">
      <div className="sectiontitle">
        <h2>
          <SlidersHorizontal />
          运行配置
        </h2>
        <Icon
          label="重置连接与参数"
          onClick={() => {
            select(0)
            reset()
          }}
        >
          <RotateCcw />
        </Icon>
      </div>
      <fieldset disabled={busy}>
        {profiles.length === 2 && (
          <div className="segments">
            {profiles.map((_, i) => (
              <button key={i} className={i === idx ? 'selected' : ''} onClick={() => select(i)}>
                模型 {i ? 'B' : 'A'}
              </button>
            ))}
          </div>
        )}
        <Connect
          key={idx}
          c={profiles[idx]}
          set={(c) => change(c, idx)}
          local={local}
          letter={profiles.length === 2 ? (idx ? 'B' : 'A') : ''}
        />
        <hr />
        <div className="stack params">
          <div className="param">
            <div className="row">
              <label htmlFor="temperature">
                温度 <span>Temperature</span>
              </label>
              <button
                className="tiny"
                title="切换是否发送温度"
                onClick={() => patch({ temperature: p.temperature == null ? 0.7 : null })}
              >
                {p.temperature == null ? '默认' : p.temperature.toFixed(1)}
              </button>
            </div>
            <input
              id="temperature"
              type="range"
              value={p.temperature ?? 0}
              max={2}
              min={0}
              step={0.1}
              onChange={(e) => patch({ temperature: +e.target.value })}
              style={{ backgroundSize: (p.temperature ?? 0) * 50 + '% 100%' }}
            />
            <div className="scale">
              <span>0</span>
              <button onClick={() => patch({ temperature: null })}>使用服务默认值</button>
              <span>2</span>
            </div>
          </div>
          <label>
            最大输出 <span>Max tokens</span>
            <input
              min={1}
              max={1000000}
              value={p.max || ''}
              type="number"
              onChange={(e) => patch({ max: +e.target.value })}
            />
          </label>
          <label>
            超时时间 <span>秒</span>
            <input
              min={1}
              max={600}
              value={p.timeout || ''}
              type="number"
              onChange={(e) => patch({ timeout: +e.target.value })}
            />
          </label>
          <div className="row">
            <span>
              流式输出 <span className="dim">SSE</span>
            </span>
            <Toggle label="" active={p.stream} onChange={() => patch({ stream: !p.stream })} />
          </div>
          <details>
            <summary>
              输出校验 <span>{p.contract.trim() ? '已开启' : 'JSON'}</span>
              <ChevronDown />
            </summary>
            <textarea
              aria-label="输出校验"
              placeholder='{"city":"","date":"","event":""}'
              value={p.contract}
              onChange={(e) => patch({ contract: e.target.value })}
            />
            <div className="row">
              <button
                className="tiny"
                onClick={() => patch({ contract: '{"city":"","date":"","event":""}' })}
              >
                填入提取示例
              </button>
              <button className="textbutton" onClick={() => patch({ contract: '' })}>
                清空
              </button>
            </div>
            <small>只在本地检查字段和类型，允许额外字段。数组按首项检查，留空关闭。</small>
          </details>
          <details>
            <summary>
              扩展参数 <span>JSON</span>
              <ChevronDown />
            </summary>
            <textarea
              aria-label="扩展参数"
              placeholder='{"top_p": 0.9}'
              value={p.extra}
              onChange={(e) => patch({ extra: e.target.value })}
            />
            <small>按顶层字段合并，两侧共用。请勿填写凭据。</small>
          </details>
        </div>
      </fieldset>
    </aside>
  )
}
function time(n?: number) {
  return n == null ? '—' : n >= 1000 ? (n / 1000).toFixed(2) + ' s' : n + ' ms'
}
export function Chart({ r }: { r: Result }) {
  if (!r.chunks.length) return <span>—</span>
  const count = 36,
    step = Math.max(1, r.duration / count)
  const bins = Array.from({ length: count }, () => 0)
  r.chunks.forEach((t) => bins[Math.min(count - 1, Math.floor(t / step))]++)
  return (
    <div className="spark" title="等时分段，柱高为该时段的文本片段数">
      {bins.map((n, i) => (
        <i
          key={i}
          style={{ height: n ? Math.round((n / Math.max(...bins)) * 22) + 3 : 3, opacity: n ? 1 : 0.23 }}
        />
      ))}
    </div>
  )
}
function renderText(text: string) {
  try {
    const obj = JSON.parse(text)
    if (obj && typeof obj === 'object') return <Code text={JSON.stringify(obj, null, 2)} />
  } catch {
    /* plain text */
  }
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          img: ({ alt }) => <i>[图片 · {alt}]</i>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
function rawPackets(raw: string) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
      .trim()
      .split('\n')
      .map((x) => {
        try {
          return JSON.stringify(JSON.parse(x), null, 2)
        } catch {
          return x
        }
      })
      .join('\n\n')
  }
}
export function Output({
  r,
  c,
  request,
  again,
  exportRun,
  letter,
}: {
  r: Result
  c: Connection
  request: string
  again?: () => void
  exportRun: () => void
  letter: string
}) {
  const [tab, switchTab] = useState(0)
  const raw = tab === 2 ? rawPackets(r.raw) : tab === 1 ? request : r.text
  return (
    <section className="card output">
      <div className="outtop">
        <div className="meta">
          {letter && <strong className="letter">{letter}</strong>}
          <h2>响应</h2>
          <span className={'badge ' + (r.error ? 'fail' : '')}>
            {r.error ? <AlertCircle /> : r.done ? <Check /> : <Activity />}
            {r.status || ''} {r.error ? '异常' : r.done ? 'OK' : '运行中'}
          </span>
          <span className="model">
            {c.model}
            {c.mode === 'mock' ? ' · 模拟' : ''}
          </span>
        </div>
        <div className="actions">
          <CopyButton text={raw} />
          <Icon label="导出诊断报告" onClick={exportRun}>
            <Download />
          </Icon>
        </div>
      </div>
      <div className="tabs">
        {['响应内容', '请求体', '原始响应'].map((t, i) => (
          <button key={i} className={tab === i ? 'current' : ''} onClick={() => switchTab(i)}>
            {t}
          </button>
        ))}
        {!tab && r.text.trim().startsWith('{') && (
          <span className="json">
            <FileJson2 />
            JSON
          </span>
        )}
      </div>
      <div className="view">
        {r.error && (
          <div role="alert" className="warning">
            {r.error}
          </div>
        )}
        {r.checks &&
          (r.checks.length ? (
            <div className="warning">结构不符 · {r.checks.join('，')}</div>
          ) : (
            <p className="badge">
              <Check />
              JSON 结构通过
            </p>
          ))}
        {r.notice && <p className="hint">{r.notice}</p>}
        {tab === 0 ? (
          r.done ? (
            renderText(raw)
          ) : (
            <pre className="live">{raw || '等待第一个文本片段…'}</pre>
          )
        ) : (
          <Code text={raw} />
        )}
        {tab === 2 && r.raw.length >= 200000 && <small>原始记录仅保留前 20 万字符。</small>}
        {r.requestId && <small>Request ID · {r.requestId}</small>}
      </div>
      <div className="metrics">
        <div>
          <span>
            <Timer />
            首字延迟
          </span>
          <strong>{time(r.first)}</strong>
        </div>
        <div>
          <span>
            <Clock3 />
            总耗时
          </span>
          <strong>{time(r.duration)}</strong>
        </div>
        <div
          title={
            '输入 ' +
            (r.input ?? '—') +
            ' · 输出 ' +
            (r.output ?? '—') +
            (r.uncachedInput !== undefined ? ' · 未缓存输入 ' + r.uncachedInput : '')
          }
        >
          <span>
            <Coins />
            Tokens{c.mode === 'mock' ? ' *' : ''}
          </span>
          <strong>{r.total ?? '—'}</strong>{' '}
          <small>
            {r.input ?? '—'} ↑ {r.output ?? '—'} ↓
          </small>
          {(!!r.cacheRead || !!r.cacheWrite) && (
            <span>
              缓存读 {r.cacheRead ?? 0} · 写 {r.cacheWrite ?? 0}
            </span>
          )}
        </div>
        <div>
          <span>
            <Activity />
            响应节奏
          </span>
          <Chart r={r} />
        </div>
      </div>
      {again && (
        <button className="follow" onClick={again}>
          <CornerDownLeft />
          带入上下文继续提问
        </button>
      )}
    </section>
  )
}
