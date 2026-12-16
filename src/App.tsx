import { useState, useRef, useEffect, type ReactNode } from 'react'
import {
  Activity,
  BookOpen,
  ChevronDown,
  Code2,
  FlaskConical,
  History,
  Play,
  Square,
  Terminal,
  Sun,
  Moon,
  X,
  Trash2,
  Github,
  Layers,
  ArrowRight,
  PanelTop,
  CheckCircle2,
} from 'lucide-react'
import { build, curl, names, scrub, type Params, type Connection } from './protocol.ts'
import { empty, examples, run, type Result } from './runner.ts'
import { Settings, Output, Code, CopyButton, Icon, Toggle } from './Panels.tsx'
import { demoFor, demos } from './demos.ts'

const defaults: Params = {
  prompt: examples[0].prompt,
  system: examples[0].system,
  history: [],
  temperature: 0.7,
  max: 1024,
  stream: true,
  timeout: 60,
  extra: '',
  contract: '',
}
const initial: Connection = { mode: 'mock', protocol: 'chat', model: 'mock-fast', base: '', key: '' }
const second = { ...initial, model: 'mock-pro' }
type Snapshot = {
  profiles: Connection[]
  params: Params
  requests: string[]
  results: Result[]
  at: number
}
function keyless(c: Connection): Connection {
  return { ...c, key: '' }
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="sectiontitle">
          <h2>{title}</h2>
          <Icon label="关闭" onClick={close}>
            <X />
          </Icon>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function App() {
  // Read the hash once on entry. Navigation should never run a user's edited request.
  const [demo, setDemo] = useState(() => demoFor(location.hash))
  const [p, setP] = useState<Params>(() => (demo ? { ...defaults, contract: demo.contract } : defaults)),
    [a, setA] = useState(initial),
    [b, setB] = useState(() => (demo ? { ...second, model: demo.modelB } : second))
  const [dual, compare] = useState(!!demo),
    [dark, toggle] = useState(false),
    [busy, setBusy] = useState(false)
  const [saved, save] = useState<Snapshot[]>([]),
    [active, display] = useState<Snapshot>()
  const [modal, show] = useState(''),
    [error, err] = useState(''),
    [local, localSet] = useState<Connection>()
  const [stale, edited] = useState(false)
  const [diagnostic, setDiagnostic] = useState({ name: '', body: '' })
  const control = useRef<AbortController | null>(null),
    outputs = useRef<HTMLDivElement>(null),
    prompt = useRef<HTMLTextAreaElement>(null)
  const profiles = dual ? [a, b] : [a],
    mock = profiles.every((x) => x.mode === 'mock')
  function patch(x: Partial<Params>) {
    edited(true)
    setP((old) => ({ ...old, ...x }))
    err('')
  }
  function reset() {
    if (!busy) {
      setA(initial)
      setB(second)
      compare(false)
      patch({ ...defaults, prompt: p.prompt, system: p.system })
    }
  }
  function setProfile(next: Connection, index: number) {
    edited(true)
    err('')
    if (index) setB(next)
    else setA(next)
  }
  async function execute(auto = false) {
    if (control.current || (!auto && busy)) return
    if (!auto) setDemo(undefined)
    let requests: string[]
    try {
      requests = profiles.map((c) => scrub(JSON.stringify(build(c, p).body, null, 2), c.key))
    } catch (e) {
      err((e as Error).message)
      return
    }
    const controller = new AbortController()
    control.current = controller
    const results = profiles.map(empty)
    const snap = {
      profiles: profiles.map((c) => ({ ...keyless(c), model: scrub(c.model, c.key) })),
      params: p,
      requests,
      results,
      at: Date.now(),
    }
    setBusy(true)
    edited(false)
    err('')
    display(snap)
    try {
      await Promise.all(
        profiles.map((c, i) =>
          run(c, p, controller.signal, (r) => {
            results[i] = r
            if (control.current === controller) display({ ...snap, results: [...results] })
          }),
        ),
      )
      if (!auto && control.current === controller) save((old) => [snap, ...old].slice(0, 20))
    } finally {
      if (control.current === controller) {
        control.current = null
        setBusy(false)
      }
    }
  }
  useEffect(() => {
    if (location.hostname === '127.0.0.1')
      fetch('/__lab', { redirect: 'error' })
        .then((r) => r.json())
        .then((d) => {
          if (d?.base && Object.hasOwn(names, d.protocol))
            localSet({
              base: d.base,
              protocol: d.protocol,
              model: d.model || '',
              mode: 'local',
              relayAuth: d.relayAuth === true,
              key: '',
            })
        })
        .catch(() => {})
    void execute(true)
    return () => {
      control.current?.abort()
      control.current = null
    }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !busy && !modal) {
        e.preventDefault()
        void execute()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function restore(s: Snapshot) {
    setDemo(undefined)
    const same = (x: Connection, y: Connection) =>
      x.mode === y.mode && x.base === y.base && x.protocol === y.protocol
    setA({ ...s.profiles[0], key: same(a, s.profiles[0]) ? a.key : '' })
    const alt = s.profiles[1] ?? second
    setB({ ...alt, key: same(b, alt) ? b.key : '' })
    compare(s.profiles.length === 2)
    setP(s.params)
    display(s)
    edited(false)
    show('')
    err('')
  }
  function carry(s: Snapshot, index: number) {
    const c = s.profiles[index],
      r = s.results[index]
    const next = {
      ...s.params,
      history: [
        ...s.params.history,
        { role: 'user' as const, content: s.params.prompt },
        { role: 'assistant' as const, content: r.text },
      ],
      prompt: '',
    }
    restore({ ...s, profiles: [c], params: next, results: [r], requests: [s.requests[index]] })
    if (index === 1 && b.base === c.base && b.protocol === c.protocol && b.mode === c.mode)
      setA({ ...c, key: b.key })
    edited(true)
    prompt.current?.focus()
  }
  function report(s: Snapshot) {
    const data = {
      time: new Date(s.at).toISOString(),
      stream: s.params.stream,
      runs: s.results.map((r, i) => {
        const c = s.profiles[i]
        return {
          mode: c.mode,
          protocol: c.protocol,
          model: scrub(c.model),
          checksPassed: r.checks ? r.checks.length === 0 : undefined,
          status: r.status,
          firstTextMs: r.first,
          totalMs: r.duration,
          inputTokens: r.input,
          uncachedInputTokens: r.uncachedInput,
          cacheReadTokens: r.cacheRead,
          cacheWriteTokens: r.cacheWrite,
          outputTokens: r.output,
          totalTokens: r.total,
          simulated: c.mode === 'mock',
          interrupted: !!r.error,
          warning: !!r.notice,
          chunkTimesMs: r.chunks,
        }
      }),
    }
    setDiagnostic({ name: 'apilab-' + s.at + '.json', body: JSON.stringify(data, null, 2) })
    show('诊断报告')
  }
  function download() {
    const url = URL.createObjectURL(new Blob([diagnostic.body], { type: 'application/json' }))
    const el = document.createElement('a')
    el.href = url
    el.download = diagnostic.name
    document.body.appendChild(el)
    el.click()
    el.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
  function snippet(c: Connection, index: number) {
    try {
      return curl(c, p, !dual ? 'API_KEY' : index === 0 ? 'API_KEY_A' : 'API_KEY_B')
    } catch (e) {
      return (e as Error).message
    }
  }
  return (
    <div className={'app' + (dark ? ' dark' : '')}>
      <header>
        <div className="wrap nav">
          <div className="brand">
            <svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <rect width="36" height="36" rx="10" fill="#6847f5" />
              <path d="M5 26 15.7 8H21L10.3 26Z" fill="white" />
              <path d="m19 17 3.1-5.3L30.5 26h-6z" fill="#d4caff" />
              <path d="M14 26h7.2L17.6 20z" fill="white" />
            </svg>
            APILab
          </div>
          <nav>
            <button className="current" onClick={() => show('')}>
              <PanelTop />
              调试台
            </button>
            <button onClick={() => show('运行记录')}>
              <History />
              运行记录{saved.length > 0 && <sup>{saved.length}</sup>}
            </button>
          </nav>
          <div className="navtools">
            <button onClick={() => show('快速上手')}>
              <BookOpen />
              <span>快速上手</span>
            </button>
            <a
              aria-label="GitHub"
              href="https://github.com/Alano-ai/APILab"
              target="_blank"
              rel="noreferrer"
            >
              <Github />
            </a>
            <Icon label="切换主题" onClick={() => toggle(!dark)}>
              {dark ? <Sun /> : <Moon />}
            </Icon>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <h1>模型调试台</h1>
          <div className="actions">
            <Toggle
              label="双模型对比"
              active={dual}
              onChange={() => {
                if (!busy) {
                  compare(!dual)
                  edited(true)
                }
              }}
            />
            <button className="outline" onClick={() => show('请求代码')}>
              <Code2 />
              查看代码
            </button>
          </div>
        </div>
        {demo && !stale && (
          <div className="demo-note">
            <FlaskConical />
            <strong>本地示例 · {demo.title}</strong>
            <span>{demo.detail}</span>
            <button
              className="demo-jump"
              onClick={() => {
                outputs.current?.focus({ preventScroll: true })
                outputs.current?.scrollIntoView({ block: 'start' })
              }}
            >
              查看对比结果
              <ChevronDown />
            </button>
            <button onClick={() => setDemo(undefined)} aria-label="收起示例说明">
              <X />
            </button>
          </div>
        )}
        <div className="workspace">
          <Settings {...{ profiles, local, p, patch, reset, busy }} change={setProfile} />
          <div className="center">
            <section className="card request">
              <div className="sectiontitle">
                <h2>
                  <Terminal />
                  请求编辑器
                </h2>
                <div className="actions">
                  <button className="textbutton" disabled={busy} onClick={() => show('加载示例')}>
                    <Layers />
                    加载示例
                    <ChevronDown />
                  </button>
                  <Icon
                    label="清空输入及上下文"
                    onClick={() => {
                      if (!busy) patch({ prompt: '', system: '', history: [] })
                    }}
                  >
                    <Trash2 />
                  </Icon>
                </div>
              </div>
              <div className="editor">
                <div className="message">
                  <label htmlFor="sys" className="role">
                    System
                  </label>
                  <textarea
                    rows={1}
                    disabled={busy}
                    id="sys"
                    placeholder="可选 · 设定系统指令"
                    value={p.system}
                    onChange={(e) => patch({ system: e.target.value })}
                  />
                </div>
                {!!p.history.length && (
                  <button className="context" onClick={() => show('对话上下文')}>
                    已带入 {p.history.length / 2} 轮对话 · 查看
                  </button>
                )}
                <div className="message user">
                  <label htmlFor="prompt" className="role">
                    User
                  </label>
                  <textarea
                    disabled={busy}
                    id="prompt"
                    ref={prompt}
                    rows={3}
                    value={p.prompt}
                    placeholder="输入问题，Ctrl + Enter 运行"
                    onChange={(e) => patch({ prompt: e.target.value })}
                  />
                </div>
              </div>
              {error && (
                <div className="warning" role="alert">
                  {error}
                </div>
              )}
              <div className="row runbar">
                <span className="muted">
                  {mock ? (
                    <>
                      <FlaskConical />
                      本地模拟 · 不发送网络请求
                    </>
                  ) : (
                    <>
                      <Activity />
                      将发送 {profiles.filter((c) => c.mode !== 'mock').length} 个真实请求，可能计费
                    </>
                  )}
                </span>
                {busy ? (
                  <button className="primary stop" onClick={() => control.current?.abort()}>
                    <Square />
                    停止
                  </button>
                ) : (
                  <button className="primary" onClick={() => void execute()}>
                    <Play fill="currentColor" />
                    {dual ? '运行对比' : '运行请求'}
                    <kbd aria-hidden="true">Ctrl ↵</kbd>
                  </button>
                )}
              </div>
            </section>
            {active && (
              <>
                {stale && <div className="changed">下方为上次结果，当前输入尚未运行。</div>}
                <div
                  ref={outputs}
                  tabIndex={-1}
                  className={active.results.length > 1 ? 'pair' : 'single'}
                >
                  {active.results.map((r, i) => (
                    <Output
                      key={active.at + '-' + i}
                      r={r}
                      c={active.profiles[i]}
                      request={active.requests[i]}
                      letter={active.results.length > 1 ? (i ? 'B' : 'A') : ''}
                      exportRun={() => report(active)}
                      again={!busy && !r.error && r.text ? () => carry(active, i) : undefined}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        <footer>
          <span>
            <CheckCircle2 />
            密钥仅保留在本页内存
          </span>
          <span>模拟用量为估算值 · 运行记录仅保留至刷新</span>
          <span>APILab 3.0</span>
        </footer>
      </main>
      {modal && (
        <Modal title={modal} close={() => show('')}>
          {(modal === '加载示例' || modal === '快速上手') && (
            <div className="demo-links">
              <p>在新标签页运行本地示例，当前输入保持不变。</p>
              {demos.map((d) => (
                <a key={d.hash} href={location.pathname + d.hash} target="_blank" rel="noreferrer">
                  {d.title}
                  <ArrowRight />
                </a>
              ))}
            </div>
          )}
          {modal === '加载示例' &&
            examples.map((ex, i) => (
              <button
                key={i}
                className="listitem"
                onClick={() => {
                  patch({ prompt: ex.prompt, system: ex.system, history: [] })
                  show('')
                }}
              >
                <div>
                  <strong>{ex.name}</strong>
                  <p>{ex.prompt}</p>
                </div>
                <ArrowRight />
              </button>
            ))}
          {modal === '运行记录' && (
            <>
              <div className="row">
                <p>最近 20 次，仅此页面。选择记录恢复参数和结果。</p>
                <button className="textbutton" onClick={() => save([])}>
                  清空记录
                </button>
              </div>
              {!saved.length && (
                <div className="blank">
                  <History />
                  暂无手动运行记录
                </div>
              )}
              {saved.map((s) => (
                <button key={s.at} disabled={busy} className="listitem" onClick={() => restore(s)}>
                  <div>
                    <strong>{s.params.prompt.slice(0, 60)}</strong>
                    <p>
                      {new Date(s.at).toLocaleTimeString()} ·{' '}
                      {s.profiles
                        .map(
                          (c, i) =>
                            c.model +
                            ' ' +
                            (s.results[i].error ? '异常' : s.results[i].duration + ' ms'),
                        )
                        .join(' / ')}
                    </p>
                  </div>
                  <ArrowRight />
                </button>
              ))}
            </>
          )}
          {modal === '对话上下文' && (
            <>
              {p.history.map((m, i) => (
                <div key={i}>
                  <strong>{m.role}</strong>
                  <pre className="live">{m.content}</pre>
                </div>
              ))}
              <button
                disabled={busy}
                className="outline"
                onClick={() => {
                  patch({ history: [] })
                  show('')
                }}
              >
                移除上下文
              </button>
            </>
          )}
          {modal === '诊断报告' && (
            <>
              <div className="row">
                <p>不包括地址、密钥、提问和回答。分享前请核对模型名。</p>
                <CopyButton text={diagnostic.body} />
              </div>
              <button className="primary" onClick={download}>
                保存 JSON
              </button>
              <Code text={diagnostic.body} />
            </>
          )}
          {modal === '请求代码' && (
            <>
              <p>
                Bash 命令直接请求上游，按需引用环境变量 {dual ? 'API_KEY_A 和 API_KEY_B' : 'API_KEY'}。
                模拟地址仅作示例。复制前请检查消息、地址与扩展参数是否含敏感信息。
              </p>
              {profiles.map((c, i) => (
                <div key={i}>
                  <div className="row">
                    <strong>
                      {names[c.protocol]} · {c.model}
                    </strong>
                    <CopyButton text={snippet(c, i)} />
                  </div>
                  <Code text={snippet(c, i)} />
                </div>
              ))}
            </>
          )}
          {modal === '快速上手' && (
            <div className="help">
              <h3>01　先试一次本地模拟</h3>
              <p>
                首屏展示真实运行的本地样例。Mock Fast 和 Mock Pro
                根据预设返回固定文本，其他输入会回显。模拟不推理，不应用采样参数，可选择模拟限流测试错误提示。
              </p>
              <h3>02　连接自己的模型</h3>
              <p>
                选「浏览器直连」，填写服务基础地址、模型 ID
                和短期密钥。请求直接发往填写的服务，切换地址会清空密钥。部分模型不接受温度，点击「使用服务默认值」可省略它。
              </p>
              <p>
                长期密钥建议留在本机。按{' '}
                <a href="https://github.com/Alano-ai/APILab#readme" target="_blank" rel="noreferrer">
                  README
                </a>{' '}
                配置 .env.local 后启动 npm start，在本机页面选择「本机服务」，无需在浏览器输入密钥。
              </p>
              <h3>03　同题对比与复现</h3>
              <p>
                开启双模型对比并分别选择
                A、B。两侧共用消息和参数，运行后分别计时。首字延迟从发送到收到首段可见文本，非流式时接近总耗时。未返回的用量显示为
                —。
              </p>
              <p>
                展开「输出校验」填入 JSON 样例，运行后可检查字段与类型。下载图标导出本轮两侧的诊断
                JSON，含模型名、状态码、用量和时间，省略地址、请求、回答和凭据。复制原始数据前请自行检查敏感信息。
              </p>
              <p>本版不会读写旧版的浏览器历史与密钥。若以前保存过密钥，请在旧站点的存储设置中核对。</p>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
export default App
