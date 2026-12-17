import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import worker from '../worker/board.mjs'
import { api, applyMigrations, board, fakeD1, profileData, requestData, offerData, expect, migrations } from './helpers.mjs'
const origin = 'https://remont.example'
function setup(DB = fakeD1()) {
  const files = new Map()
  const env = {
    DB,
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
test('прямое приглашение сохраняет согласованный источник открытой заявки', async () => {
  const { env, call } = setup(), a = api(env)
  await a.profile('m', profileData())
  const target = (await board(a, 'm')).profile.public_id
  await env.DB.prepare("INSERT INTO subscriptions VALUES(?,?,datetime('now','+30 days'))").bind('customer', 0).run()
  const source = requestData({ planRevision: { id: 'rev-1', title: 'Ревизия 1' } })
  await expect(await a.publish('customer', source), 200)
  const request = (await board(a, 'customer')).mine[0]
  assert.equal((await call('board/invite', 'customer', { ...source, target, planRevision: { id: 'rev-2', title: 'Ревизия 2' } })).status, 409)
  assert.equal((await call('board/invite', 'customer', { ...source, target, existingRequest: 'different' })).status, 409)
  await expect(await call('board/invite', 'customer', { ...requestData(), target, existingRequest: request.id }), 200)
  const received = await board(a, 'm')
  assert.equal(received.invitations[0].request_id, request.id)
  assert.deepEqual(JSON.parse(received.available[0].plan_revision), source.planRevision)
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
  assert.equal((await call('work/plan', 'customer', { request: r, data, revisionTitle: 'Ревизия 1' })).status, 200)
  const shared = await (await call('work/plan?request=' + r, 'm')).json()
  assert.equal(shared.data, data)
  assert.equal(shared.revisionTitle, 'Ревизия 1')
  assert.equal((await call('work/plan', 'customer', { request: r, data })).status, 409)
  assert.equal((await call('board/event', 'm', { request: r, kind: 'pin', map: 'actual', room: 'Кухня', x: .2, y: .6, note: 'Проверить розетку' })).status, 200)
  const pin = await env.DB.prepare("SELECT extra FROM board_events WHERE request_id=? AND kind='pin'").bind(r).first()
  assert.equal(JSON.parse(pin.extra).revisionKey, shared.revisionKey)
  assert.equal((await call('work/plan?request=' + r, 'other')).status, 403)
})
test('повтор отправки отметки после смены ревизии подтверждает исходную запись', async () => {
  const { env, call } = setup(), a = api(env)
  await a.profile('m', profileData())
  await a.publish('customer', requestData())
  const request = (await board(a, 'm')).available[0].id
  await a.offer('m', offerData({ request }))
  await a.accept('customer', { request, offer: (await board(a, 'm')).sent[0].offer_id })
  const data = 'data:image/jpeg;base64,/9j/AAAA'
  assert.equal((await call('work/plan', 'customer', { request, data })).status, 200)
  const { revisionKey } = await (await call('work/plan?request=' + request, 'm')).json()
  const body = { request, revisionKey, kind: 'pin', map: 'actual', room: 'Кухня', note: 'Замечание', x: .2, y: .6,
    operation: 'a'.repeat(32) }
  const send = (payload = body) => call('board/event', 'm', payload)
  const responses = await Promise.all([send(), send()])
  assert.deepEqual(responses.map(response => response.status), [200, 200])
  assert.equal((await call('work/plan', 'customer', { request, data, previousRevision: revisionKey })).status, 200)
  await expect(await send(), 200, { ok: true, replayed: true })
  await expect(await send({ ...body, operation: 'b'.repeat(32) }), 409, {
    error: 'План изменился. Выберите точку на новом плане.', code: 'plan_revision_changed',
  })
  const pins = (await board(a, 'm')).events.filter(event => event.request_id === request && event.kind === 'pin')
  assert.equal(pins.length, 1)
  assert.equal(pins[0].extra.revisionKey, revisionKey)
  assert.equal(pins[0].note, 'Замечание')
})
test('повтор загрузки вложения восстанавливает файл и расходует лимит один раз', async () => {
  const { env, call } = setup(), a = api(env)
  await a.profile('m', profileData())
  await a.publish('customer', requestData())
  const request = (await board(a, 'm')).available[0].id
  await a.offer('m', offerData({ request }))
  await a.accept('customer', { request, offer: (await board(a, 'm')).sent[0].offer_id })
  const uploadURL = origin + '/api/work/upload?' + new URLSearchParams({
    request, name: 'photo.pdf', uploadKey: 'a'.repeat(32) + '-0',
  })
  const bytes = '%PDF-1.6 attachment'
  const upload = (body = bytes) => worker.fetch(new Request(uploadURL, {
    method: 'POST', headers: { Origin: origin, 'oai-authenticated-user-id': 'm' }, body,
  }), env)
  const put = env.BUCKET.put
  env.BUCKET.put = async () => { throw Object.assign(new Error('Хранилище недоступно.'), { status: 503 }) }
  assert.equal((await upload()).status, 503)
  env.BUCKET.put = put
  const [first, second] = await Promise.all([upload(), upload()])
  assert.equal(first.status, 200)
  const file = await first.json()
  await expect(second, 200, file)
  const count = await env.DB.prepare("SELECT count FROM board_limits WHERE account='m' AND kind='attachment'").first()
  assert.equal(count.count, 1)
  await expect(await call('board/event', 'm', { request, kind: 'reply', note: 'Фото для сверки', files: [file.id] }), 200)
  assert.equal(await (await call('work/attachment?id=' + file.id, 'customer')).text(), bytes)
  const updated = await (await upload('%PDF-1.6 updated')).json()
  assert.notEqual(updated.id, file.id)
})
test('полный PDF и страница для замечаний выдаются единым неизменяемым комплектом',async()=>{
  const {env,call}=setup(),a=api(env)
  await a.profile('m',profileData())
  await a.publish('customer',requestData())
  const id=(await board(a,'m')).available[0].id
  await a.offer('m',offerData({request:id}))
  await a.accept('customer',{request:id,offer:(await board(a,'m')).sent[0].offer_id})
  const pdf='%PDF-1.6\noriginal bytes\n%%EOF'
  async function share(bytes){
    const form=new FormData()
    form.set('request',id);form.set('data','data:image/jpeg;base64,/9j/AAAA');form.set('revisionTitle','Ревизия 2')
    form.set('fixtureLegend','1. Розетка · Кухня · высота 0.3 м · группа К1')
    form.set('album',new Blob([bytes],{type:'application/pdf'}),'album.pdf')
    return worker.fetch(new Request(origin+'/api/work/plan',{method:'POST',headers:{Origin:origin,'oai-authenticated-user-id':'customer'},body:form}),env)
  }
  const download=user=>call('work/plan-album?request='+id,user)
  assert.equal((await share('invalid pdf')).status,400)
  assert.equal((await download('m')).status,404)
  assert.equal((await share(pdf)).status,200)
  const metadata=await (await call('work/plan?request='+id,'m')).json()
  assert.equal(metadata.fixtureLegend,'1. Розетка · Кухня · высота 0.3 м · группа К1')
  assert.equal(metadata.hasAlbum,true)
  assert.equal(metadata.albumName,'album.pdf')
  assert.equal(metadata.revisionTitle,'Ревизия 2')
  assert.equal((await share('%PDF-different')).status,409)
  for(const user of ['m','customer']){
    const response=await download(user)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('Content-Type'),'application/pdf')
    assert.equal(await response.text(),pdf)
  }
  assert.equal((await download('other')).status,403)
  assert.equal((await download(null)).status,401)
  await env.DB.prepare('UPDATE board_requests SET chosen=NULL WHERE id=?').bind(id).run()
  assert.equal((await download('m')).status,403)
})
test('суточные лимиты переписки действуют при параллельной отправке', async () => {
  const { env, call } = setup(),
    a = api(env)
  await a.profile('m', profileData())
  await a.publish('customer', requestData())
  const id = (await board(a, 'm')).available[0].id
  const send = (note = 'Вопрос', photo) => call('board/event', 'm', { request: id, kind: 'question', note, photo })
  const owner = (await board(a, 'm')).profile.public_id
  const counts = () =>
    env.DB.prepare(
      "SELECT kind,count FROM board_limits WHERE account=? AND day=date('now') AND kind IN ('message','attachment') ORDER BY kind",
    )
      .bind('m')
      .all()
      .then((r) => r.results.map((x) => [x.kind, x.count]))
  assert.equal((await send('')).status, 400)
  const messages = await Promise.all(Array.from({ length: 21 }, () => send()))
  assert.equal(messages.filter((r) => r.status === 200).length, 20)
  assert.equal(messages.filter((r) => r.status === 429).length, 1)
  assert.deepEqual(await counts(), [['message', 20]])
  assert.equal(
    (await call('board/event', 'customer', { request: id, kind: 'reply', note: 'Ответ', peer: owner })).status,
    200,
  )
})
test('лимит файлов учитывает фотографии и сохраняет только разрешённые вложения', async () => {
  const { env, call } = setup(),
    a = api(env)
  await a.profile('m', profileData())
  await a.publish('customer', requestData())
  const id = (await board(a, 'm')).available[0].id
  await env.DB.prepare("INSERT INTO board_limits VALUES(?,date('now'),'attachment',118)").bind('m').run()
  const file = async (name) =>
    worker.fetch(
      new Request(origin + '/api/work/upload?request=' + id + '&name=' + name, {
        method: 'POST',
        headers: { Origin: origin, 'oai-authenticated-user-id': 'm' },
        body: new Uint8Array([255, 216, 255, 1]),
      }),
      env,
    )
  const image = await (await file('one.jpg')).json()
  const photo = '/9j/AAAA'
  assert.equal(
    (await call('board/event', 'm', { request: id, kind: 'question', note: 'Вопрос', photo, files: [image.id] }))
      .status,
    200,
  )
  assert.equal((await file('over.jpg')).status, 429)
  assert.equal((await call('board/event', 'm', { request: id, kind: 'question', note: 'Вопрос', photo })).status, 429)
  const download = await call('work/attachment?id=' + image.id, 'customer')
  const preview = await call('work/attachment?id=' + image.id + '&preview=1', 'customer')
  assert.match(download.headers.get('Content-Disposition'), /^attachment/)
  assert.match(preview.headers.get('Content-Disposition'), /^inline/)
  assert.equal((await call('work/attachment?id=' + image.id + '&preview=1', 'other')).status, 404)
  assert.equal((await board(a, 'customer')).events.length, 1)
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

test('история передачи сохраняет PDF, обмеры и метки при одновременных правках',async()=>{
  const {env,call}=setup(),a=api(env)
  await a.profile('m',profileData())
  await a.publish('customer',requestData())
  const id=(await board(a,'m')).available[0].id
  await a.offer('m',offerData({request:id}))
  await a.accept('customer',{request:id,offer:(await board(a,'m')).sent[0].offer_id})
  const read=async(user='m',revision='')=>(await call('work/plan?request='+id+'&revision='+revision,user)).json()
  async function share(title,previousRevision){
    const form=new FormData()
    for(const [key,value] of Object.entries({request:id,revisionTitle:title,fixtureLegend:title+' размеры',data:'data:image/jpeg;base64,/9j/AAAA'}))form.set(key,value)
    if(previousRevision)form.set('previousRevision',previousRevision)
    form.set('album',new Blob(['%PDF-'+title]),'test.pdf')
    return worker.fetch(new Request(origin+'/api/work/plan',{method:'POST',headers:{Origin:origin,'oai-authenticated-user-id':'customer'},body:form}),env)
  }
  assert.equal((await share('first')).status,200)
  const first=await read()
  assert.equal(first.canUpdate,false)
  assert.equal((await read('customer')).canUpdate,true)
  const pin=revisionKey=>call('board/event','m',{request:id,kind:'pin',map:'actual',revisionKey,room:'Кухня',x:.3,y:.8,note:'Размер'})
  assert.equal((await pin(first.revisionKey)).status,200)
  const changes=await Promise.all(['second','concurrent'].map(title=>share(title,first.revisionKey)))
  assert.deepEqual(changes.map(r=>r.status).sort(),[200,409])
  const second=await read()
  assert.equal(second.history.length,2)
  assert.equal(second.history[1].key,first.revisionKey)
  assert.equal((await pin(first.revisionKey)).status,400)
  assert.equal((await pin()).status,400)
  assert.equal((await pin(second.revisionKey)).status,200)
  const old=await read('customer',first.revisionKey)
  assert.equal(old.canUpdate,false)
  assert.equal(old.fixtureLegend,'first размеры')
  const download=(key,user='m')=>call('work/plan-album?request='+id+'&revision='+key,user)
  assert.equal(await (await download(first.revisionKey)).text(),'%PDF-first')
  assert.equal(await (await download(second.revisionKey)).text(),'%PDF-'+second.revisionTitle)
  assert.equal((await download('unknown')).status,404)
  assert.equal((await download(first.revisionKey,'other')).status,403)
  assert.equal((await call('work/plan','m',{request:id,previousRevision:second.revisionKey,data:first.data})).status,403)
  assert.equal((await call('work/plan','customer',{request:id,previousRevision:second.revisionKey,data:first.data})).status,200)
  const third=await read()
  assert.deepEqual(third.history.map(v=>v.number),[3,2,1])
  assert.equal((await download(third.revisionKey)).status,404)
  const access=(user,shared,version,revisionKey=third.revisionKey)=>call('work/plan-access',user,{request:id,shared,version,revisionKey})
  assert.equal(third.planAccess,undefined)
  assert.equal((await access('m',false,0)).status,403)
  assert.equal((await access('other',false,0)).status,403)
  assert.equal((await access('customer',false,0,first.revisionKey)).status,409)
  assert.equal((await access('customer',false,0)).status,200)
  assert.equal((await access('customer',true,0)).status,409)
  for(const key of [first.revisionKey,second.revisionKey,third.revisionKey]){
    assert.equal((await call('work/plan?request='+id+'&revision='+key,'m')).status,403)
    assert.equal((await download(key)).status,403)
  }
  assert.equal((await call('work/plan?request='+id,'m')).status,403)
  assert.equal((await pin(third.revisionKey)).status,403)
  assert.equal((await share('blocked',third.revisionKey)).status,409)
  assert.equal((await read('customer')).canUpdate,false)
  assert.equal(await (await download(first.revisionKey,'customer')).text(),'%PDF-first')
  assert.deepEqual((await read('customer',first.revisionKey)).planAccess,{shared:false,version:1})
  assert.equal((await access('customer',true,1)).status,200)
  assert.equal(await (await download(first.revisionKey)).text(),'%PDF-first')
  assert.equal((await pin(third.revisionKey)).status,200)
  await env.DB.prepare('UPDATE board_requests SET chosen=NULL WHERE id=?').bind(id).run()
  assert.equal((await download(first.revisionKey)).status,403)
})

test('закрытие доступа к плану после приёмки и снятие назначения не удаляют архив',async()=>{
  const {env,call}=setup(),a=api(env)
  await a.profile('m',profileData())
  await a.publish('customer',requestData())
  const id=(await board(a,'m')).available[0].id
  await a.offer('m',offerData({request:id}))
  const offer=(await board(a,'m')).sent[0].offer_id
  await a.accept('customer',{request:id,offer})
  const data='data:image/jpeg;base64,/9j/AAAA'
  assert.equal((await call('work/plan','customer',{request:id,data})).status,200)
  const read=user=>call('work/plan?request='+id,user)
  const {revisionKey}=await (await read('customer')).json()
  await env.DB.prepare("UPDATE board_requests SET status='done' WHERE id=?").bind(id).run()
  const toggle=(shared,version)=>call('work/plan-access','customer',{request:id,revisionKey,shared,version})
  assert.equal((await toggle(false,0)).status,200)
  assert.equal((await read('m')).status,403)
  assert.equal((await toggle(true,1)).status,200)
  assert.equal((await read('m')).status,200)
  for(const chosen of [null,offer])await env.DB.prepare('UPDATE board_requests SET chosen=? WHERE id=?').bind(chosen,id).run()
  assert.equal((await read('m')).status,403)
  assert.equal((await toggle(true,2)).status,409)
  assert.equal((await (await read('customer')).json()).data,data)
})

test('обновление старой базы сохраняет переданный план, заявки, отклик и прайс',async(t)=>{
  await t.test('опубликованная версия Sites 11 (до 0007)',()=>checkLegacyUpgrade('0007_reviews'))
  await t.test('main (до 0008)',()=>checkLegacyUpgrade('0008_plan_history'))
})

async function checkLegacyUpgrade(firstPendingMigration){
  const db=new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE local_migrations (tag TEXT PRIMARY KEY NOT NULL)')
    const journal=migrations()
    const firstPendingIndex=journal.findIndex(m=>m.name===firstPendingMigration)
    assert.ok(firstPendingIndex>0)
    const previous=journal.slice(0,firstPendingIndex)
    for(const migration of previous){
      db.exec(migration.sql)
      db.prepare('INSERT INTO local_migrations(tag) VALUES(?)').run(migration.name)
    }
    const requestId='old-request', jobId='old-job', offerId='old-offer', openId='old-open-request'
    const revision='11111111-2222-4333-8444-555555555555', blob='plans/'+revision
    const data='data:image/jpeg;base64,/9j/AAAA', pdf='%PDF-1.6 old original'
    const measured=[{name:'Кухня',height:2.7,metrics:{floor:10}}]
    const quantities=[{op:2,qty:10}]
    const rates={'1:2':12500,'0:0':4500}
    db.prepare('INSERT INTO board_profiles(account,public_id,name,city,skills) VALUES(?,?,?,?,?)')
      .run('master','master-public','Мастер','Владивосток','[1]')
    db.prepare('INSERT INTO board_rates(account,rates) VALUES (?,?)').run('master',JSON.stringify(rates))
    const insertRequest=db.prepare('INSERT INTO board_requests(id,owner,project,job,city,trade,title,description,site_label,preferred,status,measured,quantities) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    insertRequest.run(requestId,'customer','project',jobId,'Владивосток',1,'Тест','Замер','Квартира','',
      'accepted',JSON.stringify(measured),JSON.stringify(quantities))
    insertRequest.run(openId,'customer','project','open-job','Владивосток',1,'Открытая заявка','Замер','Квартира','',
      'open',JSON.stringify(measured),JSON.stringify(quantities))
    db.prepare('INSERT INTO board_offers(id,request_id,maker,name,cents,start,end,note) VALUES(?,?,?,?,?,?,?,?)')
      .run(offerId,requestId,'master','Мастер',10000,'2026-12-01','2026-12-02','')
    db.prepare('UPDATE board_requests SET chosen=? WHERE id=?').run(offerId,requestId)
    db.prepare('INSERT INTO request_plans(request_id,blob) VALUES(?,?)').run(requestId,blob)
    const extra=JSON.stringify({map:'actual',revisionKey:revision,x:.2,y:.6,room:'Кухня'})
    db.prepare("INSERT INTO board_events(id,request_id,peer,from_owner,kind,note,extra) VALUES(?,?,?,1,'pin',?,?)")
      .run('legacy-pin',requestId,'master','Проверить окно',extra)

    const {env,call}=setup(fakeD1(db))
    await env.BUCKET.put(blob,JSON.stringify({data,revisionTitle:'Первая передача',hasAlbum:true,albumName:'legacy.pdf'}))
    await env.BUCKET.put(blob+'.pdf',pdf)
    const read=(user,version='')=>call('work/plan?request='+requestId+'&revision='+version,user)
    const download=(user,version)=>call('work/plan-album?request='+requestId+'&revision='+version,user)
    const first=await (await read('master')).json()
    assert.equal(first.revisionKey,revision)
    assert.equal(first.data,data)
    assert.equal(first.revisionTitle,'Первая передача')
    assert.equal(first.history.length,1)
    assert.equal(await (await download('master',revision)).text(),pdf)
    assert.equal((await read('other',revision)).status,403)

    const next=await call('work/plan','customer',{request:requestId,previousRevision:revision,data,revisionTitle:'Вторая передача'})
    assert.equal(next.status,200)
    const archived=await (await read('master',revision)).json()
    assert.equal(archived.history.at(-1).key,revision)
    assert.equal(archived.albumName,'legacy.pdf')
    assert.equal(await (await download('master',revision)).text(),pdf)
    const boardData=await board(api(env),'master')
    assert.deepEqual(boardData.events.find(event=>event.id==='legacy-pin')?.extra,JSON.parse(extra))
    const response=boardData.sent.find(row=>row.id===requestId)
    assert.deepEqual([response.status,response.offer_id,response.cents,response.selected],['accepted',offerId,10000,1])
    for (const row of [response,boardData.available.find(row=>row.id===openId)]) {
      assert.deepEqual(JSON.parse(row.measured),measured)
      assert.deepEqual(JSON.parse(row.quantities),quantities)
      assert.equal(row.plan_revision,'')
    }
    assert.deepEqual(boardData.rates,rates)
    assert.equal(boardData.rateVersion,1)
    const saveRates=(values,expectedVersion)=>call('board/rates','master',{rates:values,expectedVersion})
    await expect(await saveRates(rates,1),200,{ok:true,rateVersion:1})
    await expect(await saveRates({...rates,'1:2':13000},1),200,{ok:true,rateVersion:2})
    assert.equal((await saveRates(rates,1)).status,409)
    const current=await (await read('customer')).json()
    assert.equal((await call('work/plan-access','customer',{request:requestId,revisionKey:current.revisionKey,version:0,shared:false})).status,200)
    assert.equal((await download('master',revision)).status,403)
    assert.equal(await (await download('customer',revision)).text(),pdf)
    applyMigrations(db)
    const afterUpgradeRetry=await board(api(env),'master')
    assert.deepEqual(afterUpgradeRetry.rates,{...rates,'1:2':13000})
    assert.equal(afterUpgradeRetry.rateVersion,2)

    const a=api(env)
    await expect(await a.message('master',{request:requestId,kind:'done',note:'Готово'}),200)
    const done=(await board(a,'master')).events.find(event=>event.request_id===requestId && event.kind==='done')
    await expect(await a.resolve('customer',{request:requestId,event:done.id,approve:true}),200,{ok:true})
    await expect(await a.review('customer',{request:requestId,rating:9,text:'Всё по обмерам'}),200,{ok:true})
    const directory=await expect(await call('work/directory?city='+encodeURIComponent('Владивосток'),'other'),200)
    const card=directory.find(item=>item.public_id==='master-public')
    assert.deepEqual([card.rating,card.reviews,card.reviewsList[0].text],[9,1,'Всё по обмерам'])
  } finally { db.close() }
}

test('этап 7: закрытые материалы ревизии не попадают в карточки других мастеров; известный ключ не даёт доступ',async()=>{
  const {env,call}=setup(),a=api(env)
  for(const maker of ['m','candidate'])await a.profile(maker,profileData())
  await a.publish('customer',requestData({title:'Контроль передачи'}))
  const id=(await board(a,'m')).available[0].id
  const candidateOpen=(await board(a,'candidate')).available.find(row=>row.id===id)
  assert.ok(candidateOpen)
  const data='data:image/jpeg;base64,/9j/AAAA'
  const read=(user,key,album=false)=>call('work/'+(album?'plan-album':'plan')+'?request='+id+(key?'&revision='+key:''),user)
  for(const maker of ['m','candidate']){
    assert.equal((await read(maker)).status,403)
    assert.equal((await read(maker,null,true)).status,403)
    await a.offer(maker,offerData({request:id}))
  }
  assert.equal((await call('work/plan','customer',{request:id,data})).status,403)
  await expect(await call('board/event','candidate',{request:id,kind:'question',note:'Вопрос до назначения'}),200)
  await a.accept('customer',{request:id,offer:(await board(a,'m')).sent[0].offer_id})
  const privateTitle='PRIVATE_REVISION_STAGE7',privateLegend='PRIVATE_MEASUREMENTS_STAGE7'
  async function share(number,previousRevision){
    const form=new FormData()
    for(const [key,value] of Object.entries({request:id,data,revisionTitle:privateTitle+'_'+number,fixtureLegend:privateLegend+'_'+number}))form.set(key,value)
    if(previousRevision)form.set('previousRevision',previousRevision)
    form.set('album',new Blob(['%PDF-private-stage7-'+number]),'private-stage7.pdf')
    return worker.fetch(new Request(origin+'/api/work/plan',{method:'POST',headers:{Origin:origin,'oai-authenticated-user-id':'customer'},body:form}),env)
  }
  const pin=key=>call('board/event','m',{request:id,kind:'pin',map:'actual',revisionKey:key,room:'Кухня',x:.3,y:.8,note:'PRIVATE_PIN_STAGE7'})
  assert.equal((await share(1)).status,200)
  const first=await (await read('m')).json()
  assert.equal((await pin(first.revisionKey)).status,200)
  assert.equal((await share(2,first.revisionKey)).status,200)
  const second=await (await read('m')).json()
  const keys=[first.revisionKey,second.revisionKey]
  assert.notEqual(keys[0],keys[1])
  assert.equal(second.history.length,2)
  // A losing bidder still has a sent offer and a discussion, but neither
  // public card nor discussion may contain a private plan or another peer's pin.
  const assertNoLeak=async()=>{
    const view=await board(a,'candidate')
    assert.ok(view.sent.some(row=>row.id===id))
    assert.ok(view.discussed.some(row=>row.id===id))
    const json=JSON.stringify(view)
    for(const value of [privateTitle,privateLegend,'private-stage7.pdf','PRIVATE_PIN_STAGE7',data,...keys])
      assert.ok(!json.includes(value),'private value leaked to losing bidder: '+value)
  }
  await assertNoLeak()
  const assertDenied=async(user,status)=>{
    for(const key of [null,...keys])for(const album of [false,true]){
      const response=await read(user,key,album)
      assert.equal(response.status,status)
      assert.equal(response.headers.get('Cache-Control'),'private, no-store')
      const body=await response.text()
      for(const value of [privateTitle,privateLegend,data,...keys])assert.ok(!body.includes(value))
    }
  }
  await assertDenied('candidate',403)
  await assertDenied('stranger',403)
  await assertDenied(null,401)
  const assertShared=async(user)=>{
    for(const [i,key] of keys.entries()){
      const response=await read(user,key)
      assert.equal(response.status,200)
      assert.equal(response.headers.get('Cache-Control'),'private, no-store')
      const plan=await response.json()
      assert.equal(plan.revisionKey,key)
      assert.equal(plan.revisionTitle,privateTitle+'_'+(i+1))
      assert.equal(plan.fixtureLegend,privateLegend+'_'+(i+1))
      const pdf=await read(user,key,true)
      assert.equal(pdf.status,200)
      assert.equal(pdf.headers.get('Cache-Control'),'private, no-store')
      assert.equal(pdf.headers.get('X-Content-Type-Options'),'nosniff')
      assert.equal(await pdf.text(),'%PDF-private-stage7-'+(i+1))
    }
  }
  await assertShared('m')
  const toggle=(shared,version)=>call('work/plan-access','customer',{request:id,revisionKey:second.revisionKey,shared,version})
  assert.equal((await toggle(false,0)).status,200)
  await assertDenied('m',403)
  await assertDenied('candidate',403)
  assert.equal((await pin(second.revisionKey)).status,403)
  await assertShared('customer')
  const retained=(await board(a,'customer')).events.filter(e=>e.request_id===id&&e.kind==='pin')
  assert.equal(retained.length,1)
  assert.equal(retained[0].extra.revisionKey,first.revisionKey)
  assert.equal((await toggle(true,1)).status,200)
  await assertShared('m')
  assert.equal((await pin(second.revisionKey)).status,200)
  await assertNoLeak()
  await assertDenied('candidate',403)
})
