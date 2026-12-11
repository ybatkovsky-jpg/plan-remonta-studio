import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { workerLoader } from '../scripts/local/worker-loader.mjs'

// Локальная площадка погибла за ночь от нехватки памяти: модуль воркера пересоздавался на каждый
// запрос. Здесь тот же загрузчик — на маленьком модуле, который считает свои запуски.
test('модуль воркера пересоздаётся только при изменении исходников', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-remonta-loader-'))
  const source = join(dir, 'worker.mjs')
  const write = (answer) => {
    writeFileSync(source, 'globalThis.loads = (globalThis.loads || 0) + 1\nexport default { answer: ' + answer + ' }\n')
    // Гарантированно новое время изменения — на любой файловой системе.
    utimesSync(source, new Date(), new Date(Date.now() + answer * 60000))
  }
  try {
    write(1)
    const load = workerLoader([source], pathToFileURL(source).href)
    const request = async () => (await load()).answer
    assert.deepEqual([await request(), await request(), globalThis.loads], [1, 1, 1])
    for (let i = 0; i < 500; i++) await request()
    assert.equal(globalThis.loads, 1, 'запросы не должны пересоздавать модуль')

    write(2)
    assert.deepEqual([await request(), await request(), globalThis.loads], [2, 2, 2])
    for (let i = 0; i < 500; i++) await request()
    assert.equal(globalThis.loads, 2, 'после изменения исходника модуль пересоздан один раз')
  } finally {
    delete globalThis.loads
    rmSync(dir, { recursive: true, force: true })
  }
})

test('нет исходников — ошибка запроса, а не пустой ответ', async () => {
  const missing = join(tmpdir(), 'plan-remonta-no-such-worker.mjs')
  const load = workerLoader([missing], pathToFileURL(missing).href)
  await assert.rejects(load(), { code: 'ERR_MODULE_NOT_FOUND' })
})
