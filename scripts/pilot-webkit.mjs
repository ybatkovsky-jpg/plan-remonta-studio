import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [pilotUrl, referenceAlbum, playwrightModule] = process.argv.slice(2)
assert.ok(pilotUrl && referenceAlbum && playwrightModule,
  'Pass the local pilot origin, reference PDF path and Playwright module path.')
const url = new URL(pilotUrl)
const local = Object.values(networkInterfaces()).flat().some(info => info?.family==='IPv4' && info.address===url.hostname)
assert.ok(local && url.protocol==='http:' && url.origin===pilotUrl && url.port, 'Use a local pilot origin.')
const origin = url.origin
const { webkit, devices } = await import(pathToFileURL(resolve(playwrightModule)).href)
const digest = data => createHash('sha256').update(data).digest('hex')
const expected = digest(await readFile(referenceAlbum))
const start = origin + '/__signin?as=master&return_to=%2Fpilot-start.html%3Frole%3Dmaster'
const browser = await webkit.launch()
const errors = []

async function enter() {
  const context = await browser.newContext({ ...devices['iPhone 15'], acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(12000)
  await page.goto(start)
  await page.getByRole('heading', { name: 'Ламинат в спальне' }).waitFor()
  await page.getByRole('button', { name: 'Фото и замечания', exact: true }).tap()
  await page.getByRole('combobox', { name: 'Версия плана' }).waitFor()
  return { context, page }
}

try {
  const mark = 'Проверка WebKit ' + new Date().toISOString()
  const { context, page } = await enter()
  const viewer = page.locator('[data-album-preview]')
  await viewer.getByText('Посмотреть PDF', { exact: true }).tap()
  await viewer.locator('canvas[aria-label^="Страница 1 из"]').waitFor()
  const image = viewer.locator('canvas')
  const pixels = await image.evaluate(c => ({ width: c.width, height: c.height, cssWidth: c.getBoundingClientRect().width }))
  assert.ok(pixels.width >= 1700 && pixels.height > 1000 && pixels.cssWidth < 390, JSON.stringify(pixels))
  await viewer.getByRole('button', { name: 'Увеличить страницу PDF', exact: true }).tap()
  const viewport = viewer.locator('.shared-viewport')
  assert.ok(await viewport.evaluate(v => v.scrollWidth > v.clientWidth && v.scrollLeft > 0))
  assert.ok(await page.locator('dialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1))
  await viewer.getByRole('button', { name: 'Вся страница' }).tap()
  assert.equal(await viewport.evaluate(v => v.scrollLeft), 0)
  await viewer.getByRole('combobox', { name: 'Страница PDF' }).selectOption('2')
  await viewer.locator('canvas[aria-label^="Страница 2 из"]').waitFor()
  const link = page.getByRole('link', { name: /Скачать PDF/ })
  const albumUrl = await link.getAttribute('href')
  const response = await context.request.get(new URL(albumUrl,origin).href)
  assert.equal(response.status(),200)
  assert.equal(digest(await response.body()),expected)
  const [download] = await Promise.all([page.waitForEvent('download'),link.tap()])
  const path = await download.path()
  assert.ok(path,'The browser did not save the PDF.')
  assert.equal(digest(await readFile(path)),expected)
  const picker = page.getByRole('combobox', { name: 'Версия плана' })
  await picker.selectOption({ index: 1 })
  await page.getByText('Архивная версия.',{exact:true}).waitFor()
  assert.equal(await page.locator('[data-album-preview]').count(),0)
  await picker.selectOption({ index: 0 })
  const plan=page.getByRole('button',{name:'Добавить отметку в центре плана'})
  await plan.scrollIntoViewIfNeeded()
  const target=await plan.evaluate(p=>{
    const b=p.getBoundingClientRect(),v=p.parentElement.getBoundingClientRect()
    for (const fraction of [.25,.4,.6,.75]) {
      const x=v.left+Math.min(b.width,v.width)*fraction,y=v.top+Math.min(b.height,v.height)*.25
      if(document.elementFromPoint(x,y)===p.querySelector('img'))return {x,y}
    }
    return null
  })
  assert.ok(target,'No unmarked area on the visible sheet.')
  await page.touchscreen.tap(target.x,target.y)
  await page.getByRole('textbox',{name:'Помещение'}).fill('Спальня')
  await page.getByRole('textbox',{name:'Текст'}).fill(mark)
  await page.getByRole('button',{name:'Отправить',exact:true}).tap()
  await page.getByText(mark,{exact:true}).waitFor()
  await context.close()

  const revisited = await enter()
  await revisited.page.getByText(mark,{exact:true}).waitFor()
  await revisited.context.close()
  assert.deepEqual(errors,[])
  console.log({engine:browser.version(),viewport:devices['iPhone 15'].viewport,renderedPages:[1,2],zoomAndScroll:true,
    downloaded:true,albumByteIdentical:true,archiveAndNoteFromNewSession:true})
} finally {
  await browser.close()
}
