// Saves the rendered DOM of the key pages, for before/after comparisons (e.g. around refactoring):
//
//   npm run snapshot -- .local/before    (needs `npm run dev` running)
//
// The pages render deterministically, so an unchanged DOM means an unchanged first render.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const out = resolve(process.argv[2] ?? '.local/snapshot')
const base = process.env.BASE ?? 'http://localhost:8787'
const pages = {
  landing: '/',
  cabinet: '/workspace.html',
  project: '/workspace.html?open=project',
  profile: '/workspace.html?open=profile',
}
const candidates = [
  process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)
const browser = candidates.find((path) => existsSync(path))
if (!browser) {
  console.error('Браузер не найден. Задайте путь в переменной BROWSER.')
  process.exit(2)
}

const run = (args) =>
  execFileSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--user-data-dir=${resolve('.local', 'chrome-profile')}`,
      ...args,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
  )

mkdirSync(out, { recursive: true })
for (const [name, url] of Object.entries(pages)) {
  const dom = run(['--window-size=1440,1200', '--virtual-time-budget=4000', '--dump-dom', base + url])
  writeFileSync(join(out, `${name}.html`), dom)
  console.log(`${name}: ${dom.length} символов`)
}
const shots = {
  'cabinet.png': ['--window-size=1440,1500', `${base}/workspace.html`],
  'cabinet-mobile.png': ['--window-size=390,1400', `${base}/workspace.html`],
  'landing.png': ['--window-size=1440,1400', `${base}/`],
  'profile-mobile.png': ['--window-size=390,1400', `${base}/workspace.html?open=profile`],
}
for (const [name, args] of Object.entries(shots)) {
  run(['--virtual-time-budget=4000', `--screenshot=${join(out, name)}`, ...args])
  console.log(`${name}: ${join(out, name)}`)
}
