import fs from 'node:fs'
import path from 'node:path'
const files = {}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
}
function pack(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'server') continue
    const name = path.join(dir, e.name)
    if (e.isDirectory()) {
      pack(name)
      continue
    }
    files['/' + path.relative('dist', name).replaceAll('\\', '/')] = [
      types[path.extname(name)],
      fs.readFileSync(name).toString('base64'),
    ]
  }
}
pack('dist')
fs.mkdirSync('dist/server', { recursive: true })
fs.mkdirSync('dist/.openai', { recursive: true })
fs.copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json')
fs.writeFileSync(
  'dist/server/index.js',
  'const FILES=' + JSON.stringify(files) + ';\n' + fs.readFileSync('worker/board.mjs', 'utf8'),
)
