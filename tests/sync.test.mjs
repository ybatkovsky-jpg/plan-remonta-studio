import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// Синхронизация кабинета (dist/cloud.js) — клиентский сценарий: тот же код выполняется в Node
// против фейкового сервера, как если бы одно устройство работало с записями другого.
const source = readFileSync(new URL('../dist/cloud.js', import.meta.url), 'utf8')

function cabinet() {
  const out = { toasts: [], timers: [], status: { textContent: '' }, events: {} }
  const server = { records: new Map() }
  const context = vm.createContext({
    window: { addEventListener: (type, callback) => { out.events[type] = callback } },
    document: { getElementById: (id) => id === 'cloud-status' ? out.status : null, addEventListener() {} },
    location: { reload() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (run) => (out.timers.push(run), out.timers.length),
    clearTimeout() {},
    setInterval() {},
    crypto,
    TextEncoder,
    structuredClone,
    state: {
      user: { id: 'local', name: 'Аня', role: 'Заказчик', phone: '' },
      customer: null,
      providers: [],
      projects: [{ id: 'x', name: 'Квартира', city: 'Владивосток', type: 'Квартира', area: 50, notes: '', files: [], jobs: [] }],
      active: 'x',
    },
    dialog: { open: false },
    render() {},
    toast: (message) => out.toasts.push(message),
    uid: () => 'copy',
    // Текущий проект из app.js: синхронизации нужен только список проектов.
    project: () => context.state.projects[0],
  })
  vm.runInContext(source, context)
  out.context = context
  // Состояние устройства в IndexedDB не проверяем, сервер подменяем.
  vm.runInContext(
    `persistCloud = async () => {}
    cloudRequest = async (path, body) => server.request(path, body)`,
    context,
  )
  context.server = server
  server.request = async (path, body) => {
    if (path === 'index')
      return {
        owner: 'owner',
        records: [...server.records].map(([id, [version, data]]) => ({ id, version, deleted: data === null })),
        subscription: null,
        billing: false,
        pending: null,
      }
    if (path.startsWith('record?')) {
      const id = new URLSearchParams(path.slice('record?'.length)).get('id')
      const [version, data] = server.records.get(id)
      return { version, data }
    }
    const last = server.records.get(body.id)?.[0] || 0
    if (last !== body.version)
      throw Object.assign(new Error('Есть изменения с другого устройства.'), { status: 409 })
    server.records.set(body.id, [body.version + 1, structuredClone(body.data)])
    return { version: body.version + 1 }
  }
  // Объявленные в скрипте константы живут в его лексической области, а не на глобальном объекте.
  vm.runInContext('cloud', context).owner = 'owner'
  out.sync = () => vm.runInContext('syncCloud()', context)
  out.retry = () => out.timers.pop()()
  return out
}

// «Другое устройство»: правка сразу на сервере, минуя этот кабинет.
const elsewhere = (cab, id, change) => {
  const [version, data] = cab.context.server.records.get(id)
  cab.context.server.records.set(id, [version + 1, change(structuredClone(data))])
}

test('первая синхронизация отправляет профиль и проекты', async () => {
  const cab = cabinet()
  await cab.sync()
  assert.deepEqual([...cab.context.server.records.keys()], ['p:x', 'profile'])
  const meta = JSON.parse(vm.runInContext('JSON.stringify(cloud.meta)', cab.context))
  assert.deepEqual(Object.keys(meta).sort(), ['p:x', 'profile'])
  // База профиля — состояние на момент синхронизации.
  assert.deepEqual(meta.profile.base.user.name, 'Аня')
  assert.deepEqual(cab.toasts, [])
})

test('возврат сети во время прерванного запроса запускает новую синхронизацию', async () => {
  const cab = cabinet()
  await cab.sync()
  const project = cab.context.state.projects[0]
  project.apartmentPlan = { version: 3, wallWidths: { 'a|b': 180 } }
  const server = cab.context.server
  const request = server.request
  const interrupted = Promise.withResolvers()
  const started = Promise.withResolvers()
  server.request = async (path, body) => {
    if (path === 'record' && body.id === 'p:x') {
      server.request = request
      started.resolve()
      return interrupted.promise
    }
    return request(path, body)
  }
  const pending = cab.sync()
  await started.promise
  const reconnected = cab.events.online()
  interrupted.reject(new Error('Нет связи с сервером.'))
  await Promise.all([pending, reconnected])
  assert.equal(server.records.get('p:x')[1].apartmentPlan?.wallWidths['a|b'], 180)
  assert.match(cab.status.textContent, /синхронизированы/)
})

test('запись, которой нет на сервере, отправляется заново', async () => {
  const cab = cabinet()
  await cab.sync()
  // Базу сервера пересоздали: подпись «синхронизировано» не должна скрывать пропажу.
  cab.context.server.records.clear()
  await cab.sync()
  assert.deepEqual(
    [...cab.context.server.records].map(([id, [version]]) => [id, version]),
    [
      ['p:x', 1],
      ['profile', 1],
    ],
  )
  const profile = cab.context.server.records.get('profile')[1]
  assert.equal(profile.user.name, 'Аня')
})

test('слишком большой план остаётся на устройстве и не задерживает другие проекты', async () => {
  const cab = cabinet()
  await cab.sync()
  const [large] = cab.context.state.projects
  const server = cab.context.server
  const request = server.request
  server.request = async (path, body) => {
    if (path === 'record' && body.data?.apartmentPlan?.underlay)
      throw Object.assign(new Error('Слишком большой файл.'), { status: 413 })
    return request(path, body)
  }
  large.apartmentPlan = { version: 3, underlay: { data: 'большая подложка' } }
  cab.context.state.projects.push({ ...large, id: 'small', apartmentPlan: null })
  cab.context.state.user.name = 'Новое имя'
  await cab.sync()
  assert.equal(large.apartmentPlan.underlay.data, 'большая подложка')
  assert.equal(server.records.get('p:x')[1].apartmentPlan, undefined)
  assert.equal(server.records.get('p:small')?.[0], 1)
  assert.equal(server.records.get('profile')[1].user.name, 'Новое имя')
  assert.match(cab.status.textContent, /«Квартира» сохранён на устройстве.*слишком большой/i)
  assert.equal(cab.timers.length, 0)

  // When the server record is missing, the oversize upload must also leave later records alone.
  server.records.delete('p:x')
  cab.context.state.projects.push({ ...large, id: 'later', apartmentPlan: null })
  await cab.sync()
  assert.equal(server.records.get('p:later')?.[0], 1)

  delete large.apartmentPlan.underlay
  await cab.sync()
  assert.equal(server.records.get('p:x')[1].apartmentPlan.version, 3)
  assert.match(cab.status.textContent, /синхронизированы/)
})

test('проект правили на двух устройствах: серверная версия и копия с устройства', async () => {
  const cab = cabinet()
  await cab.sync()
  elsewhere(cab, 'p:x', (p) => ({ ...p, notes: 'Заметка с телефона' }))
  cab.context.state.projects[0].notes = 'Заметка с ноутбука'
  await cab.sync()
  const names = vm.runInContext('state.projects.map((p) => p.notes)', cab.context)
  assert.deepEqual(names, ['Заметка с телефона', 'Заметка с ноутбука'])
  assert.equal(vm.runInContext('state.projects[1].name', cab.context), 'Квартира · копия с устройства')
  assert.deepEqual(cab.toasts, ['Правки с другого устройства получены. Локальная версия сохранена отдельно.'])
  // Копия уходит на сервер следующей синхронизацией.
  await cab.retry()
  assert.equal(cab.context.server.records.get('p:copy')[0], 1)
})

test('сохранение стены во время загрузки чужой ревизии сохраняет обе геометрии', async () => {
  const cab=cabinet(),device=cab.context.state.projects[0]
  device.apartmentPlan={version:3,wallWidths:{'a|b':100}}
  await cab.sync()
  elsewhere(cab,'p:x',p=>({...p,apartmentPlan:{version:3,wallWidths:{'a|b':200}}}))
  vm.runInContext(`
    const originalFingerprint=fingerprint
    let editedDuringDownload=false
    fingerprint=async data=>{
      if(!editedDuringDownload && data?.apartmentPlan?.wallWidths['a|b']===200){
        editedDuringDownload=true
        state.projects[0].apartmentPlan.wallWidths['a|b']=150
      }
      return originalFingerprint(data)
    }`,cab.context)
  await cab.sync()
  await cab.retry()
  assert.equal(cab.context.server.records.get('p:x')[1].apartmentPlan.wallWidths['a|b'],200)
  assert.equal(cab.context.server.records.get('p:copy')?.[1].apartmentPlan.wallWidths['a|b'],150)
})

test('удаление на другом устройстве сохраняет изменённую локальную планировку отдельным проектом',async()=>{
  const cab=cabinet(),device=cab.context.state.projects[0]
  device.apartmentPlan={version:3,wallWidths:{'a|b':100}}
  await cab.sync()
  elsewhere(cab,'p:x',()=>null)
  device.apartmentPlan.wallWidths['a|b']=150
  await cab.sync()
  await cab.retry()
  assert.equal(cab.context.state.projects.length,1)
  assert.equal(cab.context.state.projects[0].id,'copy')
  assert.equal(cab.context.server.records.get('p:x')[1],null)
  assert.equal(cab.context.server.records.get('p:copy')[1].apartmentPlan.wallWidths['a|b'],150)
})

test('без локальных правок серверная версия принимается тихо', async () => {
  const cab = cabinet()
  await cab.sync()
  elsewhere(cab, 'p:x', (p) => ({ ...p, notes: 'Заметка с телефона' }))
  await cab.sync()
  assert.equal(vm.runInContext('state.projects[0].notes', cab.context), 'Заметка с телефона')
  assert.equal(vm.runInContext('state.projects.length', cab.context), 1)
  assert.deepEqual(cab.toasts, [])
})

test('профиль правили на двух устройствах: поля объединяются и уходят на сервер', async () => {
  const cab = cabinet()
  await cab.sync()
  elsewhere(cab, 'profile', (p) => ({ ...p, user: { ...p.user, name: 'Оля' } }))
  cab.context.state.user.phone = '+7 900 000-00-00'
  await cab.sync()
  // Имя взято с другого устройства, телефон — местный; ничего не потеряно.
  assert.equal(vm.runInContext('state.user.name', cab.context), 'Оля')
  assert.equal(vm.runInContext('state.user.phone', cab.context), '+7 900 000-00-00')
  assert.deepEqual(cab.toasts, ['Профиль изменён на двух устройствах — правки объединены.'])
  // Пока правка не отправлена, её не должен затереть новый профиль с другого устройства.
  elsewhere(cab, 'profile', (p) => ({ ...p, customer: { phone: '+7 333' } }))
  await cab.retry()
  assert.equal(vm.runInContext('state.user.phone', cab.context), '+7 900 000-00-00')
  assert.equal(vm.runInContext('state.customer.phone', cab.context), '+7 333')
  // Вторая правка с сервера тоже слита — теперь объединённый профиль уходит на сервер.
  await cab.retry()
  const [version, profile] = cab.context.server.records.get('profile')
  assert.equal(version, 4)
  assert.deepEqual(
    [profile.user.name, profile.user.phone, profile.customer.phone],
    ['Оля', '+7 900 000-00-00', '+7 333'],
  )
  // После слияния кабинет снова в согласии с сервером.
  assert.equal(cab.timers.length, 0)
})

test('одно и то же поле профиля: остаётся правка этого устройства', async () => {
  const cab = cabinet()
  await cab.sync()
  elsewhere(cab, 'profile', (p) => ({ ...p, user: { ...p.user, name: 'Оля' } }))
  cab.context.state.user.name = 'Аня Б.'
  await cab.sync()
  assert.equal(vm.runInContext('state.user.name', cab.context), 'Аня Б.')
})

test('профиль без базы (синхронизирован прежней версией): поле этого устройства сохраняется', async () => {
  const cab = cabinet()
  await cab.sync()
  delete vm.runInContext('cloud.meta', cab.context).profile.base
  elsewhere(cab, 'profile', (p) => ({ ...p, user: { ...p.user, name: 'Оля' } }))
  cab.context.state.user.phone = '+7'
  await cab.sync()
  assert.equal(vm.runInContext('state.user.phone', cab.context), '+7')
})
