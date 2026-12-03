// Local stand-in for the hosting platform. Serves dist/ and the worker API on a local SQLite
// database and a local folder for uploaded files. Sign-in is replaced by a cookie.
//
//   npm run dev            http://localhost:8787
//   /signin-with-chatgpt   pick an account name (any text, e.g. "customer" or "master")
//
// Data lives in .local/ and is not committed. Delete it to start over.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { openBucket, openDatabase } from './local/bindings.mjs'

const root = process.cwd()
const dist = join(root, 'dist')
const port = Number(process.env.PORT ?? 8787)
const DB = openDatabase(join(root, '.local', 'dev.sqlite'))
const BUCKET = openBucket(join(root, '.local', 'bucket'))

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
}

const text = (status, body, type = 'text/html; charset=utf-8', headers = {}) => [
  status,
  { 'Content-Type': type, ...headers },
  body,
]
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
// Only same-site paths are accepted as a return target.
const safeReturn = (url) => (url.searchParams.get('return_to') ?? '/').replace(/^(?!\/(?!\/)).*$/, '/')

async function serve(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`)
  if (url.pathname === '/signin-with-chatgpt') return signin(url)
  if (url.pathname === '/__signin') return signInAs(url)
  if (url.pathname.startsWith('/api/')) return api(req, res, url)
  return statik(url)
}

function signin(url) {
  return text(
    200,
    `<!doctype html><meta charset="utf-8"><title>Локальный вход</title>
<body style="font:18px/1.5 system-ui;max-width:28rem;margin:3rem auto">
<p>Это локальная замена входа площадки. Имя аккаунта — любой текст: другое имя даёт второго пользователя.</p>
<form action="/__signin" method="get">
<input type="hidden" name="return_to" value="${escape(safeReturn(url))}">
<input name="as" placeholder="Имя аккаунта" required style="font:inherit;padding:8px;width:60%">
<button style="font:inherit;padding:8px">Войти</button>
</form>
</body>`,
  )
}

function signInAs(url) {
  const as = (url.searchParams.get('as') ?? '').slice(0, 80)
  return text(302, '', 'text/plain', {
    Location: safeReturn(url),
    'Set-Cookie': `dev_account=${encodeURIComponent(as)}; Path=/; HttpOnly; SameSite=Lax`,
  })
}

async function statik(url) {
  let path =
    url.pathname === '/'
      ? 'index.html'
      : /^\/workspace\/?$/.test(url.pathname)
        ? 'workspace.html'
        : url.pathname.slice(1)
  try {
    path = decodeURIComponent(path)
  } catch {
    path = ''
  }
  if (!path || path.split('/').some((part) => part === '..' || part.startsWith('.')))
    return text(404, 'Not found', 'text/plain')
  try {
    const body = await readFile(join(dist, path))
    return text(200, body, types[extname(path)] ?? 'application/octet-stream')
  } catch {
    return text(404, 'Not found', 'text/plain')
  }
}

// The worker is re-imported on every request so that edits to it apply without a restart.
async function api(req, res, url) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const headers = new Headers()
  // The platform owns the identity header: whatever the client sends is dropped and only the
  // signed-in cookie is allowed to set it, so the local stand matches the hosted behaviour.
  for (const [name, value] of Object.entries(req.headers)) {
    if (!['host', 'connection', 'content-length', 'cookie', 'oai-authenticated-user-id'].includes(name))
      headers.set(name, value)
  }
  const account = /(?:^|;\s*)dev_account=([^;]*)/.exec(req.headers.cookie ?? '')
  if (account) headers.set('oai-authenticated-user-id', decodeURIComponent(account[1]))
  console.log('api', req.method, url.pathname + url.search, account ? 'as ' + decodeURIComponent(account[1]) : 'anonymous')
  const { default: worker } = await import(new URL('../worker/board.mjs', import.meta.url).href + '?t=' + Date.now())
  const init = { method: req.method, headers }
  if (chunks.length) init.body = Buffer.concat(chunks)
  else if (req.method !== 'GET' && req.method !== 'HEAD') init.body = ''
  const response = await worker.fetch(new Request(url, init), { DB, BUCKET })
  console.log('api ->', response.status)
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
}

createServer((req, res) => {
  const send = ([status, headers, body]) => {
    res.writeHead(status, headers)
    res.end(body)
  }
  serve(req, res).then(
    (result) => result && send(result),
    (error) => {
      console.error(error)
      send(text(500, 'Internal error', 'text/plain'))
    },
  )
}).listen(port, () => {
  console.log(`Локальная площадка: http://localhost:${port}/`)
  console.log(`Кабинет:            http://localhost:${port}/workspace.html`)
  console.log(`Вход:               http://localhost:${port}/signin-with-chatgpt`)
})
