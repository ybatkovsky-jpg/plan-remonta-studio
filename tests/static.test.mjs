import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const dist = join(root, 'dist')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
}
const get = (path, init) => worker.fetch(new Request('https://remont.example' + path, init))
const bytes = async (response) => Buffer.from(await response.arrayBuffer())

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

// Everything under dist/ except build output and platform folders goes into the worker.
const source = () =>
  walk(dist).filter(
    (file) =>
      !relative(dist, file)
        .split(sep)
        .some((part) => part.startsWith('.') || part === 'server'),
  )

let worker
let copy

test.before(async () => {
  const built = spawnSync(process.execPath, ['worker/build.mjs'], { cwd: root, encoding: 'utf8' })
  assert.equal(built.status, 0, built.stderr)
  // The bundle is an ES module stored as .js; Node needs .mjs to import it without a package type.
  copy = join(mkdtempSync(join(tmpdir(), 'plan-remonta-')), 'index.mjs')
  copyFileSync(join(dist, 'server', 'index.js'), copy)
  worker = (await import(pathToFileURL(copy).href)).default
})

test.after(() => {
  try {
    rmSync(join(copy, '..'), { recursive: true, force: true })
  } catch {
    // A loaded module can stay locked on Windows; the OS temp folder is cleaned anyway.
  }
})

test('каждый файл из dist вшит в воркер и отдаётся со своим типом', async () => {
  for (const file of source()) {
    const path = '/' + relative(dist, file).split(sep).join('/')
    const response = await get(path)
    assert.equal(response.status, 200, path)
    const type = response.headers.get('Content-Type')
    assert.ok(type && type !== 'undefined', `${path}: в worker/build.mjs нет типа для ${extname(file)}`)
    if (types[extname(file)]) assert.equal(type, types[extname(file)], path)
    assert.deepEqual(await bytes(response), readFileSync(file), path)
  }
})

test('маршруты страниц, 404 и HEAD', async () => {
  const page = (name) => readFileSync(join(dist, name))
  assert.deepEqual(await bytes(await get('/')), page('index.html'))
  for (const path of ['/workspace', '/workspace/'])
    assert.deepEqual(await bytes(await get(path)), page('workspace.html'), path)
  assert.equal((await get('/nope.js')).status, 404)
  const head = await get('/', { method: 'HEAD' })
  assert.deepEqual([head.status, await head.text()], [200, ''])
})

test('статика отдаётся с nosniff и без кэширования', async () => {
  const headers = (await get('/')).headers
  assert.deepEqual([headers.get('X-Content-Type-Options'), headers.get('Cache-Control')], ['nosniff', 'no-cache'])
})

test('страницы под политикой безопасности, картинки и библиотека кэшируются надолго', async () => {
  const page = (await get('/')).headers
  assert.match(page.get('Content-Security-Policy') ?? '', /script-src 'self'/)
  assert.match(page.get('Content-Security-Policy') ?? '', /object-src 'none'/)
  assert.equal(page.get('Referrer-Policy'), 'same-origin')
  for (const path of ['/media/m1.jpg', '/vendor/word.js'])
    assert.equal((await get(path)).headers.get('Cache-Control'), 'public, max-age=31536000, immutable', path)
  // Pages and scripts must revalidate, otherwise a deploy keeps serving the previous cabinet.
  for (const path of ['/workspace.html', '/app.js', '/cabinet.css'])
    assert.equal((await get(path)).headers.get('Cache-Control'), 'no-cache', path)
})
