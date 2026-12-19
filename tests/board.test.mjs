import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/board.mjs'
import {
  CITY,
  CUSTOMER,
  MASTER,
  STRANGER,
  SCREED,
  LAMINATE,
  api,
  board,
  call,
  day,
  expect,
  fakeD1,
  offerData,
  profileData,
  publishJob,
  requestData,
} from './helpers.mjs'

const noAccess = { error: 'Заявка закрыта или не соответствует вашему профилю.' }
const notOpen = { error: 'Заявка уже закрыта или у мастера заняты выбранные даты.' }
const closed = { error: 'Заявка уже закрыта.' }
const missing = { error: 'Страница отсутствует' }
const terms = { error: 'Проверьте сумму и сроки.' }

const offersOf = async (a, user) => (await board(a, user)).sent

test('версия облачного прайса меняется только при изменении ставок', async () => {
  const a = api({ DB: fakeD1() })
  const save = rates => call(worker, { method: 'POST', path: '/api/board/rates', user: MASTER, env: a.env, body: { rates } })
  assert.equal((await board(a, MASTER)).rateVersion, null)
  await expect(await save({ '1:2': 12500, '0:0': 4500 }), 200, { ok: true, rateVersion: 1 })
  await expect(await save({ '0:0': 4500, '1:2': 12500 }), 200, { ok: true, rateVersion: 1 })
  await expect(await save({ '0:0': 4500 }), 200, { ok: true, rateVersion: 2 })
  const edited = await board(a, MASTER)
  assert.equal(edited.rateVersion, 2)
  assert.deepEqual(edited.rates, { '0:0': 4500 })
  assert.equal((await board(a, CUSTOMER)).rateVersion, null)
})

test('одновременные сохранения одной версии прайса не затирают первое', async () => {
  const a = api({ DB: fakeD1() })
  const save = (rates, expectedVersion) =>
    call(worker, { method: 'POST', path: '/api/board/rates', user: MASTER, env: a.env, body: { rates, expectedVersion } })
  await expect(await save({ '1:2': 12500 }, null), 200, { ok: true, rateVersion: 1 })
  const cards = [{ '1:2': 13000 }, { '1:2': 14000 }]
  const responses = await Promise.all(cards.map(rates => save(rates, 1)))
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409])
  const [winner, loser] = responses[0].status === 200 ? [0, 1] : [1, 0]
  assert.equal((await responses[loser].json()).code, 'rate_version_conflict')
  assert.deepEqual((await board(a, MASTER)).rates, cards[winner])
  await expect(await save(cards[winner], 1), 200, { ok: true, rateVersion: 2 })
  assert.equal((await save(cards[loser], null)).status, 409)
})

test('вход обязателен и для чтения, и для записи', async () => {
  const a = api({ DB: fakeD1() })
  await expect(await call(worker, { user: null, env: a.env }), 401, {
    error: 'Войдите, чтобы работать с опубликованными заявками.',
  })
  await expect(await a.profile(null, profileData()), 401)
})

test('POST: тот же источник, JSON, до 16 000 символов', async () => {
  const a = api({ DB: fakeD1() })
  const post = (options) =>
    call(worker, { method: 'POST', path: '/api/board/profile', body: profileData(), env: a.env, ...options })
  await expect(await post({ origin: 'https://evil.example' }), 403, { error: 'Недопустимый источник запроса' })
  await expect(await post({ origin: null }), 403, { error: 'Недопустимый источник запроса' })
  await expect(await post({ type: 'text/plain' }), 415, { error: 'Ожидается JSON' })
  await expect(await post({ raw: 'x'.repeat(16001) }), 400, { error: 'Слишком большой запрос.' })
  await expect(await post({ raw: '{' }), 400, { error: 'Ошибка данных.' })
  await expect(
    await call(worker, { method: 'PUT', path: '/api/board/profile', body: profileData(), env: a.env }),
    404,
    missing,
  )
})

test('профиль мастера: создание, обновление и проверки', async () => {
  const a = api({ DB: fakeD1() })
  await expect(await a.profile(MASTER, profileData()), 200, { ok: true })
  const first = (await board(a, MASTER)).profile
  assert.deepEqual(first, { public_id: first.public_id, name: 'Алексей Орлов', city: CITY, skills: [LAMINATE, SCREED] })
  await expect(await a.profile(MASTER, profileData({ name: 'Алексей' })), 200, { ok: true })
  const second = (await board(a, MASTER)).profile
  assert.deepEqual([second.name, second.public_id], ['Алексей', first.public_id])
  for (const skills of [[], [-1], [107], [1.5], ['1'], '1']) {
    await expect(await a.profile(STRANGER, profileData({ skills })), 400, { error: 'Укажите специализации.' })
  }
  await expect(await a.profile(STRANGER, profileData({ name: '' })), 400, { error: 'Проверьте заполненные поля.' })
  await expect(await a.profile(STRANGER, profileData({ name: 'ы'.repeat(81) })), 400, {
    error: 'Проверьте заполненные поля.',
  })
  await expect(await a.profile(STRANGER, profileData({ city: undefined })), 400, {
    error: 'Проверьте заполненные поля.',
  })
  assert.equal((await board(a, STRANGER)).profile, null)
})

test('публикация: одна активная заявка на работу', async () => {
  const a = api({ DB: fakeD1() })
  const busy = { error: 'Заявка на эту работу уже открыта.' }
  await expect(await a.publish(CUSTOMER, requestData()), 200, { ok: true })
  // The same job cannot be published twice while the first request is active.
  await expect(await a.publish(CUSTOMER, requestData()), 409, busy)
  await expect(await a.publish(CUSTOMER, requestData({ job: 'job-2' })), 200, { ok: true })
  const mine = (await board(a)).mine
  assert.deepEqual(mine.map((r) => r.job).sort(), ['job-1', 'job-2'])
  const job = mine.find((r) => r.job === 'job-1')
  assert.deepEqual([job.status, job.chosen, job.offers, job.owner], ['open', null, [], undefined])
  for (const [overrides, error] of [
    [{ trade: 107 }, 'Выберите вид работ.'],
    [{ trade: '1' }, 'Выберите вид работ.'],
    [{ description: '' }, 'Проверьте заполненные поля.'],
    [{ title: 'ы'.repeat(121) }, 'Проверьте заполненные поля.'],
    [{ city: undefined }, 'Проверьте заполненные поля.'],
  ])
    await expect(await a.publish(CUSTOMER, requestData(overrides)), 400, { error })

  // A closed request frees the job for a new publication.
  await expect(await a.close(CUSTOMER, { request: job.id }), 200, { ok: true })
  await expect(await a.publish(CUSTOMER, requestData()), 200, { ok: true })
  assert.equal((await board(a)).mine.filter((r) => r.job === 'job-1').length, 2)
})

test('мастер видит только открытые заявки своего города и своих специализаций', async () => {
  const a = api({ DB: fakeD1() })
  const local = await publishJob(a)
  await publishJob(a, { job: 'far', city: 'Хабаровск' })
  await a.profile(MASTER, profileData())
  await a.profile(STRANGER, profileData({ name: 'Илья Соколов', skills: [SCREED] }))
  await a.profile(CUSTOMER, profileData({ name: 'Заказчик' }))
  const available = async (user) => (await board(a, user)).available.map((r) => r.id).sort()
  assert.deepEqual(await available(MASTER), [local])
  assert.deepEqual(await available(STRANGER), [])
  assert.deepEqual(await available(CUSTOMER), [])
  const other = await publishJob(a, { job: 'other', title: 'Ламинат в гостиной' }, STRANGER)
  assert.deepEqual(await available(MASTER), [local, other].sort())
  assert.deepEqual(await available(CUSTOMER), [other])
  assert.deepEqual(Object.keys((await board(a, MASTER)).available[0]).sort(), [
    'city',
    'created',
    'description',
    'district',
    'duration',
    'id',
    'measured',
    'plan_revision',
    'preferred',
    'quantities',
    'site_label',
    'status',
    'title',
    'trade',
  ])
  await a.close(CUSTOMER, { request: local })
  assert.deepEqual(await available(MASTER), [other])
})

test('КП использует объём из сохранённого источника заявки', async () => {
  const a = api({ DB: fakeD1() })
  await expect(await a.profile(MASTER, profileData()), 200)
  const planRevision = { id: 'revision-7', title: 'Ревизия 7' }
  const id = await publishJob(a, { propertyType: 'Квартира', rooms: ['Кухня'], confirmed: true, planRevision,
    measured: [{ name: 'Кухня', mode: 'rectangle', width: 4, depth: 3, height: 2.7, openings: [] }],
    volumeOverrides: { 2: 10 } })
  const request = (await board(a, MASTER)).available.find(item => item.id === id)
  assert.deepEqual(JSON.parse(request.plan_revision), planRevision)
  const rows = JSON.parse(request.quantities)
  assert.deepEqual(rows[2], { label: 'Уложить ламинат', unit: 'м²', qty: 10 })
  const estimate = rows.map((row, i) => ({ ...row, rate: 12500, status: i === 2 ? 'included' : 'excluded' }))
  const offer = offerData({ request: id, cents: 125000 })
  await expect(await a.offer(MASTER, { ...offer, estimate: estimate.map((row, i) => i === 2 ? { ...row, qty: 18 } : row) }), 400)
  await expect(await a.offer(MASTER, { ...offer, estimate }), 200)
  const stored = JSON.parse((await board(a, CUSTOMER)).mine.find(item => item.id === id).offers[0].estimate)
  assert.deepEqual([stored[2].qty, stored[2].sum], [10, 125000])
})

test('отклик: условия, проверки и повторный отклик', async () => {
  const a = api({ DB: fakeD1() })
  const id = await publishJob(a)
  await expect(await a.offer(MASTER, offerData({ request: id })), 409, noAccess)
  await a.profile(MASTER, profileData({ city: 'Хабаровск' }))
  await expect(await a.offer(MASTER, offerData({ request: id })), 409, noAccess)
  await a.profile(MASTER, profileData({ skills: [SCREED] }))
  await expect(await a.offer(MASTER, offerData({ request: id })), 409, noAccess)
  await a.profile(CUSTOMER, profileData({ name: 'Заказчик' }))
  await expect(await a.offer(CUSTOMER, offerData({ request: id })), 409, noAccess)
  await a.profile(MASTER, profileData())
  for (const [overrides, error] of [
    [{ end: day(9) }, terms.error],
    [{ start: day(-2) }, terms.error],
    [{ cents: 0 }, terms.error],
    [{ cents: 1.5 }, terms.error],
    [{ note: 'ы'.repeat(1801) }, 'Проверьте заполненные поля.'],
  ])
    await expect(await a.offer(MASTER, offerData({ request: id, ...overrides })), 400, { error })
  await expect(await a.offer(MASTER, offerData({ request: id, start: day(-1), end: day(-1) })), 200, { ok: true })
  await expect(await a.offer(MASTER, offerData({ request: id })), 200, { ok: true })
  await expect(await a.offer(MASTER, offerData({ request: id, cents: 5000000 })), 200, { ok: true })

  const master = await board(a, MASTER)
  const sent = master.sent.find((r) => r.id === id)
  assert.deepEqual([sent.cents, sent.start, sent.end, sent.selected], [5000000, day(10), day(12), 0])
  assert.deepEqual(Object.keys(sent).sort(), [
    'cents',
    'city',
    'created',
    'description',
    'district',
    'duration',
    'end',
    'estimate',
    'id',
    'measured',
    'note',
    'offer_id',
    'offer_updated',
    'plan_revision',
    'preferred',
    'quantities',
    'seen_at',
    'selected',
    'site_label',
    'start',
    'status',
    'title',
    'trade',
    'viewed',
  ])
  const mine = (await board(a)).mine.find((r) => r.id === id)
  assert.deepEqual(mine.offers, [
    {
      id: sent.offer_id,
      request_id: id,
      name: 'Алексей Орлов',
      cents: 5000000,
      start: day(10),
      end: day(12),
      note: 'Материалы заказчика',
      public_id: master.profile.public_id,
      estimate: '[]',
      viewed: 0,
      original_cents: null,
      original_end: null,
    },
  ])

  await a.close(CUSTOMER, { request: id })
  await a.profile(STRANGER, profileData({ name: 'Илья Соколов' }))
  await expect(await a.offer(STRANGER, offerData({ request: id })), 409, noAccess)
  assert.equal((await offersOf(a, STRANGER)).length, 0)
})

test('выбор исполнителя: только владелец, без наложения дат у мастера', async () => {
  const a = api({ DB: fakeD1() })
  const first = await publishJob(a)
  const second = await publishJob(a, { job: 'job-2' })
  await a.profile(MASTER, profileData())
  await a.profile(STRANGER, profileData({ name: 'Илья Соколов' }))
  for (const request of [first, second]) {
    await a.offer(MASTER, offerData({ request }))
    await a.offer(STRANGER, offerData({ request }))
  }
  const own = async (user) => Object.fromEntries((await offersOf(a, user)).map((r) => [r.id, r.offer_id]))
  const master = await own(MASTER)
  const stranger = await own(STRANGER)

  await expect(await a.accept(STRANGER, { request: first, offer: master[first] }), 409, notOpen)
  await expect(await a.accept(CUSTOMER, { request: first, offer: 'missing' }), 409, notOpen)
  await expect(await a.accept(CUSTOMER, { request: first, offer: master[first] }), 200, { ok: true })
  await expect(await a.accept(CUSTOMER, { request: first, offer: master[first] }), 200, { ok: true })
  await expect(await a.accept(CUSTOMER, { request: first, offer: stranger[first] }), 409, notOpen)
  await expect(await a.close(CUSTOMER, { request: first }), 409, closed)
  assert.equal((await board(a)).mine.find((r) => r.id === first).chosen, master[first])
  assert.deepEqual((await offersOf(a, MASTER)).map((r) => r.selected).sort(), [0, 1])

  // The same master cannot be booked for overlapping days; adjacent days are free.
  await expect(await a.accept(CUSTOMER, { request: second, offer: master[second] }), 409, notOpen)
  await a.offer(MASTER, offerData({ request: second, start: day(13), end: day(15) }))
  await expect(await a.accept(CUSTOMER, { request: second, offer: master[second] }), 200, { ok: true })
  assert.deepEqual(
    (await offersOf(a, MASTER)).map((r) => r.selected),
    [1, 1],
  )
})

test('закрытие поиска: только владелец и только открытую заявку', async () => {
  const a = api({ DB: fakeD1() })
  const id = await publishJob(a)
  await expect(await a.close(MASTER, { request: id }), 409, closed)
  await expect(await a.close(CUSTOMER, { request: 'missing' }), 409, closed)
  await expect(await a.close(CUSTOMER, { request: id }), 200, { ok: true })
  await expect(await a.close(CUSTOMER, { request: id }), 409, closed)
  assert.equal((await board(a)).mine[0].status, 'closed')
})

test('неизвестные пути и методы отвечают 404', async () => {
  const a = api({ DB: fakeD1() })
  await expect(await call(worker, { method: 'POST', path: '/api/board/unknown', body: {}, env: a.env }), 404, missing)
  await expect(await call(worker, { method: 'POST', path: '/api/board', body: {}, env: a.env }), 404, missing)
  await expect(await call(worker, { method: 'DELETE', env: a.env }), 404, missing)
  await expect(await call(worker, { path: '/api/board/anything', env: a.env }), 404, missing)
})

test('ошибка базы отвечает 503 без подробностей', async () => {
  const original = console.error
  console.error = () => {}
  try {
    const response = await call(worker, {
      env: {
        DB: {
          prepare() {
            throw new Error('boom')
          },
        },
      },
    })
    await expect(response, 503, { error: 'Сервис заявок временно недоступен.' })
  } finally {
    console.error = original
  }
})

test('ответы не кэшируются', async () => {
  const a = api({ DB: fakeD1() })
  assert.equal((await a.get(CUSTOMER)).headers.get('Cache-Control'), 'private, no-store')
  assert.equal((await a.close(CUSTOMER, { request: 'x' })).headers.get('Cache-Control'), 'private, no-store')
})

test('лимит публикаций в сутки', async () => {
  const a = api({ DB: fakeD1() })
  const tooMany = { error: 'Слишком много запросов за сутки. Попробуйте завтра.' }
  // Rejected forms must not eat the quota: ten malformed attempts, then a real publication.
  for (let i = 0; i < 10; i++) await expect(await a.publish(CUSTOMER, requestData({ trade: 107 })), 400)
  for (let i = 0; i < 10; i++)
    await expect(await a.publish(CUSTOMER, requestData({ job: 'job-' + i })), 200, { ok: true })
  await expect(await a.publish(CUSTOMER, requestData({ job: 'job-over-limit' })), 429, tooMany)
  // The limit is per account: another customer still publishes.
  await expect(await a.publish(STRANGER, requestData()), 200, { ok: true })
})

test('невозможная дата даёт 400, а не ошибку сервиса', async () => {
  const a = api({ DB: fakeD1() })
  const id = await publishJob(a)
  await a.profile(MASTER, profileData())
  const original = console.error
  console.error = () => {}
  try {
    await expect(await a.offer(MASTER, offerData({ request: id, start: '2026-13-01' })), 400, {
      error: 'Проверьте дату.',
    })
    await expect(await a.offer(MASTER, offerData({ request: id, end: '2026-02-30' })), 400, {
      error: 'Проверьте дату.',
    })
    await expect(await a.publish(CUSTOMER, requestData({ preferred: '2026-02-30' })), 400, {
      error: 'Проверьте дату.',
    })
  } finally {
    console.error = original
  }
})

test('тело null даёт 400, а не ошибку сервиса', async () => {
  const a = api({ DB: fakeD1() })
  const original = console.error
  console.error = () => {}
  try {
    for (const path of ['profile', 'publish', 'offer', 'accept', 'close']) {
      await expect(await call(worker, { method: 'POST', path: '/api/board/' + path, raw: 'null', env: a.env }), 400, {
        error: 'Ошибка данных.',
      })
    }
  } finally {
    console.error = original
  }
})

test('первый просмотр заявки ставит seen_at на отклике и не сбрасывается', async () => {
  const a = api({ DB: fakeD1() })
  const id = await publishJob(a)
  await a.profile(MASTER, profileData())
  await expect(await a.offer(MASTER, offerData({ request: id })), 200, { ok: true })
  const before = (await board(a, MASTER)).sent.find((r) => r.id === id)
  assert.deepEqual([before.viewed, before.seen_at], [0, ''])

  await expect(await a.seen(CUSTOMER, { request: id }), 200, { ok: true })
  const seen = (await board(a, MASTER)).sent.find((r) => r.id === id)
  assert.equal(seen.viewed, 1)
  assert.match(seen.seen_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.ok(seen.offer_updated, 'у отклика есть время последней правки')

  await expect(await a.seen(CUSTOMER, { request: id }), 200, { ok: true })
  const again = (await board(a, MASTER)).sent.find((r) => r.id === id)
  assert.equal(again.seen_at, seen.seen_at)
})
