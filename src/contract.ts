// A shape example checks required keys and types. It is not JSON Schema.
function kind(v: unknown) {
  return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
}
export function parseContract(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    throw Error('请在输出校验中填写合法的 JSON 样例，留空即可关闭校验。')
  }
}
export function validate(text: string, example: string): string[] {
  const expected = parseContract(example)
  let actual: unknown
  try {
    actual = JSON.parse(text)
  } catch {
    return ['输出不是纯 JSON，检查是否包含 Markdown 围栏或多余说明。']
  }
  const problems: string[] = []
  function visit(a: unknown, b: unknown, path: string, depth: number) {
    if (problems.length >= 8) return
    if (depth > 64) {
      problems.push('嵌套超过 64 层')
      return
    }
    if (kind(a) !== kind(b)) {
      problems.push(path + ' 需要 ' + kind(a) + '，实际为 ' + kind(b))
      return
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length) b.forEach((v, i) => visit(a[0], v, path + '[' + i + ']', depth + 1))
    } else if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const [k, v] of Object.entries(a)) {
        if (problems.length >= 8) return
        if (!Object.hasOwn(b, k)) problems.push(path + '.' + k + ' 缺失')
        else visit(v, (b as Record<string, unknown>)[k], path + '.' + k, depth + 1)
      }
    }
  }
  visit(expected, actual, '$', 0)
  return problems
}
