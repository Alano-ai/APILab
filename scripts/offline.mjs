import { readFile, writeFile } from 'node:fs/promises'
const html = await readFile('dist/index.html', 'utf8')
const js = html.match(/<script[^>]+src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/)
const css = html.match(/<link[^>]+href="\.\/(assets\/[^"]+\.css)"[^>]*>/)
if (!js || !css) throw Error('Missing JS or CSS asset')
const code = await readFile('dist/' + js[1], 'utf8')
const styles = await readFile('dist/' + css[1], 'utf8')
await writeFile(
  'dist/APILab.html',
  html
    .replace(
      js[0],
      () => '<script type="module">' + code.replace(/<\/script/gi, '<\\/script') + '</script>',
    )
    .replace(css[0], () => '<style>' + styles + '</style>'),
)
