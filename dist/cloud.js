const cloud = {
  owner: null,
  meta: {},
  running: null,
  timer: null,
  subscription: null,
  billing: false,
  directory: [],
  city: '',
  ready: false,
}
let cacheKey = 'remont-1'
function syncLabel(value) {
  const label = document.getElementById('cloud-status')
  if (label) label.textContent = value
}
// Обрыв связи и ответ не в JSON (прокси, перезапуск сервера) показываем по-русски, а не «Failed to fetch».
async function requestJson(url, init) {
  let response
  try {
    response = await fetch(url, init)
  } catch {
    throw new Error('Нет связи с сервером. Проверьте подключение и повторите.')
  }
  let data = {}
  try {
    data = await response.json()
  } catch {
    // Тело не в JSON — ниже ответ станет ошибкой с текстом по статусу.
  }
  if (!response.ok)
    throw Object.assign(
      new Error(
        data.error ||
          (response.status >= 500
            ? 'Сервис временно недоступен. Попробуйте позже.'
            : 'Запрос не выполнен. Попробуйте ещё раз.'),
      ),
      { status: response.status, code: data.code },
    )
  return data
}
async function cloudRequest(path, body, options = {}) {
  const headers = {
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(cloud.owner ? { 'X-Workspace': cloud.owner } : {}),
  }
  return requestJson('/api/work/' + path, {
    cache: 'no-store',
    ...options,
    headers: { ...headers, ...options.headers },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  })
}
const localValue = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
const profileSnapshot = () => ({ user: state.user, customer: state.customer || null, providers: state.providers })
function currentRecord(id) {
  if (id === 'profile') return profileSnapshot()
  return state.projects.find((p) => p.id === id.slice(2)) || null
}
function replaceRecord(id, data) {
  if (id === 'profile') {
    if (data) {
      state.user = data.user
      state.providers = data.providers
      state.customer = data.customer
    }
    return
  }
  const idx = state.projects.findIndex((p) => p.id === id.slice(2))
  if (idx >= 0) {
    if (data) state.projects[idx] = data
    else state.projects.splice(idx, 1)
  } else if (data) state.projects.push(data)
  if (!project()) state.active = state.projects[0]?.id
}
async function fingerprint(data) {
  if (data === null) return '-'
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}
let cacheDatabase
function cabinetDatabase() {
  if (!cacheDatabase)
    cacheDatabase = new Promise((resolve, reject) => {
      const req = indexedDB.open('remont-workspace', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('accounts')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  return cacheDatabase
}
async function readCabinet(key) {
  const db = await cabinetDatabase()
  return new Promise((ok, no) => {
    const req = db.transaction('accounts').objectStore('accounts').get(key)
    req.onsuccess = () => ok(req.result)
    req.onerror = () => no(req.error)
  })
}
async function persistCloud() {
  const db = await cabinetDatabase()
  await new Promise((ok, no) => {
    const tx = db.transaction('accounts', 'readwrite')
    tx.objectStore('accounts').put({ state, meta: cloud.meta }, cacheKey)
    tx.oncomplete = ok
    tx.onabort = () => no(tx.error)
    tx.onerror = () => no(tx.error)
  })
}
function queueCloud() {
  if (!cloud.owner || !cloud.ready) return
  clearTimeout(cloud.timer)
  syncLabel('Сохранено на устройстве · идёт синхронизация')
  cloud.timer = setTimeout(() => syncCloud(), 250)
}
// Трёхстороннее слияние профиля: поле, правленное на этом устройстве, остаётся локальным,
// остальные берутся с сервера. Массивы (список исполнителей) сравниваются целиком.
function mergeProfile(local, base, remote) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const plain = (v) => v && typeof v === 'object' && !Array.isArray(v)
  if (same(local, remote)) return local
  if (!plain(local) || !plain(base) || !plain(remote)) return same(local, base) ? remote : local
  const merged = { ...remote }
  for (const key of Object.keys(local)) {
    if (same(local[key], base[key])) continue
    merged[key] = mergeProfile(local[key], base[key], remote[key])
  }
  return merged
}
async function syncCloud(initialIndex) {
  if (cloud.running) return cloud.running
  cloud.running = (async () => {
    const index = initialIndex || (await cloudRequest('index'))
    if (index.owner !== cloud.owner) {
      location.reload()
      return
    }
    cloud.subscription = index.subscription
    cloud.billing = index.billing
    const remote = new Map(index.records.map((r) => [r.id, r])),
      ids = new Set([
        ...remote.keys(),
        ...Object.keys(cloud.meta),
        ...state.projects.map((p) => 'p:' + p.id),
        'profile',
      ])
    let updated = false,
      conflict = false,
      mergedProfile = false,
      retry = false
    const oversizedProjects = []
    // Память о синхронизированном: версия и отпечаток, а для профиля — само состояние на момент
    // синхронизации (база): по нему видно, что правили здесь, когда другое устройство тоже меняло запись.
    // База хранится в том же виде, в котором запись уходит на сервер, — сравнение идёт по JSON.
    const remember = (id, version, hash, data) =>
      (cloud.meta[id] =
        id === 'profile' ? { version, hash, base: JSON.parse(JSON.stringify(data)) } : { version, hash })
    async function uploadRecord(id, version, data, hash) {
      try {
        const saved = await cloudRequest('record', { id, version, data })
        remember(id, saved.version, hash, data)
        if ((await fingerprint(currentRecord(id))) !== hash) retry = true
      } catch (error) {
        if (error.status !== 413 || id === 'profile' || !data) throw error
        oversizedProjects.push(data.name || 'Проект без названия')
      }
    }
    for (const id of ids) {
      const seen = cloud.meta[id],
        rev = seen?.version || 0,
        server = remote.get(id),
        local = currentRecord(id),
        hash = await fingerprint(local)
      // Профиль, синхронизированный прежней версией кабинета, базы ещё не имеет.
      if (id === 'profile' && seen && !seen.base && hash === seen.hash) remember(id, rev, hash, local)
      if (server && server.version !== rev) {
        if (!initialIndex && dialog.open) {
          retry = true
          continue
        }
        const incoming = server.deleted
          ? { version: server.version, data: null }
          : await cloudRequest('record?id=' + encodeURIComponent(id))
        const remoteHash = await fingerprint(incoming.data)
        const localNow = currentRecord(id)
        const snapshot = JSON.stringify(localNow)
        const nowHash = await fingerprint(localNow)
        // A form can open or save while the remote request or digest is pending.
        // Only replace the same local contents that were checked for conflicts.
        if ((!initialIndex && dialog.open) || JSON.stringify(currentRecord(id)) !== snapshot) {
          retry = true
          continue
        }
        let profile = null
        if (
          nowHash !== remoteHash &&
          ((seen && nowHash !== seen.hash) || (!seen && !initialIndex && localNow && id !== 'profile'))
        ) {
          if (localNow && id !== 'profile') {
            state.projects.push({
              ...structuredClone(localNow),
              id: uid(),
              name: localNow.name + ' · копия с устройства',
            })
            retry = true
            conflict = true
          } else if (id === 'profile') {
            // Профиль не копируем, а сливаем: правки другого устройства не затирают сделанные здесь.
            profile = mergeProfile(localNow, seen.base, incoming.data)
          }
        }
        replaceRecord(id, incoming.data)
        if (profile) {
          state.user = profile.user
          state.customer = profile.customer
          state.providers = profile.providers
        }
        // Отпечаток остаётся серверным: слитый профиль отличается от него и уйдет следующей
        // синхронизацией. База — серверная версия: при новой правке оттуда слияние снова трёхстороннее.
        if ((await fingerprint(currentRecord(id))) !== remoteHash) {
          retry = true
          mergedProfile = true
        }
        remember(id, incoming.version, remoteHash, incoming.data)
        updated = true
      } else if (seen && !server) {
        // Устройство помнит запись, а на сервере её нет (базу пересоздали) — отправляем заново,
        // иначе подпись «синхронизировано» скрывает, что данных на сервере нет.
        if (local) await uploadRecord(id, 0, local, hash)
        else delete cloud.meta[id]
      } else if (!seen || hash !== seen.hash) {
        if (!local && !seen) continue
        await uploadRecord(id, rev, local, hash)
      }
    }
    await persistCloud()
    if (updated && !dialog.open) render()
    if (oversizedProjects.length === 1)
      syncLabel('«' + oversizedProjects[0] + '» сохранён на устройстве · слишком большой для синхронизации')
    else if (oversizedProjects.length > 1)
      syncLabel('Крупные проекты сохранены на устройстве · не удалось синхронизировать: ' + oversizedProjects.length)
    else
      syncLabel(conflict ? 'Есть параллельные правки · локальная копия сохранена' : 'Объекты и профиль синхронизированы')
    if (conflict) toast('Правки с другого устройства получены. Локальная версия сохранена отдельно.')
    else if (mergedProfile) toast('Профиль изменён на двух устройствах — правки объединены.')
    if (retry) {
      clearTimeout(cloud.timer)
      cloud.timer = setTimeout(() => syncCloud(), 1500)
    }
  })()
    .catch((e) => {
      if (e.status === 401 || e.status === 403) {
        location.reload()
        return
      }
      syncLabel('Изменения ожидают синхронизации · повторить')
      if (e.status === 409) setTimeout(() => syncCloud(), 500)
    })
    .finally(() => {
      cloud.running = null
    })
  return cloud.running
}
async function loadDirectory() {
  const city = project()?.city
  if (!cloud.owner || !city) return
  const rows = await cloudRequest('directory?city=' + encodeURIComponent(city))
  if (project()?.city !== city) return
  cloud.city = city
  cloud.directory = rows.map((p) => ({
    id: 'board-' + p.public_id,
    publicId: p.public_id,
    name: p.name,
    city: p.city,
    skills: p.skills,
    available: p.available || day(),
    periods: p.periods || [],
    days: 0,
    rating: p.rating || 0,
    reviews: p.reviews || 0,
    reviewsList: p.reviewsList || [],
    photo: p.photo,
    portfolio: p.portfolio || [],
    color: '#52694f',
  }))
  if (page === 'people' && !dialog.open) render()
}
async function startWorkspace() {
  let index
  try {
    index = await cloudRequest('index')
  } catch (e) {
    if (e.status !== 401) syncLabel('Нет связи · локальный режим')
  }
  if (index) {
    cloud.owner = index.owner
    cacheKey = 'remont-cloud:' + index.owner
    const device = await readCabinet(cacheKey).catch(() => null)
    const cached = device?.state || localValue(cacheKey)
    const legacy = localValue('remont-1'),
      claim = localStorage.getItem('remont-import-owner')
    const migrate = legacy && !index.records.length && !cached && (!claim || claim === index.owner)
    state = cached || (migrate ? legacy : structuredClone(initial))
    if (migrate) localStorage.setItem('remont-import-owner', index.owner)
    cloud.meta = device?.meta || localValue(cacheKey + ':versions') || {}
    cloud.ready = true
    await syncCloud(index)
    if (migrate && (await readCabinet(cacheKey).catch(() => null))) localStorage.removeItem('remont-1')
    await loadDirectory().catch(() => {})
    // Состояние работ, оформленных через заявку, кабинет берёт с доски — поэтому она нужна на любой странице.
    if (typeof refreshMarket === 'function') await refreshMarket().catch(() => {})
    if (!isCustomer()) {
      const m = state.providers.find((p) => p.id === state.user.id)
      if (m) await boardApi('/profile', { name: m.name, city: m.city, skills: m.skills }).catch(() => {})
    }
    const order =
      new URLSearchParams(location.search).get('payment') || localStorage.getItem(cacheKey + ':order') || index.pending
    if (order && cloud.billing) {
      try {
        const result = await cloudRequest('verify', { order })
        cloud.subscription = result.subscription
        if (['succeeded', 'canceled'].includes(result.status)) {
          localStorage.removeItem(cacheKey + ':order')
          history.replaceState(null, '', '/workspace')
          toast(result.status === 'succeeded' ? 'Оплата подтверждена' : 'Платёж отменён')
        }
      } catch {}
    }
  } else {
    document.querySelector('#cloud-signin').hidden = false
    syncLabel('Локальный кабинет')
  }
  startInterface()
}
async function buyPlan(tier) {
  if (!cloud.owner) return show('Вход для оплаты', signin)
  if (!cloud.billing) return toast('Приём платежей ещё не подключён.')
  show(
    'Тариф «' + plan[tier] + '»',
    '<p>' +
      prices[tier] +
      ' ₽ за 30 дней. Разовый платёж без автопродления.' +
      (cloud.subscription
        ? cloud.subscription.tier === tier
          ? ' Продление добавит 30 дней к текущему сроку.'
          : ' Новый тариф заменит текущий в день оплаты.'
        : '') +
      '</p>' +
      field('Email для чека', input('email', 'type="email" required')),
    async (f) => {
      const key = cacheKey + ':checkout:' + tier
      const order = localStorage.getItem(key) || uid()
      localStorage.setItem(key, order)
      try {
        const result = await cloudRequest('checkout', { order, tier, email: f.get('email') })
        localStorage.setItem(cacheKey + ':order', order)
        localStorage.removeItem(key)
        location.assign(result.url)
      } catch (e) {
        if (e.status === 409) localStorage.removeItem(key)
        throw e
      }
    },
    'Перейти к оплате',
  )
}
window.addEventListener('focus', () => {
  if (cloud.owner) {
    syncCloud()
    loadDirectory().catch(() => {})
  }
})
window.addEventListener('online', async () => {
  if (!cloud.owner) return
  // The request started before the connection recovered can still fail.
  await cloud.running
  return syncCloud()
})
document.addEventListener('visibilitychange', () => {
  if (cloud.owner && !document.hidden) syncCloud()
})
document.addEventListener('click', (e) => {
  if (e.target.closest('#cloud-status') && cloud.owner) syncCloud()
})
setInterval(() => {
  if (cloud.owner && !document.hidden) syncCloud()
}, 30000)
