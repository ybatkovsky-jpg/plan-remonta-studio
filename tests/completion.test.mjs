import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CITY,
  CUSTOMER,
  LAMINATE,
  MASTER,
  STRANGER,
  api,
  board,
  day,
  expect,
  fakeD1,
  offerData,
  profileData,
  publishJob,
} from './helpers.mjs'

// Полный цикл: заявка → КП → выбор → мастер завершает → заказчик принимает и оставляет отзыв.
async function acceptedJob() {
  const a = api({ DB: fakeD1() })
  const request = await publishJob(a, { trade: LAMINATE })
  await a.profile(MASTER, profileData({ skills: [LAMINATE] }))
  await expect(await a.offer(MASTER, offerData({ request })), 200, { ok: true })
  const offer = (await board(a, MASTER)).sent.find((r) => r.id === request).offer_id
  await expect(await a.accept(CUSTOMER, { request, offer }), 200, { ok: true })
  return { a, request, offer }
}

test('завершить работу может только выбранный исполнитель и только принятую', async () => {
  const { a, request } = await acceptedJob()
  await a.profile(STRANGER, profileData({ name: 'Илья Соколов' }))
  await expect(await a.message(STRANGER, { request, kind: 'done', note: 'я всё' }), 403, {
    error: 'Заявка недоступна.',
  })
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Работа сдана' }), 200, undefined)

  const events = (await board(a)).events.filter((e) => e.kind === 'done')
  assert.equal(events.length, 1)
  assert.deepEqual([events[0].from_owner, events[0].state], [0, 'open'])

  // Отзыв до приёмки — нельзя
  await expect(await a.review(CUSTOMER, { request, rating: 9 }), 400, {
    error: 'Отзыв можно оставить после приёмки завершённой работы.',
  })
})

test('заказчик принимает работу: статус становится done', async () => {
  const { a, request } = await acceptedJob()
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Готово' }), 200, undefined)
  const ev = (await board(a, MASTER)).events.find((e) => e.kind === 'done').id

  await expect(await a.resolve(MASTER, { request, event: ev, approve: true }), 403, { error: 'Недоступно.' })
  await expect(await a.resolve(CUSTOMER, { request, event: ev, approve: true }), 200, { ok: true })
  assert.equal((await board(a)).mine.find((r) => r.id === request).status, 'done')

  // Есть замечания: вернуть нельзя после приёмки, событие уже решено
  await expect(await a.resolve(CUSTOMER, { request, event: ev, approve: false }), 409, {
    error: 'Решение уже принято.',
  })
})

test('отзыв: оценка 1–10, один на заявку, попадает мастеру и в каталог', async () => {
  const { a, request } = await acceptedJob()
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Готово' }), 200, undefined)
  const ev = (await board(a, MASTER)).events.find((e) => e.kind === 'done').id
  await expect(await a.resolve(CUSTOMER, { request, event: ev, approve: true }), 200, { ok: true })

  await expect(await a.review(MASTER, { request, rating: 10 }), 400, {
    error: 'Отзыв можно оставить после приёмки завершённой работы.',
  })
  for (const rating of [0, 11, 1.5, '9'])
    await expect(await a.review(CUSTOMER, { request, rating }), 400, { error: 'Поставьте оценку от 1 до 10.' })

  await expect(await a.review(CUSTOMER, { request, rating: 9, text: 'Ровно и в срок' }), 200, { ok: true })
  await expect(await a.review(CUSTOMER, { request, rating: 5 }), 400, { error: 'Отзыв уже оставлен.' })

  // Мастер видит отзыв в переписке, аккаунт не раскрывается
  const master = await board(a, MASTER)
  const review = master.events.filter((e) => e.kind === 'review').at(-1)
  assert.ok(review, 'событие отзыва не дошло мастеру')
  assert.deepEqual([review.from_owner, review.note], [1, 'Оценка 9 из 10. Ровно и в срок'])
  assert.equal(JSON.stringify(master).includes(CUSTOMER), false)

  // Отклонённый done не меняет статус и позволяет завершить заново
  const { a: b, request: second } = await acceptedJob()
  await expect(await b.message(MASTER, { request: second, kind: 'done', note: 'Первый раз' }), 200, undefined)
  const ev2 = (await board(b, MASTER)).events.filter((e) => e.kind === 'done').at(-1).id
  await expect(await b.resolve(CUSTOMER, { request: second, event: ev2, approve: false }), 200, { ok: true })
  assert.equal((await board(b)).mine.find((r) => r.id === second).status, 'accepted')
  await expect(await b.message(MASTER, { request: second, kind: 'done', note: 'Исправил замечания' }), 200, undefined)
  const ev3 = (await board(b, MASTER)).events.filter((e) => e.kind === 'done' && e.state === 'open').at(-1).id
  await expect(await b.resolve(CUSTOMER, { request: second, event: ev3, approve: true }), 200, { ok: true })
  assert.equal((await board(b)).mine.find((r) => r.id === second).status, 'done')
})

test('заказчик видит свою оценку, чтобы не предлагать отзыв повторно', async () => {
  const { a, request } = await acceptedJob()
  const mine = async () => (await board(a)).mine.find((r) => r.id === request)
  assert.equal((await mine()).review, 0)
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Готово' }), 200, undefined)
  const ev = (await board(a, MASTER)).events.find((e) => e.kind === 'done').id
  await expect(await a.resolve(CUSTOMER, { request, event: ev, approve: true }), 200, { ok: true })
  assert.equal((await mine()).review, 0)
  await expect(await a.review(CUSTOMER, { request, rating: 8, text: 'Хорошо' }), 200, { ok: true })
  assert.equal((await mine()).review, 8)
  // Мастеру чужая оценка в его заявках не нужна
  assert.equal('review' in (await board(a, MASTER)).sent.find((r) => r.id === request), false)
})

test('допработы согласуют до приёмки: цену завершённой работы не меняют', async () => {
  const { a, request } = await acceptedJob()
  const change = { request, kind: 'change', note: 'Подложка дороже', delta: 800000, end: day(12) }
  await expect(await a.message(MASTER, change), 200, undefined)
  const ev = (await board(a, MASTER)).events.find((e) => e.kind === 'change')
  assert.equal(ev.state, 'open')

  // Мастер завершил работу, пока допработа на согласовании: принять без решения нельзя
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Готово' }), 200, undefined)
  const done = (await board(a, MASTER)).events.find((e) => e.kind === 'done')
  await expect(await a.resolve(CUSTOMER, { request, event: done.id, approve: true }), 400, {
    error: 'Сначала решите по предложенным допработам.',
  })
  assert.equal((await board(a)).mine.find((r) => r.id === request).status, 'accepted')

  // Отклонили допработу — работу принимаем
  await expect(await a.resolve(CUSTOMER, { request, event: ev.id, approve: false }), 200, { ok: true })
  await expect(await a.resolve(CUSTOMER, { request, event: done.id, approve: true }), 200, { ok: true })
  assert.equal((await board(a)).mine.find((r) => r.id === request).status, 'done')

  // По завершённой работе новую допработу не согласовать
  await expect(await a.message(MASTER, change), 400, { error: 'Работа уже завершена. Опубликуйте новую заявку.' })
})

test('каталог отдаёт отзывы мастера с текстом: их читают в карточке исполнителя', async () => {
  const { a, request } = await acceptedJob()
  await expect(await a.message(MASTER, { request, kind: 'done', note: 'Готово' }), 200, undefined)
  const ev = (await board(a, MASTER)).events.find((e) => e.kind === 'done').id
  await expect(await a.resolve(CUSTOMER, { request, event: ev, approve: true }), 200, { ok: true })
  await expect(await a.review(CUSTOMER, { request, rating: 9, text: 'Ровно и в срок' }), 200, { ok: true })
  const master = (await board(a, MASTER)).profile
  const directory = async () =>
    (await a.get(STRANGER, { path: '/api/work/directory?city=' + encodeURIComponent(CITY) })).json()
  const card = (await directory()).find((p) => p.public_id === master.public_id)
  assert.deepEqual([card.rating, card.reviews], [9, 1])
  assert.equal(card.reviewsList.length, 1)
  const [review] = card.reviewsList
  assert.deepEqual([review.rating, review.text, review.title], [9, 'Ровно и в срок', 'Ламинат в спальне'])
  assert.match(review.date, /^\d{4}-\d{2}-\d{2}$/)
  // Аккаунт заказчика в отзыве не раскрывается
  assert.equal(JSON.stringify(card).includes(CUSTOMER), false)
})

test('по замечанию на плане отвечает только исполнитель', async () => {
  const { a, request } = await acceptedJob()
  const peer = (await board(a, MASTER)).profile.public_id
  await expect(
    await a.message(CUSTOMER, {
      request,
      kind: 'pin',
      peer,
      note: 'Плинтус отходит',
      x: 0.3,
      y: 0.2,
      room: 'Кухня',
      map: 'typical',
    }),
    200,
    undefined,
  )
  const pin = (await board(a)).events.find((e) => e.kind === 'pin').id
  await expect(await a.message(CUSTOMER, { request, kind: 'fix', peer, pin, note: 'Сам исправил' }), 400, {
    error: 'Действие доступно участникам назначенной работы.',
  })
  await expect(await a.message(MASTER, { request, kind: 'fix', pin, note: 'Закрепил' }), 200, undefined)
  const fix = (await board(a)).events.find((e) => e.kind === 'fix')
  assert.equal(fix.extra.pin, pin)
})
