// API of the open request board. It runs behind the platform's sign-in: the account id arrives in a header.
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function requireValue(condition, message, status = 400) {
  if (!condition) throw new Problem(status, message)
}
function str(value, limit, required = true) {
  const s = typeof value === 'string' ? value.trim() : ''
  requireValue((!required || s.length) && s.length <= limit, 'Проверьте заполненные поля.')
  return s
}
function date(value) {
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T12:00Z') : null
  requireValue(
    parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value,
    'Проверьте дату.',
  )
  return value
}
// Kopecks in a JSON field.
function price(value, min) {
  requireValue(Number.isSafeInteger(value) && value >= min && value <= 9999999999900, 'Проверьте сумму.')
  return value
}
const now = () => new Date().toISOString()
const today = (shift = 0) => new Date(Date.now() + shift * 86400000).toISOString().slice(0, 10)
const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString()
const list = (ids) => JSON.stringify(ids)
const askKinds = ['question', 'range', 'measure']
const FILE_LIMIT = 5 * 1024 * 1024
const requestColumns = 'r.id,r.city,r.trade,r.title,r.description,r.site_label,r.preferred,r.status,r.created'

class Store {
  constructor(env) {
    this.db = env.DB
    this.bucket = env.BUCKET
  }
  prepare(query, ...args) {
    return this.db.prepare(query).bind(...args)
  }
  async row(query, ...args) {
    return this.prepare(query, ...args).first()
  }
  async rows(query, ...args) {
    return (await this.prepare(query, ...args).all()).results
  }
  async run(query, ...args) {
    return (await this.prepare(query, ...args).run()).meta.changes
  }
}

// The chat tables appear with their migration; offers must not depend on them.
async function whenMigrated(store, query, ...args) {
  try {
    return await store.run(query, ...args)
  } catch (e) {
    if (!String(e.message).includes('no such table')) throw e
    return 0
  }
}

async function board(request, env) {
  const user = request.headers.get('oai-authenticated-user-id')
  if (!user) return reply({ error: 'Войдите, чтобы работать с опубликованными заявками.' }, 401)
  const url = new URL(request.url)
  const path = url.pathname.slice('/api/board'.length)
  const store = new Store(env)
  if (request.method === 'GET') {
    if (path === '') return reply(await readBoard(store, user))
    if (path.startsWith('/file/')) return sendFile(store, user, path.slice('/file/'.length))
    return reply({ error: 'Страница отсутствует' }, 404)
  }
  if (request.method !== 'POST') return reply({ error: 'Страница отсутствует' }, 404)
  if (request.headers.get('Origin') !== url.origin) return reply({ error: 'Недопустимый источник запроса' }, 403)
  if (path === '/upload') return upload(store, request, user)
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    return reply({ error: 'Ожидается JSON' }, 415)
  const raw = await request.text()
  requireValue(raw.length <= 16000, 'Слишком большой запрос.')
  let b
  try {
    b = JSON.parse(raw)
  } catch {
    throw new Problem(400, 'Ошибка данных.')
  }
  requireValue(b && typeof b === 'object' && !Array.isArray(b), 'Ошибка данных.')
  const done = { ok: true }
  if (path === '/profile') await saveProfile(store, user, b)
  else if (path === '/publish') await publish(store, user, b)
  else if (path === '/offer') await makeOffer(store, user, b)
  else if (path === '/accept') await accept(store, user, b)
  else if (path === '/close') await closeRequest(store, user, b)
  else if (path === '/message') done.id = await postMessage(store, user, b)
  else if (path === '/read') await markRead(store, user, b)
  else if (path === '/measure') await decideMeasure(store, user, b)
  else return reply({ error: 'Страница отсутствует' }, 404)
  return reply(done)
}

// Reading

async function readBoard(store, user) {
  const profile = await store.row('SELECT public_id,name,city,skills FROM board_profiles WHERE account=?', user)
  const mine = await store.rows(
    'SELECT ' +
      requestColumns +
      ',r.project,r.job,r.chosen FROM board_requests r WHERE r.owner=? ORDER BY r.created DESC',
    user,
  )
  const responses = await store.rows(
    'SELECT o.id,o.request_id,o.name,o.cents,o.start,o.end,o.note,p.public_id FROM board_offers o JOIN board_profiles p ON p.account=o.maker JOIN board_requests r ON r.id=o.request_id WHERE r.owner=?',
    user,
  )
  const available = profile
    ? await store.rows(
        'SELECT ' +
          requestColumns +
          " FROM board_requests r WHERE r.owner<>? AND r.status='open' AND r.city=? AND r.trade IN (SELECT value FROM json_each(?)) ORDER BY r.created DESC",
        user,
        profile.city,
        profile.skills,
      )
    : []
  const sent = await store.rows(
    'SELECT ' +
      requestColumns +
      ',r.owner,o.id AS offer_id,o.cents,o.start,o.end,o.note,CASE WHEN r.chosen=o.id THEN 1 ELSE 0 END AS selected FROM board_offers o JOIN board_requests r ON r.id=o.request_id WHERE o.maker=? ORDER BY r.created DESC',
    user,
  )
  const data = {
    mine: mine.map((r) => ({ ...r, offers: responses.filter((o) => o.request_id === r.id) })),
    available,
    sent: sent.map(({ owner, ...r }) => r),
    threads: [],
    profile: profile ? { ...profile, skills: JSON.parse(profile.skills) } : null,
  }
  // Until the chat migration is applied, the board keeps working without messages.
  let chat
  try {
    chat = await loadChat(store, user, data, sent)
    data.chat = true
  } catch (e) {
    if (!String(e.message).includes('no such table')) throw e
    chat = { messages: [], files: [], marks: {}, seen: {}, owners: {}, extra: [] }
    data.chat = false
  }
  addChat(data, user, chat)
  return data
}

async function loadChat(store, user, data, sent) {
  const own = data.mine.map((r) => r.id)
  const offered = data.sent.map((r) => r.id)
  const offerIds = [
    ...new Set([...data.sent.map((r) => r.offer_id), ...data.mine.flatMap((r) => r.offers.map((o) => o.id))]),
  ]
  const opened = await store.rows('SELECT DISTINCT request_id FROM board_messages WHERE thread=?', user)
  const involved = [...new Set([...own, ...offered, ...opened.map((r) => r.request_id)])]
  const chat = { messages: [], files: [], marks: {}, seen: {}, owners: {}, extra: [] }
  if (!involved.length) return chat
  for (const r of sent) chat.owners[r.id] = r.owner
  for (const r of await store.rows(
    'SELECT id,owner FROM board_requests WHERE id IN (SELECT value FROM json_each(?))',
    list(involved.filter((id) => !own.includes(id))),
  ))
    chat.owners[r.id] = r.owner
  // A master who only asked keeps seeing requests that stopped being open: closed or with a chosen executor.
  const listed = new Set([...own, ...offered, ...data.available.map((r) => r.id)])
  const forgotten = opened.map((r) => r.request_id).filter((id) => !listed.has(id))
  if (forgotten.length)
    chat.extra = await store.rows(
      'SELECT ' + requestColumns + ' FROM board_requests r WHERE id IN (SELECT value FROM json_each(?))',
      list(forgotten),
    )
  chat.messages = await store.rows(
    'SELECT m.id,m.request_id,m.author,m.thread,m.kind,m.price_cents,m.price_max_cents,m.text,m.status,m.date,m.created,p.public_id AS with_id,p.name AS with_name FROM board_messages m LEFT JOIN board_profiles p ON p.account=m.thread WHERE m.request_id IN (SELECT value FROM json_each(?)) ORDER BY m.rowid',
    list(involved),
  )
  chat.files = await store.rows(
    'SELECT id,message_id,name,type,size FROM board_files WHERE message_id IS NOT NULL AND request_id IN (SELECT value FROM json_each(?))',
    list(involved),
  )
  for (const r of await store.rows('SELECT request_id,seen FROM board_reads WHERE account=?', user))
    chat.seen[r.request_id] = r.seen
  for (const r of await store.rows(
    'SELECT offer_id,created,viewed FROM board_offer_marks WHERE offer_id IN (SELECT value FROM json_each(?))',
    list(offerIds),
  ))
    chat.marks[r.offer_id] = r
  return chat
}

// Threads, unread counters and offer statuses. Account ids never leave the server: a master is addressed by public id.
function addChat(data, user, chat) {
  const forRequest = (id) => chat.messages.filter((m) => m.request_id === id)
  const tail = (items, size = 50) => items.slice(-size)
  const fresh = (m) => m.author !== user && m.created > (chat.seen[m.request_id] ?? '')
  const isAsk = (m) => askKinds.includes(m.kind) && (m.kind !== 'measure' || !m.status)
  const shape = (m, owner) => ({
    id: m.id,
    author: m.author === owner ? 'owner' : 'master',
    mine: m.author === user ? 1 : 0,
    kind: m.kind,
    text: m.text,
    price_cents: m.price_cents,
    price_max_cents: m.price_max_cents,
    status: m.status,
    date: m.date,
    created: m.created,
    with: m.with_id,
    name: m.with_name,
    files: chat.files
      .filter((f) => f.message_id === m.id)
      .map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size })),
  })

  for (const r of data.mine) {
    const all = forRequest(r.id)
    const threads = new Map()
    for (const m of all) if (m.thread) threads.set(m.thread, [...(threads.get(m.thread) ?? []), m])
    const open = r.status === 'open'
    r.notes = tail(all.filter((m) => m.thread === null).map((m) => shape(m, user)))
    // An ask waits for the owner's answer while it is the latest message of its thread.
    r.dialogs = [...threads].map(([, items]) => {
      const end = items.at(-1)
      return {
        with: end.with_id,
        name: end.with_name,
        unread: items.filter(fresh).length,
        waiting: end.author !== user && isAsk(end) ? end.kind : '',
        messages: tail(items).map((m) => shape(m, user)),
      }
    })
    r.newOffers = open ? r.offers.filter((o) => !chat.marks[o.id]?.viewed).length : 0
    r.asks = {
      questions: r.dialogs.filter((d) => open && (d.waiting === 'question' || d.waiting === 'range')).length,
      measures: r.dialogs.filter((d) => open && d.waiting === 'measure').length,
    }
    for (const o of r.offers) o.offered = chat.marks[o.id]?.created ?? ''
  }

  const masterView = (r) => {
    const owner = chat.owners[r.id]
    const all = forRequest(r.id).filter((m) => m.thread === null || m.thread === user)
    const own = all.filter((m) => m.thread === user)
    const end = own.at(-1)
    r.notes = tail(all.filter((m) => m.thread === null).map((m) => shape(m, owner)))
    r.dialog = own.length
      ? {
          unread: own.filter(fresh).length,
          waiting: end.author === user && isAsk(end) ? end.kind : '',
          messages: tail(own).map((m) => shape(m, owner)),
        }
      : null
  }
  data.threads = chat.extra
  for (const r of data.available) masterView(r)
  for (const r of data.threads) masterView(r)
  const inbox = {
    offers: 0,
    questions: 0,
    measures: 0,
    replies: 0,
    states: { sent: 0, viewed: 0, clarify: 0, chosen: 0, lost: 0, closed: 0 },
  }
  for (const r of [...data.available, ...data.threads]) inbox.replies += r.dialog?.unread ?? 0
  for (const r of data.mine) {
    inbox.offers += r.newOffers
    inbox.questions += r.asks.questions
    inbox.measures += r.asks.measures
  }
  for (const r of data.sent) {
    masterView(r)
    const mark = chat.marks[r.offer_id] ?? {}
    const asked = r.dialog?.messages.at(-1)?.author === 'owner'
    r.state = r.selected
      ? 'chosen'
      : r.status === 'accepted'
        ? 'lost'
        : r.status === 'closed'
          ? 'closed'
          : asked
            ? 'clarify'
            : mark.viewed
              ? 'viewed'
              : 'sent'
    r.stale = r.status === 'open' && !r.selected && (mark.viewed ?? mark.created ?? r.created) < daysAgo(14) ? 1 : 0
    r.offered = mark.created ?? ''
    inbox.states[r.state]++
    inbox.replies += r.dialog?.unread ?? 0
  }
  data.inbox = inbox
}

async function sendFile(store, user, id) {
  const file = await store.row('SELECT * FROM board_files WHERE id=? AND message_id IS NOT NULL', id)
  if (!file || !(await mayRead(store, user, file))) return reply({ error: 'Файл не найден.' }, 404)
  requireValue(store.bucket, 'Файлы временно недоступны.', 503)
  const object = await store.bucket.get(file.key)
  requireValue(object, 'Файл не найден.', 404)
  return new Response(await object.arrayBuffer(), {
    headers: {
      'Content-Type': file.type,
      'Content-Length': String(file.size),
      'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(file.name),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

async function mayRead(store, user, file) {
  const request = await store.row('SELECT owner FROM board_requests WHERE id=?', file.request_id)
  if (!request) return false
  if (request.owner === user) return true
  const message = await store.row('SELECT thread FROM board_messages WHERE id=?', file.message_id)
  if (!message) return false
  if (message.thread === user) return true
  // A note for everyone is open to every master who offered or started a thread.
  if (message.thread === null)
    return Boolean(
      (await store.row('SELECT 1 AS ok FROM board_offers WHERE request_id=? AND maker=?', file.request_id, user)) ||
      (await store.row('SELECT 1 AS ok FROM board_messages WHERE request_id=? AND thread=?', file.request_id, user)),
    )
  return false
}

// Writing

async function saveProfile(store, user, b) {
  const name = str(b.name, 80),
    city = str(b.city, 70),
    skills = b.skills
  requireValue(
    Array.isArray(skills) &&
      skills.length &&
      skills.length <= 107 &&
      skills.every((n) => Number.isInteger(n) && n >= 0 && n < 107),
    'Укажите специализации.',
  )
  await store.run(
    'INSERT INTO board_profiles(account,public_id,name,city,skills) VALUES(?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET name=excluded.name,city=excluded.city,skills=excluded.skills',
    user,
    crypto.randomUUID(),
    name,
    city,
    JSON.stringify(skills),
  )
}

async function publish(store, user, b) {
  const project = str(b.project, 80),
    job = str(b.job, 80),
    city = str(b.city, 70),
    title = str(b.title, 120),
    description = str(b.description, 1800)
  requireValue(Number.isInteger(b.trade) && b.trade >= 0 && b.trade < 107, 'Выберите вид работ.')
  await store.run(
    'INSERT OR IGNORE INTO board_requests(id,owner,project,job,city,trade,title,description,site_label,preferred) VALUES(?,?,?,?,?,?,?,?,?,?)',
    crypto.randomUUID(),
    user,
    project,
    job,
    city,
    b.trade,
    title,
    description,
    str(b.site_label, 100),
    b.preferred ? date(b.preferred) : '',
  )
}

async function makeOffer(store, user, b) {
  const rid = str(b.request, 80),
    start = date(b.start),
    end = date(b.end),
    note = str(b.note, 1800)
  requireValue(
    end >= start && start >= today(-1) && Number.isSafeInteger(b.cents) && b.cents > 0 && b.cents <= 9999999999900,
    'Проверьте сумму и сроки.',
  )
  const oid = crypto.randomUUID()
  const changes = await store.run(
    "INSERT INTO board_offers(id,request_id,maker,name,cents,start,end,note) SELECT ?,r.id,p.account,p.name,?,?,?,? FROM board_requests r JOIN board_profiles p ON p.account=? WHERE r.id=? AND r.status='open' AND r.owner<>p.account AND r.city=p.city AND r.trade IN (SELECT value FROM json_each(p.skills)) ON CONFLICT(request_id,maker) DO UPDATE SET name=excluded.name,cents=excluded.cents,start=excluded.start,end=excluded.end,note=excluded.note",
    oid,
    b.cents,
    start,
    end,
    note,
    user,
    rid,
  )
  if (!changes) throw new Problem(409, 'Заявка закрыта или не соответствует вашему профилю.')
  // A new or updated offer counts as unseen by the customer. A repeated offer keeps its first id.
  const offer = await store.row('SELECT id FROM board_offers WHERE request_id=? AND maker=?', rid, user)
  await whenMigrated(
    store,
    'INSERT INTO board_offer_marks(offer_id,request_id,created,viewed) VALUES(?,?,?,NULL) ON CONFLICT(offer_id) DO UPDATE SET created=excluded.created,viewed=NULL',
    offer.id,
    rid,
    now(),
  )
}

async function accept(store, user, b) {
  const rid = str(b.request, 80),
    oid = str(b.offer, 80)
  const changes = await store.run(
    "UPDATE board_requests SET status='accepted',chosen=? WHERE id=? AND owner=? AND status='open' AND EXISTS (SELECT 1 FROM board_offers o WHERE o.id=? AND o.request_id=board_requests.id AND NOT EXISTS (SELECT 1 FROM board_requests active JOIN board_offers booked ON active.chosen=booked.id WHERE active.status='accepted' AND booked.maker=o.maker AND booked.start<=o.end AND booked.end>=o.start))",
    oid,
    rid,
    user,
    oid,
  )
  if (
    !changes &&
    !(await store.row('SELECT id FROM board_requests WHERE id=? AND owner=? AND chosen=?', rid, user, oid))
  )
    throw new Problem(409, 'Заявка уже закрыта или у мастера заняты выбранные даты.')
}

async function closeRequest(store, user, b) {
  const changes = await store.run(
    "UPDATE board_requests SET status='closed' WHERE owner=? AND id=? AND status='open'",
    user,
    str(b.request, 80),
  )
  if (!changes) throw new Problem(409, 'Заявка уже закрыта.')
}

// A master may write while the request is open and matches his city and skills, or when he is the chosen one.
async function masterAccess(store, user, request) {
  const profile = await store.row('SELECT public_id,city,skills FROM board_profiles WHERE account=?', user)
  if (!profile || request.owner === user) return null
  if (request.status === 'open')
    return profile.city === request.city && JSON.parse(profile.skills).includes(request.trade) ? profile : null
  if (request.status === 'accepted')
    return (await store.row(
      'SELECT 1 AS ok FROM board_offers WHERE id=? AND request_id=? AND maker=?',
      request.chosen,
      request.id,
      user,
    ))
      ? profile
      : null
  return null
}

// A message by a master opens or continues his thread. The owner answers in that thread or writes a note for everyone.
async function postMessage(store, user, b) {
  const rid = str(b.request, 80)
  const request = await store.row('SELECT id,owner,city,trade,status,chosen FROM board_requests WHERE id=?', rid)
  requireValue(request, 'Заявка не найдена.')
  const kind = b.kind ?? 'message'
  requireValue(['message', 'question', 'range', 'measure'].includes(kind), 'Неизвестный тип сообщения.')
  const text = str(b.text, 1800, false)
  const files = b.files ?? []
  requireValue(
    Array.isArray(files) && files.length <= 6 && files.every((id) => typeof id === 'string'),
    'Не больше 6 файлов.',
  )
  let thread = null
  if (request.owner === user) {
    requireValue(kind === 'message' && request.status !== 'closed', 'Недоступно для этой заявки.')
    if (b.to_all !== true) {
      const master = await store.row(
        'SELECT p.account FROM board_profiles p WHERE p.public_id=? AND (EXISTS (SELECT 1 FROM board_messages m WHERE m.request_id=? AND m.thread=p.account) OR EXISTS (SELECT 1 FROM board_offers o WHERE o.request_id=? AND o.maker=p.account))',
        str(b.to, 80),
        rid,
        rid,
      )
      requireValue(master, 'Участник не найден.')
      if (request.status === 'accepted')
        requireValue(
          await store.row('SELECT 1 AS ok FROM board_offers WHERE id=? AND maker=?', request.chosen, master.account),
          'Исполнитель уже выбран: переписка доступна только с ним.',
        )
      thread = master.account
    }
  } else {
    requireValue(await masterAccess(store, user, request), 'Заявка закрыта или не соответствует вашему профилю.')
    thread = user
  }
  let min = null,
    max = null
  if (kind === 'range') {
    min = price(b.price_cents, 1)
    max = price(b.price_max_cents, 1)
    requireValue(max >= min, 'Верхняя граница не меньше нижней.')
  }
  if (kind === 'measure') min = price(b.price_cents, 0)
  requireValue(text || files.length || kind !== 'message', 'Напишите сообщение.')
  if (kind === 'question') requireValue(text, 'Напишите вопрос.')
  const sent = await store.row(
    'SELECT COUNT(*) AS n FROM board_messages WHERE author=? AND created>?',
    user,
    daysAgo(1),
  )
  requireValue(sent.n < 20, 'Слишком много сообщений за сутки. Напишите завтра.', 429)
  for (const id of files)
    requireValue(
      await store.row(
        'SELECT 1 AS ok FROM board_files WHERE id=? AND request_id=? AND owner=? AND message_id IS NULL',
        id,
        rid,
        user,
      ),
      'Файл не найден.',
    )
  const id = crypto.randomUUID()
  await store.run(
    'INSERT INTO board_messages(id,request_id,author,thread,kind,price_cents,price_max_cents,text,status,date,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    id,
    rid,
    user,
    thread,
    kind,
    min,
    max,
    text,
    '',
    '',
    now(),
  )
  for (const file of files)
    await store.run('UPDATE board_files SET message_id=? WHERE id=? AND owner=?', id, file, user)
  return id
}

async function markRead(store, user, b) {
  const rid = str(b.request, 80)
  const request = await store.row('SELECT owner FROM board_requests WHERE id=?', rid)
  requireValue(request, 'Заявка не найдена.')
  const participant =
    request.owner === user ||
    (await store.row('SELECT 1 AS ok FROM board_messages WHERE request_id=? AND thread=?', rid, user)) ||
    (await store.row('SELECT 1 AS ok FROM board_offers WHERE request_id=? AND maker=?', rid, user))
  requireValue(participant, 'Нет доступа к заявке.')
  await store.run(
    'INSERT INTO board_reads(account,request_id,seen) VALUES(?,?,?) ON CONFLICT(account,request_id) DO UPDATE SET seen=excluded.seen',
    user,
    rid,
    now(),
  )
  if (request.owner === user)
    await store.run('UPDATE board_offer_marks SET viewed=? WHERE request_id=? AND viewed IS NULL', now(), rid)
}

async function decideMeasure(store, user, b) {
  const rid = str(b.request, 80),
    mid = str(b.message, 80)
  const measure = await store.row(
    "SELECT m.id FROM board_messages m JOIN board_requests r ON r.id=m.request_id WHERE m.id=? AND m.request_id=? AND m.kind='measure' AND r.owner=?",
    mid,
    rid,
    user,
  )
  requireValue(measure, 'Предложение замера не найдено.')
  requireValue(['agreed', 'declined'].includes(b.status), 'Выберите решение.')
  const when = b.status === 'agreed' ? date(b.date) : ''
  if (b.status === 'agreed') requireValue(when >= today(), 'Дата замера уже прошла.')
  await store.run('UPDATE board_messages SET status=?,date=? WHERE id=?', b.status, when, mid)
}

function fileType(bytes) {
  const text = (at, size) => String.fromCharCode(...bytes.subarray(at, at + size))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') return 'image/webp'
  if (text(0, 5) === '%PDF-') return 'application/pdf'
  return ''
}

// Uploads are bound to a message afterwards; a file counts as delivered only once it belongs to one.
async function upload(store, request, user) {
  if (Number(request.headers.get('Content-Length')) > FILE_LIMIT + 64 * 1024)
    return reply({ error: 'Файл больше 5 МБ.' }, 413)
  requireValue((request.headers.get('Content-Type') ?? '').startsWith('multipart/form-data'), 'Ожидается файл.', 415)
  let form
  try {
    form = await request.formData()
  } catch {
    throw new Problem(400, 'Не удалось прочитать файл.')
  }
  const rid = str(form.get('request'), 80)
  const published = await store.row('SELECT owner,city,trade,status,chosen FROM board_requests WHERE id=?', rid)
  requireValue(published, 'Заявка не найдена.')
  const file = form.get('file')
  requireValue(file && typeof file.arrayBuffer === 'function', 'Выберите файл.')
  const allowed =
    published.owner === user ? published.status !== 'closed' : Boolean(await masterAccess(store, user, published))
  requireValue(allowed, 'Нет доступа к заявке.')
  requireValue(file.size <= FILE_LIMIT, 'Файл больше 5 МБ.', 413)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = fileType(bytes)
  requireValue(type, 'Подходят фотографии JPG, PNG, WebP и документы PDF.')
  requireValue(store.bucket, 'Загрузка файлов недоступна.', 503)
  const uploaded = await store.row(
    'SELECT COUNT(*) AS n FROM board_files WHERE owner=? AND created>?',
    user,
    daysAgo(1),
  )
  requireValue(uploaded.n < 120, 'Слишком много файлов за сутки. Напишите завтра.', 429)
  const id = crypto.randomUUID()
  const key = `requests/${rid}/${id}`
  await store.bucket.put(key, bytes, { httpMetadata: { contentType: type } })
  const name = (typeof file.name === 'string' ? file.name : 'Файл').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 120)
  await store.run(
    'INSERT INTO board_files(id,request_id,message_id,owner,name,type,size,key,created) VALUES(?,?,NULL,?,?,?,?,?,?)',
    id,
    rid,
    user,
    name,
    type,
    bytes.length,
    key,
    now(),
  )
  return reply({ file: { id, name, type, size: bytes.length } })
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path === '/api/board' || path.startsWith('/api/board/')) {
      try {
        return await board(request, env)
      } catch (e) {
        if (!e.status) console.error('board operation failed', e.message)
        return reply({ error: e.status ? e.message : 'Сервис заявок временно недоступен.' }, e.status || 503)
      }
    }
    const file =
      FILES[path === '/' ? '/index.html' : path === '/workspace' || path === '/workspace/' ? '/workspace.html' : path]
    if (!Array.isArray(file)) return new Response('Not found', { status: 404 })
    return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(file[1]), (c) => c.charCodeAt(0)), {
      headers: { 'Content-Type': file[0], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' },
    })
  },
}
