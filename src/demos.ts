// Links only choose built-in mocks. Never hydrate connection details or messages from a URL.
export const exampleContract = '{"city":"","date":"","event":""}'

export const demos = [
  {
    hash: '#compare',
    title: '对比 JSON 结构',
    detail: '两个请求都返回 200。A 的日期是字符串，B 的日期是对象，因此只有 A 通过校验。',
    modelB: 'mock-pro',
    contract: exampleContract,
  },
  {
    hash: '#rate-limit',
    title: '查看 429 限流',
    detail: 'B 模拟配额耗尽，A 仍可完成。打开 B 的「原始响应」可查看错误信息。',
    modelB: 'mock-429',
    contract: '',
  },
] as const

export function demoFor(hash: string) {
  return demos.find((d) => d.hash === hash)
}
