import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CUSTOMER,
  JPEG,
  MASTER,
  PDF,
  PNG,
  SCREED,
  STRANGER,
  api,
  board,
  call,
  day,
  expect,
  fakeD1,
  offerData,
  openBucket,
  profileData,
  publishJob,
  say,
  upload,
} from './helpers.mjs'

let folder
before(() => {
  folder = mkdtempSync(join(tmpdir(), 'plan-remonta-test-'))
})
after(() => rmSync(folder, { recursive: true, force: true }))

// A published request with two matching masters.
async function setup() {
  const a = api({ DB: fakeD1(), BUCKET: openBucket(folder) })
  const request = await publishJob(a)
  await a.profile(MASTER, profileData())
  await a.profile(STRANGER, profileData({ name: 'Илья Соколов' }))
  return { a, request }
}
const own = async (a, id) => (await board(a)).mine.find((r) => r.id === id)
const offered = async (a, user, id) => (await board(a, user)).sent.find((r) => r.id === id)
const seen = async (a, user, id) => (await board(a, user)).available.find((r) => r.id === id)
const kept = async (a, user, id) => (await board(a, user)).threads.find((r) => r.id === id)
const publicId = async (a, user) => (await board(a, user)).profile.public_id
const noAccess = { error: 'Заявка закрыта или не соответствует вашему профилю.' }
const emptyInbox = {
  offers: 0,
  questions: 0,
  measures: 0,
  replies: 0,
  states: { sent: 0, viewed: 0, clarify: 0, chosen: 0, lost: 0, closed: 0 },
}

test('писать в заявке могут только заказчик и подходящие по профилю мастера', async () => {
  const { a, request } = await setup()
  const question = { request, kind: 'question', text: 'Есть ли порог у двери?' }
  await expect(await a.message(CUSTOMER, { ...question, to_all: true }), 400, { error: 'Недоступно для этой заявки.' })
  await expect(await a.message(CUSTOMER, { request, text: 'Ответ', to: 'nobody' }), 400, {
    error: 'Участник не найден.',
  })
  await expect(await a.message(MASTER, { ...question, request: 'missing' }), 400, { error: 'Заявка не найдена.' })
  await a.profile(MASTER, profileData({ city: 'Хабаровск' }))
  await expect(await a.message(MASTER, question), 400, noAccess)
  await a.profile(MASTER, profileData({ skills: [SCREED] }))
  await expect(await a.message(MASTER, question), 400, noAccess)
  await a.profile(MASTER, profileData())
  await expect(await a.message(MASTER, { request, kind: 'question' }), 400, { error: 'Напишите вопрос.' })
  await expect(await a.message(MASTER, { request }), 400, { error: 'Напишите сообщение.' })
  await expect(await a.message(MASTER, { request, kind: 'offer' }), 400, { error: 'Неизвестный тип сообщения.' })
  await expect(await a.message(MASTER, { request, kind: 'question', text: 'ы'.repeat(1801) }), 400, {
    error: 'Проверьте заполненные поля.',
  })
  await say(a, MASTER, question)
  assert.equal((await own(a, request)).dialogs.length, 1)
})

test('вопрос мастера виден заказчику, а ответ — только этому мастеру', async () => {
  const { a, request } = await setup()
  await say(a, MASTER, { request, kind: 'question', text: 'Есть ли порог у двери?' })
  await say(a, STRANGER, { request, kind: 'question', text: 'Какое основание пола?' })

  const customer = await own(a, request)
  assert.deepEqual(
    customer.dialogs.map((d) => [d.name, d.waiting, d.unread]),
    [
      ['Алексей Орлов', 'question', 1],
      ['Илья Соколов', 'question', 1],
    ],
  )
  assert.deepEqual(
    [customer.newOffers, customer.asks, (await board(a)).inbox],
    [0, { questions: 2, measures: 0 }, { ...emptyInbox, questions: 2 }],
  )

  const master = await seen(a, MASTER, request)
  assert.deepEqual(
    master.dialog.messages.map((m) => [m.author, m.mine, m.text, m.with, m.name]),
    [['master', 1, 'Есть ли порог у двери?', await publicId(a, MASTER), 'Алексей Орлов']],
  )
  assert.deepEqual([master.dialog.waiting, master.dialog.unread, master.notes.length], ['question', 0, 0])
  const exposed = JSON.stringify(await board(a, MASTER))
  assert.equal(exposed.includes(CUSTOMER) || exposed.includes(STRANGER), false)

  await say(a, CUSTOMER, { request, to: await publicId(a, MASTER), text: 'Порог 2 см, убирать не нужно.' })
  const reply = (await seen(a, MASTER, request)).dialog
  assert.deepEqual(
    reply.messages.map((m) => [m.author, m.mine, m.text]),
    [
      ['master', 1, 'Есть ли порог у двери?'],
      ['owner', 0, 'Порог 2 см, убирать не нужно.'],
    ],
  )
  assert.deepEqual([reply.unread, reply.waiting, (await board(a, MASTER)).inbox.replies], [1, '', 1])
  assert.equal((await seen(a, STRANGER, request)).dialog.messages.length, 1)
  assert.equal((await own(a, request)).dialogs.find((d) => d.name === 'Алексей Орлов').waiting, '')

  await expect(await a.read(CUSTOMER, { request: 'missing' }), 400, { error: 'Заявка не найдена.' })
  await expect(await a.read(STRANGER, { request: 'unknown' }), 400, { error: 'Заявка не найдена.' })
  await expect(await a.read(MASTER, { request }), 200, { ok: true })
  assert.deepEqual([(await seen(a, MASTER, request)).dialog.unread, (await board(a, MASTER)).inbox.replies], [0, 0])
})

test('уточнение для всех получают все участники заявки', async () => {
  const { a, request } = await setup()
  await say(a, MASTER, { request, kind: 'question', text: 'Есть ли порог у двери?' })
  await say(a, CUSTOMER, { request, to_all: true, text: 'Высота потолков 2,7 м.' })
  await a.offer(STRANGER, offerData({ request }))

  const note = (await own(a, request)).notes
  assert.deepEqual(
    [note.length, note[0].author, note[0].mine, note[0].text, note[0].with],
    [1, 'owner', 1, 'Высота потолков 2,7 м.', null],
  )
  assert.deepEqual(
    (await seen(a, MASTER, request)).notes.map((m) => [m.author, m.mine, m.text]),
    [['owner', 0, 'Высота потолков 2,7 м.']],
  )
  // A master who only offered and never wrote still counts as a participant.
  const stranger = await offered(a, STRANGER, request)
  assert.deepEqual([stranger.dialog, stranger.notes.map((m) => m.text)], [null, ['Высота потолков 2,7 м.']])
})

test('диапазон цены и предложение замера ждут решения заказчика', async () => {
  const { a, request } = await setup()
  await a.profile('account-third', profileData({ name: 'Анна Белова' }))
  await say(a, MASTER, {
    request,
    kind: 'range',
    text: 'Ориентировочно',
    price_cents: 1000000,
    price_max_cents: 1500000,
  })
  for (const body of [
    { price_cents: 1000000 },
    { price_cents: 0, price_max_cents: 1000000 },
    { price_cents: 1500000, price_max_cents: '2000000' },
  ])
    await expect(await a.message(STRANGER, { request, kind: 'range', ...body }), 400, { error: 'Проверьте сумму.' })
  await expect(
    await a.message(STRANGER, { request, kind: 'range', price_cents: 1500000, price_max_cents: 1000000 }),
    400,
    { error: 'Верхняя граница не меньше нижней.' },
  )
  for (const price_cents of [undefined, -100, 1.5])
    await expect(await a.message(STRANGER, { request, kind: 'measure', price_cents }), 400, {
      error: 'Проверьте сумму.',
    })

  const paid = await say(a, STRANGER, { request, kind: 'measure', text: 'С выездом на объект', price_cents: 200000 })
  const free = await say(a, 'account-third', { request, kind: 'measure', price_cents: 0 })
  const dialog = async (name) => (await own(a, request)).dialogs.find((d) => d.name === name)
  assert.equal((await own(a, request)).dialogs.length, 3)
  assert.deepEqual(
    [
      (await dialog('Алексей Орлов')).waiting,
      (await dialog('Илья Соколов')).waiting,
      (await dialog('Анна Белова')).waiting,
    ],
    ['range', 'measure', 'measure'],
  )
  assert.deepEqual(
    [
      (await dialog('Алексей Орлов')).messages[0].price_cents,
      (await dialog('Алексей Орлов')).messages[0].price_max_cents,
    ],
    [1000000, 1500000],
  )
  const inbox = await board(a)
  assert.deepEqual(
    [inbox.mine[0].asks, inbox.inbox.questions, inbox.inbox.measures],
    [{ questions: 1, measures: 2 }, 1, 2],
  )

  await expect(await a.measure(MASTER, { request, message: paid, status: 'agreed', date: day(3) }), 400, {
    error: 'Предложение замера не найдено.',
  })
  await expect(await a.measure(CUSTOMER, { request, message: free, status: 'agreed', date: day(-1) }), 400, {
    error: 'Дата замера уже прошла.',
  })
  await expect(await a.measure(CUSTOMER, { request, message: free, status: 'later' }), 400, {
    error: 'Выберите решение.',
  })
  await expect(await a.measure(CUSTOMER, { request, message: 'unknown', status: 'declined' }), 400, {
    error: 'Предложение замера не найдено.',
  })
  await expect(await a.measure(CUSTOMER, { request, message: paid, status: 'agreed', date: day(3) }), 200, { ok: true })
  assert.deepEqual(
    [(await dialog('Илья Соколов')).messages[0].status, (await dialog('Илья Соколов')).messages[0].date],
    ['agreed', day(3)],
  )
  assert.deepEqual(
    [(await dialog('Илья Соколов')).waiting, (await seen(a, STRANGER, request)).dialog.messages[0].status],
    ['', 'agreed'],
  )
  assert.deepEqual(
    [(await seen(a, STRANGER, request)).dialog.waiting, (await seen(a, MASTER, request)).dialog.waiting],
    ['', 'range'],
  )
  await expect(await a.measure(CUSTOMER, { request, message: free, status: 'declined' }), 200, { ok: true })
  assert.deepEqual(
    [
      (await dialog('Анна Белова')).messages[0].status,
      (await dialog('Анна Белова')).messages[0].date,
      (await own(a, request)).asks,
    ],
    ['declined', '', { questions: 1, measures: 0 }],
  )
})

test('статусы предложения: отправлено, просмотрено, уточнение, выбран, не выбран, закрыт, без ответа', async () => {
  const { a, request } = await setup()
  await a.offer(MASTER, offerData({ request }))
  await a.offer(STRANGER, offerData({ request }))
  const state = async (user, id = request) => (await offered(a, user, id)).state
  assert.deepEqual([await state(MASTER), (await own(a, request)).newOffers], ['sent', 2])
  assert.deepEqual((await board(a, MASTER)).inbox.states, { ...emptyInbox.states, sent: 1 })

  // Reading the board does not count as looking; an explicit read does.
  await board(a)
  assert.equal(await state(MASTER), 'sent')
  await a.read(CUSTOMER, { request })
  assert.deepEqual([await state(MASTER), (await own(a, request)).newOffers], ['viewed', 0])

  await say(a, CUSTOMER, { request, to: await publicId(a, MASTER), text: 'Материалы ваши?' })
  assert.deepEqual([await state(MASTER), await state(STRANGER)], ['clarify', 'viewed'])
  await say(a, MASTER, { request, text: 'Да, мои.' })
  assert.equal(await state(MASTER), 'viewed')

  // A repeated offer is new to the customer again.
  await a.offer(MASTER, offerData({ request, cents: 5000000 }))
  assert.deepEqual([await state(MASTER), (await own(a, request)).newOffers], ['sent', 1])

  await a.accept(CUSTOMER, { request, offer: (await offered(a, STRANGER, request)).offer_id })
  assert.deepEqual([await state(MASTER), await state(STRANGER)], ['lost', 'chosen'])

  // A closed search shows in the status.
  const second = await publishJob(a, { job: 'job-2' })
  await a.offer(MASTER, offerData({ request: second }))
  await a.close(CUSTOMER, { request: second })
  assert.equal(await state(MASTER, second), 'closed')

  // Nothing heard from the customer for a fortnight.
  const third = await publishJob(a, { job: 'job-3' })
  await a.offer(MASTER, offerData({ request: third }))
  assert.equal((await offered(a, MASTER, third)).stale, 0)
  await a.env.DB.prepare('UPDATE board_offer_marks SET created=?, viewed=NULL WHERE offer_id=?')
    .bind(new Date(Date.now() - 15 * 86400000).toISOString(), (await offered(a, MASTER, third)).offer_id)
    .run()
  const stale = await offered(a, MASTER, third)
  assert.deepEqual([stale.state, stale.stale], ['sent', 1])
})

test('после выбора исполнителя переписка идёт только с ним', async () => {
  const { a, request } = await setup()
  await a.offer(MASTER, offerData({ request }))
  await a.offer(STRANGER, offerData({ request }))
  await say(a, MASTER, { request, text: 'Готов приехать на замер.' })
  await say(a, STRANGER, { request, text: 'Тоже готов.' })
  await a.accept(CUSTOMER, { request, offer: (await offered(a, MASTER, request)).offer_id })
  const master = await publicId(a, MASTER)

  await say(a, MASTER, { request, text: 'Когда удобно?' })
  await expect(await a.message(STRANGER, { request, text: 'А я?' }), 400, noAccess)
  await say(a, CUSTOMER, { request, to: master, text: 'Во вторник.' })
  await expect(await a.message(CUSTOMER, { request, to: await publicId(a, STRANGER), text: 'Во вторник.' }), 400, {
    error: 'Исполнитель уже выбран: переписка доступна только с ним.',
  })
  // The one not chosen keeps his thread read-only.
  const stranger = await offered(a, STRANGER, request)
  assert.equal(stranger.dialog.messages.length, 1)
  assert.equal((await a.close(CUSTOMER, { request })).status, 409)
})

test('закрытую заявку мастер, задававший вопрос, видит со статусом, но писать не может', async () => {
  const { a, request } = await setup()
  await say(a, MASTER, { request, kind: 'question', text: 'Есть ли порог у двери?' })
  await expect(await a.message(CUSTOMER, { request, text: 'Не по адресу', to: await publicId(a, STRANGER) }), 400, {
    error: 'Участник не найден.',
  })
  await a.close(CUSTOMER, { request })
  await expect(await a.message(MASTER, { request, text: 'Ещё вопрос' }), 400, noAccess)
  await expect(await a.message(CUSTOMER, { request, text: 'Ответ', to_all: true }), 400, {
    error: 'Недоступно для этой заявки.',
  })
  assert.equal(await seen(a, MASTER, request), undefined)
  const keptRequest = await kept(a, MASTER, request)
  assert.deepEqual([keptRequest.status, keptRequest.dialog.messages.length], ['closed', 1])
  assert.equal((await board(a, STRANGER)).threads.length, 0)
})

test('не больше 20 сообщений в сутки от одного аккаунта', async () => {
  const { a, request } = await setup()
  for (let i = 0; i < 20; i++) await say(a, MASTER, { request, text: `Сообщение ${i}` })
  await expect(await a.message(MASTER, { request, text: 'Двадцать первое' }), 429, {
    error: 'Слишком много сообщений за сутки. Напишите завтра.',
  })
  await say(a, STRANGER, { request, text: 'Свой лимит' })
})

test('файлы: тип по содержимому, доступ только участникам ветки', async () => {
  const { a, request } = await setup()
  const jpeg = await upload(a, MASTER, request, JPEG, 'пол.jpg')
  const pdf = await upload(a, MASTER, request, PDF, 'план.pdf', 'application/pdf')
  await upload(a, MASTER, request, PNG, 'схема.png', 'image/png')
  assert.deepEqual([jpeg.type, jpeg.size, jpeg.name], ['image/jpeg', JPEG.length, 'пол.jpg'])
  assert.deepEqual([pdf.type, pdf.name], ['application/pdf', 'план.pdf'])

  assert.deepEqual(
    await upload(a, MASTER, request, new TextEncoder().encode('<html>'), 'page.html', 'text/html', 400),
    {
      error: 'Подходят фотографии JPG, PNG, WebP и документы PDF.',
    },
  )
  assert.deepEqual(await upload(a, MASTER, request, JPEG.slice(0, 2), 'обрезок.jpg', 'image/jpeg', 400), {
    error: 'Подходят фотографии JPG, PNG, WebP и документы PDF.',
  })
  assert.deepEqual(await upload(a, MASTER, 'missing', JPEG, 'a.jpg', 'image/jpeg', 400), {
    error: 'Заявка не найдена.',
  })
  await expect(
    await call(undefined, {
      method: 'POST',
      path: '/api/board/upload',
      user: MASTER,
      raw: 'x',
      type: 'text/plain',
      env: a.env,
    }),
    415,
    { error: 'Ожидается файл.' },
  )
  await a.profile('account-outsider', profileData({ city: 'Хабаровск' }))
  assert.deepEqual(await upload(a, 'account-outsider', request, JPEG, 'a.jpg', 'image/jpeg', 400), {
    error: 'Нет доступа к заявке.',
  })
  await upload(a, MASTER, request, new Uint8Array(5 * 1024 * 1024 + 1).fill(0xff), 'big.jpg', 'image/jpeg', 413)

  await expect(await a.message(MASTER, { request, text: 'Смотрите файлы', files: [jpeg.id, pdf.id, 'unknown'] }), 400, {
    error: 'Файл не найден.',
  })
  await expect(
    await a.message(MASTER, {
      request,
      text: 'Слишком много',
      files: [jpeg.id, jpeg.id, jpeg.id, jpeg.id, jpeg.id, jpeg.id, pdf.id],
    }),
    400,
    { error: 'Не больше 6 файлов.' },
  )
  await say(a, MASTER, { request, text: 'Смотрите файлы', files: [jpeg.id, pdf.id] })
  const message = (await seen(a, MASTER, request)).dialog.messages[0]
  assert.deepEqual(
    message.files.map((f) => [f.name, f.type, f.size]),
    [
      ['пол.jpg', 'image/jpeg', JPEG.length],
      ['план.pdf', 'application/pdf', PDF.length],
    ],
  )

  // A bound file cannot be attached again, and another account's file cannot be borrowed.
  await expect(await a.message(MASTER, { request, text: 'Ещё раз', files: [jpeg.id] }), 400, {
    error: 'Файл не найден.',
  })
  await expect(await a.message(STRANGER, { request, text: 'Чужой файл', files: [jpeg.id] }), 400, {
    error: 'Файл не найден.',
  })

  const bytes = async (user, fileId) => Buffer.from(await (await a.file(user, fileId)).arrayBuffer())
  assert.deepEqual(await bytes(MASTER, jpeg.id), Buffer.from(JPEG))
  assert.deepEqual(await bytes(CUSTOMER, pdf.id), Buffer.from(PDF))
  for (const user of [STRANGER, 'account-outsider']) assert.equal((await a.file(user, jpeg.id)).status, 404)
  assert.equal((await a.file(CUSTOMER, 'unknown')).status, 404)
  const response = await a.file(CUSTOMER, pdf.id)
  assert.deepEqual(
    [
      response.headers.get('Content-Type'),
      response.headers.get('X-Content-Type-Options'),
      response.headers.get('Content-Disposition'),
    ],
    ['application/pdf', 'nosniff', "inline; filename*=UTF-8''%D0%BF%D0%BB%D0%B0%D0%BD.pdf"],
  )
  const ownFile = await upload(a, STRANGER, request, JPEG, 'чужой.jpg')
  await say(a, STRANGER, { request, text: 'Моё фото', files: [ownFile.id] })
  assert.equal((await a.file(MASTER, ownFile.id)).status, 404)
  assert.deepEqual(await bytes(CUSTOMER, ownFile.id), Buffer.from(JPEG))
})

test('файлы в уточнении для всех открываются каждому участнику', async () => {
  const { a, request } = await setup()
  await a.offer(MASTER, offerData({ request }))
  const file = await upload(a, CUSTOMER, request, PDF, 'план.pdf', 'application/pdf')
  await say(a, CUSTOMER, { request, to_all: true, text: 'План прилагаю', files: [file.id] })
  assert.deepEqual([(await a.file(MASTER, file.id)).status, (await a.file(STRANGER, file.id)).status], [200, 404])
})

test('без хранилища файлов переписка работает, файлы — нет', async () => {
  const a = api({ DB: fakeD1() })
  const request = await publishJob(a)
  await a.profile(MASTER, profileData())
  assert.deepEqual(await upload(a, MASTER, request, JPEG, 'пол.jpg', 'image/jpeg', 503), {
    error: 'Загрузка файлов недоступна.',
  })
  await say(a, MASTER, { request, text: 'Без файлов' })
  assert.equal((await a.file(CUSTOMER, 'unknown')).status, 404)
})

test('без таблиц переписки доска работает как раньше', async () => {
  const a = api({ DB: fakeD1() })
  const request = await publishJob(a)
  await a.profile(MASTER, profileData())
  assert.equal((await board(a)).chat, true)
  for (const table of ['board_messages', 'board_files', 'board_reads', 'board_offer_marks'])
    await a.env.DB.prepare(`DROP TABLE ${table}`).run()
  assert.equal((await board(a)).chat, false)
  await expect(await a.offer(MASTER, offerData({ request })), 200, { ok: true })
  const sent = (await board(a, MASTER)).sent[0]
  assert.deepEqual([sent.state, sent.offered, sent.dialog, sent.notes], ['sent', '', null, []])
  await say(a, MASTER, { request, text: 'Не уйдёт' }, 503)
  await expect(await a.read(CUSTOMER, { request }), 503, { error: 'Сервис заявок временно недоступен.' })
  assert.equal((await board(a, MASTER)).sent[0].state, 'sent')
})
