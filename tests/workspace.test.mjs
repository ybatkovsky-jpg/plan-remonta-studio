import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/board.mjs'
import { api, board, fakeD1, profileData, requestData, offerData, expect } from './helpers.mjs'
const origin = 'https://remont.example'
function setup() {
  const files = new Map()
  const env = {
    DB: fakeD1(),
    BUCKET: {
      async put(k, v) {
        files.set(k, Buffer.from(v))
      },
      async get(k) {
        return files.has(k) ? { arrayBuffer: () => Uint8Array.from(files.get(k)).buffer } : null
      },
      async delete(k) {
        files.delete(k)
      },
    },
  }
  function call(path, user, body, extra = {}) {
    const headers = { 'Content-Type': 'application/json', Origin: origin, ...extra }
    if (user) headers['oai-authenticated-user-id'] = user
    return worker.fetch(
      new Request(origin + '/api/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
    )
  }
  return { env, call }
}
test('синхронизация проверяет владельца, устаревшие правки и удаление', async () => {
  const { call } = setup(),
    project = { id: 'house', name: 'Дом', jobs: [], files: [{ name: 'plan.pdf', data: 'example' }] }
  const index = await (await call('work/index', 'customer')).json(),
    headers = { 'X-Workspace': index.owner }
  const write = (user, version, data) => call('work/record', user, { id: 'p:house', version, data }, headers)
  assert.equal((await write('customer', 0, project)).status, 200)
  assert.equal((await write('customer', 0, { ...project, name: 'Старое' })).status, 409)
  assert.equal((await write('other', 1, null)).status, 403)
  assert.equal((await call('work/record?id=p:house', 'other')).status, 404)
  assert.deepEqual((await (await call('work/record?id=p:house', 'customer')).json()).data, project)
  await write('customer', 1, null)
  assert.equal((await call('work/record?id=p:house', 'customer')).status, 404)
  assert.equal((await write('customer', 1, project)).status, 409)
})
for (const [tier, limit] of [1, 3, 5].entries())
  test('прямые запросы только адресатам, лимит ' + limit, async () => {
    const { env, call } = setup(),
      a = api(env)
    const targets = []
    for (let i = 0; i < 6; i++) {
      await a.profile('m' + i, profileData())
      targets.push((await board(a, 'm' + i)).profile.public_id)
    }
    const invite = (i) => call('board/invite', 'customer', { ...requestData(), target: targets[i] })
    assert.equal((await invite(0)).status, 402)
    await env.DB.prepare("INSERT INTO subscriptions VALUES(?,?,datetime('now','+30 days'))")
      .bind('customer', tier)
      .run()
    for (let i = 0; i < limit; i++) assert.equal((await invite(i)).status, 200)
    assert.equal((await invite(0)).status, 200)
    assert.equal((await invite(limit)).status, 409)
    const rid = (await board(a, 'm0')).available[0].id
    assert.equal((await board(a, 'm5')).available.length, 0)
    assert.equal((await a.offer('m5', offerData({ request: rid }))).status, 409)
    assert.equal((await call('board/event', 'm5', { request: rid, kind: 'question', note: 'Вопрос' })).status, 403)
    assert.equal((await a.offer('m0', offerData({ request: rid }))).status, 200)
    const mine = (await board(a, 'customer')).mine[0]
    assert.equal(mine.offers.length, 1)
    assert.equal(mine.offers[0].id, (await board(a, 'm0')).sent[0].offer_id)
  })
test('доступ на 30 дней только после подтверждения провайдера и один раз', async (t) => {
  const { env, call } = setup()
  Object.assign(env, { YOOKASSA_SHOP_ID: 'test', YOOKASSA_SECRET_KEY: 'test', YOOKASSA_RECEIPT_MODE: 'external' })
  const order = crypto.randomUUID()
  let payment = {
    id: 'test-payment',
    paid: false,
    status: 'pending',
    metadata: { order },
    amount: { value: '1490.00', currency: 'RUB' },
    confirmation: { confirmation_url: 'https://example.org/pay' },
  }
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.ok(String(url).startsWith('https://api.yookassa.ru/v3/payments'))
    if (request.method === 'POST') {
      assert.equal(request.headers['Idempotence-Key'], order)
      assert.deepEqual(JSON.parse(request.body).amount, payment.amount)
    }
    return Response.json(payment)
  })
  await expect(await call('work/checkout', 'c', { order, tier: 1 }), 200, { url: 'https://example.org/pay' })
  assert.equal((await (await call('work/verify', 'c', { order })).json()).subscription, null)
  assert.equal((await call('work/verify', 'other', { order })).status, 404)
  payment = { ...payment, paid: true, status: 'succeeded', amount: { value: '500.00', currency: 'RUB' } }
  assert.equal((await call('work/verify', 'c', { order })).status, 409)
  payment.amount.value = '1490.00'
  const a = await (await call('work/verify', 'c', { order })).json(),
    b = await (await call('work/verify', 'c', { order })).json()
  assert.equal(a.subscription.tier, 1)
  assert.equal(a.subscription.until, b.subscription.until)
})
test('план и вложения доступны участникам назначения и переписки', async () => {
  const { env, call } = setup(),
    a = api(env)
  for (const maker of ['m', 'other']) await a.profile(maker, profileData())
  await a.publish('customer', requestData())
  const r = (await board(a, 'm')).available[0].id
  const upload = (body) =>
    worker.fetch(
      new Request(origin + '/api/work/upload?request=' + r + '&name=plan.pdf', {
        method: 'POST',
        headers: { Origin: origin, 'oai-authenticated-user-id': 'm' },
        body,
      }),
      env,
    )
  assert.equal((await upload('html received')).status, 400)
  const file = await (await upload('%PDF-1.6 test')).json()
  assert.equal((await call('work/attachment?id=' + file.id, 'customer')).status, 404)
  await expect(
    await call('board/event', 'm', { request: r, kind: 'question', note: 'Проверьте план', files: [file.id] }),
    200,
  )
  assert.equal((await call('work/attachment?id=' + file.id, 'other')).status, 404)
  assert.equal(await (await call('work/attachment?id=' + file.id, 'customer')).text(), '%PDF-1.6 test')
  await a.offer('m', offerData({ request: r }))
  await a.accept('customer', { request: r, offer: (await board(a, 'm')).sent[0].offer_id })
  const data = 'data:image/jpeg;base64,/9j/AAAA'
  assert.equal((await call('work/plan', 'customer', { request: r, data })).status, 200)
  assert.equal((await (await call('work/plan?request=' + r, 'm')).json()).data, data)
  assert.equal((await call('work/plan?request=' + r, 'other')).status, 403)
})
test('предварительное КП недоступно для назначения до уточнения цены', async () => {
  const { env } = setup(),
    a = api(env)
  await a.profile('m', profileData())
  const quantities = [{ label: 'Замер', unit: 'шт.', qty: null }]
  await a.publish('c', requestData({ quantities }))
  const rid = (await board(a, 'c')).mine[0].id
  assert.equal(
    (await a.offer('m', offerData({ request: rid, cents: 0, estimate: [{ status: 'measure' }] }))).status,
    200,
  )
  const offer = (await board(a, 'c')).mine[0].offers[0].id
  assert.equal((await a.accept('c', { request: rid, offer })).status, 409)
  assert.equal(
    (
      await a.offer(
        'm',
        offerData({ request: rid, cents: 20000, estimate: [{ status: 'included', qty: 1, rate: 20000 }] }),
      )
    ).status,
    200,
  )
  assert.equal((await a.accept('c', { request: rid, offer })).status, 200)
})
