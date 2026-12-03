// Checks that no page overflows a narrow viewport, the way a phone would show it.
//
//   npm run dev          (in another terminal)
//   npm run layout       (needs Chrome or Edge, like `npm run snapshot`)
//
// Chrome refuses to open a window narrower than 500 px, so each page is measured inside an iframe
// of the requested width. A tiny proxy keeps the iframe on the same origin, which is what lets the
// harness read the page's sizes, and receives the results when the run is over.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const base = new URL(process.env.BASE ?? 'http://localhost:8787')
const widths = (process.env.WIDTHS ?? '320,360,390,414').split(',').map(Number)
const pages = [
  ['/landing', '/'],
  ['/cabinet', '/workspace.html'],
  ['/project', '/workspace.html?open=project'],
  ['/profile', '/workspace.html?open=profile'],
  ['/board', '/workspace.html?open=board'],
]

const candidates = [
  process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)
const browser = candidates.find((path) => existsSync(path))
if (!browser) {
  console.error('Браузер не найден. Задайте путь в переменной BROWSER.')
  process.exit(2)
}

const harness = `<!doctype html><meta charset="utf-8"><title>layout</title>
<iframe id="f" style="border:0;height:1100px"></iframe>
<script>
const pages = ${JSON.stringify(pages.map(([name, url]) => ({ name, url })))}
const widths = ${JSON.stringify(widths)}
const frame = document.getElementById('f')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const measure = (width) => {
  const doc = frame.contentDocument
  const client = doc.documentElement.clientWidth
  const bad = [...doc.querySelectorAll('*')]
    .filter((el) => !el.closest('.tl-scroll, #nav'))
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.right > client + 1 || rect.left < -1)
    .slice(0, 5)
    .map(({ el, rect }) => el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 30) + ' → ' + Math.round(rect.right))
  return { width, client, scroll: doc.documentElement.scrollWidth, bad }
}
;(async () => {
  const results = []
  let visit = 0
  for (const page of pages) {
    for (const width of widths) {
      frame.style.width = width + 'px'
      // A repeated identical src does not reload, so onload would never fire twice.
      const url = new URL(page.url, location.href)
      url.searchParams.set('_', String(visit++))
      const loaded = new Promise((done) => {
        frame.onload = done
        setTimeout(done, 4000)
      })
      frame.src = url.pathname + url.search
      await loaded
      await wait(300)
      results.push({ page: page.name, ...measure(width) })
    }
  }
  await fetch('/__result', { method: 'POST', body: JSON.stringify(results) })
})()
</script>`

let finish
const done = new Promise((resolve) => (finish = resolve))
const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(harness)
    return
  }
  if (req.url === '/__result' && req.method === 'POST') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    res.writeHead(204)
    res.end()
    finish(Buffer.concat(chunks).toString('utf8'))
    return
  }
  try {
    const upstream = await fetch(new URL(req.url, base), {
      method: req.method,
      headers: { cookie: req.headers.cookie ?? '' },
    })
    res.writeHead(upstream.status, Object.fromEntries(upstream.headers))
    res.end(Buffer.from(await upstream.arrayBuffer()))
  } catch {
    res.writeHead(502)
    res.end('Нет соединения с локальной площадкой. Запустите npm run dev.')
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}/`

const chrome = spawn(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--user-data-dir=${resolve('.local', 'layout-profile')}`,
    '--window-size=1000,1200',
    origin,
  ],
  { stdio: 'ignore' },
)
const timeout = new Promise((resolve) => setTimeout(() => resolve(''), 120000))
const body = await Promise.race([done, timeout])
chrome.kill()
server.closeAllConnections?.()
server.close()
if (!body) {
  console.error('Страницы не загрузились. Проверьте, что npm run dev отвечает на ' + base.origin)
  process.exit(2)
}

let broken = 0
const results = JSON.parse(body)
for (const row of results) {
  const ok = row.scroll <= row.client && !row.bad.length
  if (!ok) broken++
  console.log(
    `${ok ? 'ok  ' : 'OVER'} ${row.page.padEnd(10)} ${String(row.width).padStart(4)} px  ` +
      `страница ${row.scroll}/${row.client}` +
      (row.bad.length ? '  ' + row.bad.join(', ') : ''),
  )
}
console.log(broken ? `${broken} из ${results.length} шире экрана` : `${results.length} проверок, всё помещается`)
process.exit(broken ? 1 : 0)
