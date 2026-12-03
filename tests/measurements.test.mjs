import test from 'node:test'
import assert from 'node:assert/strict'
import { api, board, fakeD1, requestData, profileData, call, expect } from './helpers.mjs'
const room = {
  name: 'Кухня',
  mode: 'rectangle',
  width: 5,
  depth: 4,
  height: 2.7,
  openings: [
    { kind: 'door', w: 0.8, h: 2, count: 1 },
    { kind: 'window', w: 1.4, h: 1.5, count: 1 },
  ],
}
const payload = () =>
  requestData({
    propertyType: 'Квартира',
    rooms: ['Кухня'],
    trade: 3,
    measured: [room],
    confirmed: true,
    quantities: [{ label: 'Изменённый объём', unit: 'м²', qty: 900 }],
  })
test('для публикации и прямого запроса квартиры нужны обмеры всех выбранных комнат', async () => {
  const env = { DB: fakeD1() }
  for (const path of ['/publish', '/invite'])
    for (const changes of [
      { measured: [] },
      { rooms: ['Кухня', 'Спальня'] },
      { confirmed: false },
      { measured: [{ ...room, depth: 0 }] },
      { measured: [{ ...room, openings: [{ kind: 'window', w: 2, h: 4, count: 1 }] }] },
    ]) {
      const res = await call(undefined, {
        method: 'POST',
        path: '/api/board' + path,
        user: 'customer',
        env,
        body: { ...payload(), ...changes },
      })
      assert.equal(res.status, 400, await res.text())
    }
  assert.equal((await board(api(env), 'customer')).mine.length, 0)
})
test('мастер получает обмер и площадь стен для каждой операции штукатурки', async () => {
  const a = api({ DB: fakeD1() })
  await a.profile('m', profileData({ skills: [3] }))
  await expect(await a.publish('customer', payload()), 200)
  const r = (await board(a, 'm')).available[0],
    rooms = JSON.parse(r.measured),
    rows = JSON.parse(r.quantities)
  assert.deepEqual(rooms[0].metrics, { floor: 20, ceiling: 20, perimeter: 18, walls: 44.9, baseboard: 17.2 })
  assert.deepEqual(
    rows.slice(0, 5).map((x) => x.qty),
    Array(5).fill(44.9),
  )
  assert.ok(rows.some((x) => x.label.includes('маяки')))
  assert.equal(rows.at(-1).qty, null)
})
test('расчёт комнаты по контуру и нескольких комнат одной работы', async () => {
  const a = api({ DB: fakeD1() })
  const second = {
    mode: 'polygon',
    name: 'Кладовая',
    height: 3,
    openings: [],
    points: [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 3 },
      { x: 0, y: 3 },
    ],
  }
  await expect(await a.publish('customer', { ...payload(), rooms: [], measured: [room, second] }), 200)
  const r = (await board(a, 'customer')).mine[0]
  assert.equal(JSON.parse(r.quantities)[0].qty, 74.9)
})
