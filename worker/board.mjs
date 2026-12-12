import '../dist/geometry.js'
import '../dist/operations.js'
import { workspace } from './workspace.mjs'
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
class Problem extends Error {
  constructor(status, message, code) {
    super(message)
    this.status = status
    this.code = code
  }
}
function requireValue(condition, message) {
  if (!condition) throw new Problem(400, message)
}
function str(value, limit, required = true) {
  const s = typeof value === 'string' ? value.trim() : ''
  requireValue((!required || s.length) && s.length <= limit, 'Проверьте заполненные поля.')
  return s
}
function date(value) {
  const parsed = new Date(value + 'T12:00Z')
  requireValue(
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value,
    'Проверьте дату.',
  )
  return value
}
const publicRequest =
  'r.id,r.city,r.trade,r.title,r.description,r.site_label,r.preferred,r.status,r.created,r.quantities,r.duration,r.district,r.measured,r.plan_revision'
// Writes per account per UTC day. A request counts after it succeeds, so a rejected form costs nothing.
const dailyLimits = { profile: 100, publish: 10, offer: 40, rates: 60 }
async function board(request, env) {
  const user = request.headers.get('oai-authenticated-user-id')
  if (!user) return reply({ error: 'Войдите, чтобы работать с опубликованными заявками.' }, 401)
  const path = new URL(request.url).pathname.slice('/api/board'.length)
  const db = env.DB
  const sql = (q, ...args) => db.prepare(q).bind(...args)
  const rows = async (q, ...args) => (await sql(q, ...args).all()).results
  const today = () => new Date().toISOString().slice(0, 10)
  const checkLimit = async (kind) => {
    const row = await sql(
      'SELECT count FROM board_limits WHERE account=? AND day=? AND kind=?',
      user,
      today(),
      kind,
    ).first()
    if (row && row.count >= dailyLimits[kind])
      throw new Problem(429, 'Слишком много запросов за сутки. Попробуйте завтра.')
  }
  const spendLimit = (kind) =>
    sql(
      'INSERT INTO board_limits(account,day,kind,count) VALUES(?,?,?,1) ON CONFLICT(account,day,kind) DO UPDATE SET count=count+1',
      user,
      today(),
      kind,
    ).run()
  if (request.method === 'GET' && path === '') {
    const profile = await sql('SELECT public_id,name,city,skills FROM board_profiles WHERE account=?', user).first()
    const mine = await rows(
      'SELECT ' +
        publicRequest +
        ',r.project,r.job,r.chosen,COALESCE((SELECT v.rating FROM board_reviews v WHERE v.request_id=r.id),0) AS review FROM board_requests r WHERE r.owner=? ORDER BY r.created DESC',
      user,
    )
    const responses = await rows(
      'SELECT o.id,o.request_id,o.name,o.cents,o.start,o.end,o.note,o.estimate,o.viewed,o.original_cents,o.original_end,p.public_id FROM board_offers o JOIN board_profiles p ON p.account=o.maker JOIN board_requests r ON r.id=o.request_id WHERE r.owner=?',
      user,
    )
    const available = profile
      ? await rows(
          'SELECT ' +
            publicRequest +
            ' FROM board_requests r WHERE r.owner<>? AND r.status=? AND r.city=? AND r.trade IN (SELECT value FROM json_each(?)) AND (r.private=0 OR EXISTS(SELECT 1 FROM invitations WHERE request_id=r.id AND maker=?)) ORDER BY r.created DESC',
          user,
          'open',
          profile.city,
          profile.skills,
          user,
        )
      : []
    const sent = await rows(
      'SELECT ' +
        publicRequest +
        ',o.id AS offer_id,o.cents,o.start,o.end,o.note,o.estimate,o.viewed,o.seen_at,o.updated AS offer_updated,CASE WHEN r.chosen=o.id THEN 1 ELSE 0 END AS selected FROM board_offers o JOIN board_requests r ON r.id=o.request_id WHERE o.maker=? ORDER BY r.created DESC',
      user,
    )
    const invitations = await rows(
      'SELECT i.request_id,p.public_id,r.owner=? AS outgoing FROM invitations i JOIN board_requests r ON r.id=i.request_id JOIN board_profiles p ON p.account=i.maker WHERE r.owner=? OR i.maker=?',
      user,
      user,
      user,
    )
    const events = await rows(
      'SELECT e.id,e.request_id,e.from_owner,e.kind,e.note,e.extra,e.seen,e.state,e.created,e.photo IS NOT NULL AS has_photo,p.public_id,p.name FROM board_events e JOIN board_requests r ON r.id=e.request_id JOIN board_profiles p ON p.account=e.peer WHERE r.owner=? OR e.peer=? ORDER BY e.created,e.rowid',
      user,
      user,
    )
    const rates = await sql('SELECT rates,version FROM board_rates WHERE account=?', user).first()
    const discussed = await rows(
      'SELECT DISTINCT ' +
        publicRequest +
        ' FROM board_requests r JOIN board_events e ON e.request_id=r.id WHERE e.peer=?',
      user,
    )
    return reply({
      invitations,
      discussed,
      events: events.map((e) => ({ ...e, extra: JSON.parse(e.extra) })),
      rates: rates ? JSON.parse(rates.rates) : {},
      rateVersion: rates?.version ?? null,
      mine: mine.map((r) => ({ ...r, offers: responses.filter((o) => o.request_id === r.id) })),
      available,
      sent,
      profile: profile ? { ...profile, skills: JSON.parse(profile.skills) } : null,
    })
  }
  if (request.method === 'GET' && path === '/photo') {
    const photo = await sql(
      'SELECT e.photo FROM board_events e JOIN board_requests r ON r.id=e.request_id WHERE e.id=? AND (r.owner=? OR e.peer=?)',
      new URL(request.url).searchParams.get('id'),
      user,
      user,
    ).first()
    if (!photo?.photo) return reply({ error: 'Фото недоступно' }, 404)
    return new Response(
      Uint8Array.from(atob(photo.photo), (c) => c.charCodeAt(0)),
      {
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    )
  }
  if (request.method !== 'POST') return reply({ error: 'Страница отсутствует' }, 404)
  if (request.headers.get('Origin') !== new URL(request.url).origin)
    return reply({ error: 'Недопустимый источник запроса' }, 403)
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    return reply({ error: 'Ожидается JSON' }, 415)
  const raw = await request.text()
  requireValue(
    raw.length <=
      (path === '/event'
        ? 700000
        : path === '/rates'
          ? 100000
          : ['/publish', '/invite'].includes(path)
            ? 350000
            : 16000),
    'Слишком большой запрос.',
  )
  let b
  try {
    b = JSON.parse(raw)
  } catch {
    throw new Problem(400, 'Ошибка данных.')
  }
  requireValue(b !== null && typeof b === 'object' && !Array.isArray(b), 'Ошибка данных.')
  if (path === '/rates') {
    requireValue(
      b.rates &&
        typeof b.rates === 'object' &&
        Object.keys(b.rates).length <= 700 &&
        Object.entries(b.rates).every(
          ([k, v]) => /^\d+:\d+$/.test(k) && Number.isSafeInteger(v) && v >= 0 && v <= 1e10,
        ),
      'Некорректные расценки.',
    )
    const guarded = Object.hasOwn(b, 'expectedVersion')
    const expected = b.expectedVersion
    requireValue(!guarded || expected === null || Number.isSafeInteger(expected) && expected > 0, 'Проверьте версию прайса.')
    await checkLimit('rates')
    const rates = Object.fromEntries(Object.keys(b.rates).sort().map(key => [key, b.rates[key]]))
    const saved = await sql(
      'INSERT INTO board_rates(account,rates) SELECT ?,? WHERE ? OR ?=0 OR EXISTS(SELECT 1 FROM board_rates WHERE account=?)' +
        ' ON CONFLICT(account) DO UPDATE SET rates=excluded.rates,version=board_rates.version+(board_rates.rates<>excluded.rates)' +
        ' WHERE ? OR board_rates.version=? OR board_rates.rates=excluded.rates RETURNING version',
      user,
      JSON.stringify(rates),
      guarded ? 0 : 1,
      expected ?? 0,
      user,
      guarded ? 0 : 1,
      expected ?? 0,
    ).first()
    if (!saved) throw new Problem(409, 'Прайс изменился на другом устройстве. Сверьте ставки перед сохранением.', 'rate_version_conflict')
    await spendLimit('rates')
    return reply({ ok: true, rateVersion: saved.version })
  } else if (path === '/review') {
    // Отзыв заказчика о работе выбранного исполнителя — после приёмки завершённой работы.
    const done = await sql(
      'SELECT id,chosen FROM board_requests WHERE id=? AND owner=? AND status=?',
      str(b.request, 80),
      user,
      'done',
    ).first()
    // Ошибки отзыва уходят с 400: requireValue другого статуса не даёт, кабинет показывает текст тостом.
    requireValue(done, 'Отзыв можно оставить после приёмки завершённой работы.')
    requireValue(Number.isSafeInteger(b.rating) && b.rating >= 1 && b.rating <= 10, 'Поставьте оценку от 1 до 10.')
    const text = str(b.text, 2000, false)
    requireValue(
      !(await sql('SELECT 1 AS ok FROM board_reviews WHERE request_id=?', done.id).first()),
      'Отзыв уже оставлен.',
    )
    const offer = await sql('SELECT maker FROM board_offers WHERE id=?', done.chosen).first()
    requireValue(offer, 'Исполнитель не найден.')
    await sql(
      'INSERT INTO board_reviews(id,request_id,master,rating,text) VALUES(?,?,?,?,?)',
      crypto.randomUUID(),
      done.id,
      offer.maker,
      b.rating,
      text,
    ).run()
    await sql(
      'INSERT INTO board_events(id,request_id,peer,from_owner,kind,note,extra) VALUES(?,?,?,?,?,?,?)',
      crypto.randomUUID(),
      done.id,
      offer.maker,
      1,
      'review',
      'Оценка ' + b.rating + ' из 10' + (text ? '. ' + text : ''),
      '{}',
    ).run()
  } else if (path === '/seen') {
    const r = str(b.request, 80)
    await sql(
      'UPDATE board_events SET seen=1 WHERE request_id=? AND ((from_owner=1 AND peer=?) OR (from_owner=0 AND EXISTS(SELECT 1 FROM board_requests WHERE id=? AND owner=?)))',
      r,
      user,
      r,
      user,
    ).run()
    // Only the first look counts: «не отвечает» отсчитывается от него.
    await sql(
      'UPDATE board_offers SET viewed=1, seen_at=CURRENT_TIMESTAMP WHERE request_id=? AND viewed=0 AND EXISTS(SELECT 1 FROM board_requests WHERE id=? AND owner=?)',
      r,
      r,
      user,
    ).run()
  } else if (path === '/event' || path === '/resolve' || path === '/clarify') {
    try {
      return await threadAction(path, b, user, sql)
    } catch (error) {
      if (error.message.includes('discussion-message-limit')) throw new Problem(429, 'До 20 сообщений в сутки.')
      if (error.message.includes('discussion-file-limit')) throw new Problem(429, 'До 120 файлов в сутки.')
      throw error
    }
  } else if (path === '/profile') {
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
    await checkLimit('profile')
    await sql(
      'INSERT INTO board_profiles(account,public_id,name,city,skills) VALUES(?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET name=excluded.name,city=excluded.city,skills=excluded.skills',
      user,
      crypto.randomUUID(),
      name,
      city,
      JSON.stringify(skills),
    ).run()
    await spendLimit('profile')
  } else if (path === '/publish' || path === '/invite') {
    const project = str(b.project, 80),
      job = str(b.job, 80),
      city = str(b.city, 70),
      title = str(b.title, 120),
      description = str(b.description, 1800)
    requireValue(Number.isInteger(b.trade) && b.trade >= 0 && b.trade < 107, 'Выберите вид работ.')
    const { measured, quantities } = measureRequest(b)
    const revision = b.planRevision
    requireValue(revision == null || typeof revision === 'object' && !Array.isArray(revision), 'Проверьте ревизию плана.')
    const planRevision = revision ? JSON.stringify({ id: str(revision.id, 80), title: str(revision.title, 250) }) : ''
    const duration = b.duration || null
    requireValue(
      duration === null || (Number.isInteger(duration) && duration >= 1 && duration <= 365),
      'Проверьте длительность.',
    )
    const privateMode = path === '/invite'
    if (privateMode) {
      const master = await sql(
        'SELECT account FROM board_profiles WHERE public_id=? AND account<>? AND city=? AND ? IN (SELECT value FROM json_each(skills))',
        str(b.target, 80),
        user,
        city,
        b.trade,
      ).first()
      requireValue(master, 'Исполнитель недоступен для этой работы.')
      const sub = await sql('SELECT tier FROM subscriptions WHERE owner=? AND until>CURRENT_TIMESTAMP', user).first()
      if (!sub) throw new Problem(402, 'Для прямого запроса необходим действующий тариф.')
    }
    await checkLimit('publish')
    // A second direct invitation to the same job reuses the open request, so only a plain
    // publication treats the conflict as an error.
    const result = await sql(
      'INSERT INTO board_requests(id,owner,project,job,city,trade,title,description,site_label,preferred,quantities,duration,district,private,measured,plan_revision,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING',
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
      JSON.stringify(quantities),
      duration,
      str(b.district || '', 100, false),
      privateMode ? 1 : 0,
      JSON.stringify(measured),
      planRevision,
    ).run()
    // The same job with different measurements keeps its own request; a repeat with the same
    // measurements is a duplicate.
    if (measured.length) {
      const active = await sql(
        "SELECT measured,quantities FROM board_requests WHERE owner=? AND project=? AND job=? AND status='open'",
        user,
        project,
        job,
      ).first()
      if (
        active &&
        result.meta.changes &&
        (active.measured !== JSON.stringify(measured) || active.quantities !== JSON.stringify(quantities))
      )
        throw new Problem(
          409,
          'У открытой заявки другой обмер. Чтобы отправить обновлённые объёмы, закройте поиск и создайте заявку заново.',
        )
    }
    if (!privateMode && !result.meta.changes) throw new Problem(409, 'Заявка на эту работу уже открыта.')
    await spendLimit('publish')
    if (privateMode) {
      const r = await sql(
        "SELECT * FROM board_requests WHERE owner=? AND project=? AND job=? AND status='open'",
        user,
        project,
        job,
      ).first()
      if (!r || r.trade !== b.trade || r.city !== city) throw new Problem(409, 'Текущая заявка недоступна.')
      const result = await sql(
        `INSERT OR IGNORE INTO invitations(request_id,maker) SELECT ?,p.account FROM board_profiles p JOIN subscriptions s ON s.owner=? AND s.until>CURRENT_TIMESTAMP WHERE p.public_id=? AND p.city=? AND ? IN (SELECT value FROM json_each(p.skills)) AND (EXISTS(SELECT 1 FROM invitations i JOIN board_requests q ON q.id=i.request_id WHERE q.owner=? AND q.project=? AND q.job=? AND i.maker=p.account) OR (SELECT count(DISTINCT i.maker) FROM invitations i JOIN board_requests q ON q.id=i.request_id WHERE q.owner=? AND q.project=? AND q.job=?) < CASE s.tier WHEN 0 THEN 1 WHEN 1 THEN 3 WHEN 2 THEN 5 ELSE 0 END)`,
        r.id,
        user,
        b.target,
        city,
        b.trade,
        user,
        project,
        job,
        user,
        project,
        job,
      ).run()
      if (
        !result.meta.changes &&
        !(await sql(
          'SELECT 1 FROM invitations i JOIN board_profiles p ON p.account=i.maker WHERE request_id=? AND p.public_id=?',
          r.id,
          b.target,
        ).first())
      )
        throw new Problem(409, 'Достигнут лимит прямых запросов для этой работы.')
    } else {
      await sql(
        "UPDATE board_requests SET private=0 WHERE owner=? AND project=? AND job=? AND status='open' AND private=1",
        user,
        project,
        job,
      ).run()
    }
  } else if (path === '/offer') {
    const rid = str(b.request, 80),
      start = date(b.start),
      end = date(b.end),
      note = str(b.note, 1800)
    requireValue(
      end >= start &&
        start >= new Date(Date.now() - 86400000).toISOString().slice(0, 10) &&
        Number.isSafeInteger(b.cents) &&
        (b.cents > 0 ||
          (b.cents === 0 && Array.isArray(b.estimate) && b.estimate.some((x) => x.status === 'measure'))) &&
        b.cents <= 9999999999900,
      'Проверьте сумму и сроки.',
    )
    await checkLimit('offer')
    const source = await sql('SELECT quantities FROM board_requests WHERE id=?', rid).first()
    const lines = checkEstimate(b.estimate || [], JSON.parse(source?.quantities || '[]'), b.cents)
    const result = await sql(
      "INSERT INTO board_offers(id,request_id,maker,name,cents,start,end,note,estimate,created,updated) SELECT ?,r.id,p.account,p.name,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP FROM board_requests r JOIN board_profiles p ON p.account=? WHERE r.id=? AND r.status='open' AND r.owner<>p.account AND r.city=p.city AND r.trade IN (SELECT value FROM json_each(p.skills)) AND (r.private=0 OR EXISTS(SELECT 1 FROM invitations WHERE request_id=r.id AND maker=p.account)) ON CONFLICT(request_id,maker) DO UPDATE SET name=excluded.name,cents=excluded.cents,start=excluded.start,end=excluded.end,note=excluded.note,estimate=excluded.estimate,viewed=0,seen_at='',updated=CURRENT_TIMESTAMP",
      crypto.randomUUID(),
      b.cents,
      start,
      end,
      note,
      JSON.stringify(lines),
      user,
      rid,
    ).run()
    if (!result.meta.changes) throw new Problem(409, 'Заявка закрыта или не соответствует вашему профилю.')
    await spendLimit('offer')
  } else if (path === '/accept') {
    const rid = str(b.request, 80),
      oid = str(b.offer, 80)
    const result = await sql(
      "UPDATE board_requests SET status='accepted',chosen=?,updated=CURRENT_TIMESTAMP WHERE id=? AND owner=? AND status='open' AND EXISTS (SELECT 1 FROM board_offers o WHERE o.id=? AND o.request_id=board_requests.id AND NOT EXISTS (SELECT 1 FROM json_each(o.estimate) WHERE json_extract(value,'$.status')='measure') AND NOT EXISTS (SELECT 1 FROM board_requests active JOIN board_offers booked ON active.chosen=booked.id WHERE active.status='accepted' AND booked.maker=o.maker AND booked.start<=o.end AND booked.end>=o.start))",
      oid,
      rid,
      user,
      oid,
    ).run()
    if (
      !result.meta.changes &&
      !(await sql('SELECT id FROM board_requests WHERE id=? AND owner=? AND chosen=?', rid, user, oid).first())
    )
      throw new Problem(409, 'Заявка уже закрыта или у мастера заняты выбранные даты.')
  } else if (path === '/close') {
    const result = await sql(
      "UPDATE board_requests SET status='closed',updated=CURRENT_TIMESTAMP WHERE owner=? AND id=? AND status='open'",
      user,
      str(b.request, 80),
    ).run()
    if (!result.meta.changes) throw new Problem(409, 'Заявка уже закрыта.')
  } else return reply({ error: 'Страница отсутствует' }, 404)
  return reply({ ok: true })
}
// Everything here is same-origin. Inline styles are needed because the cabinet builds markup as
// HTML strings; inline scripts are not used anywhere, so script-src stays strict.
const policy =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
// Images and the vendored Word library never change between deploys; pages and scripts must revalidate.
const immutable = (path) => /\.(jpe?g|png|webp|svg|ico|woff2?)$/i.test(path) || path.startsWith('/vendor/')
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/work/')) return workspace(request, env)
    if (path === '/api/board' || path.startsWith('/api/board/')) {
      try {
        return await board(request, env)
      } catch (e) {
        if (!e.status) console.error('board operation failed', e.message)
        const code = e instanceof Problem ? e.code : undefined
        return reply({ error: e.status ? e.message : 'Сервис заявок временно недоступен.', code }, e.status || 503)
      }
    }
    const file =
      FILES[path === '/' ? '/index.html' : path === '/workspace' || path === '/workspace/' ? '/workspace.html' : path]
    if (!Array.isArray(file)) return new Response('Not found', { status: 404 })
    return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(file[1]), (c) => c.charCodeAt(0)), {
      headers: {
        'Content-Type': file[0],
        'Cache-Control': immutable(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Content-Security-Policy': policy,
        'Referrer-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  },
}
function measureRequest(b) {
  requireValue(
    ['Квартира', 'Дом', 'Другое помещение'].includes(b.propertyType),
    'Укажите тип объекта и обновите обмеры.',
  )
  const names = b.rooms || [],
    input = b.measured || []
  requireValue(
    Array.isArray(names) && names.every((n) => typeof n === 'string') && Array.isArray(input) && input.length <= 200,
    'Проверьте список помещений.',
  )
  let measured
  try {
    measured = input.map(globalThis.repairGeometry.measuredRoom)
  } catch (e) {
    throw new Problem(400, e.message)
  }
  const included = new Set(measured.map((r) => r.name))
  requireValue(
    included.size === measured.length &&
      names.every((n) => included.has(n)) &&
      (!names.length || measured.every((r) => names.includes(r.name))),
    'Для каждой выбранной комнаты нужен отдельный обмер.',
  )
  if (b.propertyType === 'Квартира' || names.length)
    requireValue(measured.length > 0, 'Сначала заполните обмеры помещений.')
  if (!measured.length) return { measured, quantities: checkQuantities(b.quantities || []) }
  requireValue(b.confirmed === true, 'Подтвердите помещения и проёмы.')
  const overrides = b.volumeOverrides || {}
  const ops = [
    ...globalThis.repairOperations[b.trade],
    { label: 'Материалы по спецификации', unit: 'компл.' },
    { label: 'Доставка', unit: 'рейс' },
  ]
  const quantities = checkQuantities(
    ops.map((op, i) => ({
      label: op.label,
      unit: op.unit,
      qty:
        overrides[i] ??
        (op.basis
          ? globalThis.repairGeometry.rnd(measured.reduce((sum, r) => sum + r.metrics[op.basis], 0)) || null
          : null),
    })),
  )
  return { measured, quantities }
}
function checkQuantities(rows) {
  requireValue(Array.isArray(rows) && rows.length <= 32, 'Проверьте состав работ.')
  return rows.map((x) => {
    requireValue(x.qty === null || (Number.isFinite(x.qty) && x.qty > 0 && x.qty <= 1e8), 'Недопустимый объём.')
    return { label: str(x.label, 110), unit: str(x.unit, 18), qty: x.qty }
  })
}
function checkEstimate(lines, scope, price) {
  if (!scope.length && !lines.length) return []
  requireValue(Array.isArray(lines) && lines.length === scope.length, 'Проверьте позиции сметы.')
  let total = 0
  const clean = lines.map((x, i) => {
    const item = scope[i]
    requireValue(['included', 'excluded', 'measure'].includes(x.status), 'Проверьте статус позиции.')
    if (x.status !== 'included') return { ...item, status: x.status, rate: 0, sum: 0 }
    requireValue(
      Number.isFinite(x.qty) &&
        x.qty > 0 &&
        x.qty <= 1e8 &&
        (item.qty === null || x.qty === item.qty) &&
        Number.isSafeInteger(x.rate) &&
        x.rate >= 0 &&
        x.rate <= 1e10,
      'Проверьте объём и ставку.',
    )
    const sum = Math.round(x.qty * x.rate)
    total += sum
    return { ...item, qty: x.qty, status: x.status, rate: x.rate, sum }
  })
  requireValue(
    total === price && (total > 0 || clean.some((x) => x.status === 'measure')) && Number.isSafeInteger(total),
    'Итог сметы изменился.',
  )
  return clean
}
async function threadAction(path, b, user, sql) {
  const r = await sql('SELECT * FROM board_requests WHERE id=?', str(b.request, 80)).first()
  if (!r) throw new Problem(404, 'Заявка отсутствует.')
  const owner = r.owner === user
  if (path === '/clarify') {
    if (!owner || r.status !== 'open') throw new Problem(403, 'Недоступно.')
    const source = await sql(
      "SELECT note FROM board_events WHERE id=? AND request_id=? AND from_owner=1 AND kind='reply'",
      str(b.event, 80),
      r.id,
    ).first()
    if (!source) throw new Problem(404, 'Ответ отсутствует.')
    const addition = '\nУточнение: ' + source.note
    requireValue(r.description.length + addition.length <= 6000, 'Описание слишком длинное.')
    await sql(
      'UPDATE board_requests SET description=description||? WHERE id=? AND instr(description,?)=0',
      addition,
      r.id,
      addition,
    ).run()
    return reply({ ok: true })
  }
  if (path === '/resolve') {
    const ev = await sql('SELECT * FROM board_events WHERE id=? AND request_id=?', str(b.event, 80), r.id).first()
    // Завершённая мастером работа: «Принять работу» закрывает заявку, «Есть замечания» возвращает.
    if (owner && ev && ev.kind === 'done') {
      // Цену и сроки меняют до приёмки: пока есть открытые допработы, работу не принимают.
      if (b.approve)
        requireValue(
          !(await sql(
            "SELECT 1 AS ok FROM board_events WHERE request_id=? AND kind='change' AND state='open'",
            r.id,
          ).first()),
          'Сначала решите по предложенным допработам.',
        )
      const updated = await sql(
        "UPDATE board_events SET state=?,seen=0 WHERE id=? AND state='open'",
        b.approve ? 'approved' : 'declined',
        ev.id,
      ).run()
      if (!updated.meta.changes) throw new Problem(409, 'Решение уже принято.')
      if (b.approve) await sql("UPDATE board_requests SET status='done' WHERE id=? AND status='accepted'", r.id).run()
      return reply({ ok: true })
    }
    if (owner && ev && ['visit', 'pin'].includes(ev.kind)) {
      const updated = await sql(
        "UPDATE board_events SET state=?,seen=0 WHERE id=? AND state='open'",
        b.approve ? 'approved' : 'declined',
        ev.id,
      ).run()
      if (!updated.meta.changes) throw new Problem(409, 'Статус уже изменился.')
      return reply({ ok: true })
    }
    if (!owner || !ev || ev.kind !== 'change') throw new Problem(403, 'Недоступно.')
    const change = JSON.parse(ev.extra)
    if (b.approve) {
      // A SQLite trigger applies the approved revision in the same statement.
      const result = await sql(
        "UPDATE board_events SET state='approved',seen=0 WHERE id=? AND state='open' AND EXISTS(SELECT 1 FROM board_offers o WHERE o.id=? AND o.cents=? AND o.end=? AND NOT EXISTS(SELECT 1 FROM board_offers other JOIN board_requests rr ON rr.chosen=other.id WHERE other.id<>o.id AND other.maker=o.maker AND other.start<=? AND other.end>=o.start))",
        ev.id,
        r.chosen,
        change.base,
        change.baseEnd,
        change.end,
      ).run()
      if (!result.meta.changes) throw new Problem(409, 'Смета или занятость изменилась. Уточните предложение.')
    } else await sql("UPDATE board_events SET state='declined',seen=0 WHERE id=? AND state='open'", ev.id).run()
    return reply({ ok: true })
  }
  const profile = await sql(
    owner ? 'SELECT * FROM board_profiles WHERE public_id=?' : 'SELECT * FROM board_profiles WHERE account=?',
    owner ? str(b.peer, 80) : user,
  ).first()
  if (!profile) throw new Problem(403, 'Нужен профиль исполнителя.')
  const linked = await sql('SELECT * FROM board_offers WHERE maker=? AND request_id=?', profile.account, r.id).first()
  const selected = linked && linked.id === r.chosen
  const invited =
    !r.private || (await sql('SELECT 1 FROM invitations WHERE request_id=? AND maker=?', r.id, profile.account).first())
  const eligible =
    invited && r.status === 'open' && profile.city === r.city && JSON.parse(profile.skills).includes(r.trade)
  if (!eligible && !selected) throw new Problem(403, 'Заявка недоступна.')
  const kind = str(b.kind, 20),
    note = str(b.note, 1400),
    extra = {}
  if (['question', 'visit', 'range'].includes(kind)) requireValue(!owner && eligible, 'Заявка уже закрыта.')
  else if (kind === 'reply') {
    const started =
      linked || (await sql('SELECT id FROM board_events WHERE request_id=? AND peer=?', r.id, profile.account).first())
    requireValue(started, 'Сначала откройте обсуждение.')
  } else if (kind === 'change' || kind === 'pin' || kind === 'fix') {
    // Допработу предлагает и по замечанию отвечает исполнитель; заказчик создаёт замечания и решает по ним.
    requireValue(
      selected && (kind !== 'change' || !owner) && (kind !== 'fix' || !owner),
      'Действие доступно участникам назначенной работы.',
    )
    // После приёмки цену и сроки не пересматривают — нужна новая заявка.
    requireValue(kind !== 'change' || r.status !== 'done', 'Работа уже завершена. Опубликуйте новую заявку.')
  } else if (kind === 'done') {
    // Мастер сообщает о завершении; решение — за заказчиком.
    requireValue(selected && r.status === 'accepted', 'Завершить можно только принятую работу.')
  } else throw new Problem(400, 'Неизвестный тип сообщения.')
  const pinOperation = kind === 'pin' && b.map === 'actual' && b.operation != null
  let eventId
  // A retry can arrive after this very pin was stored or the plan was replaced.
  if (pinOperation) {
    requireValue(typeof b.operation === 'string' && /^[a-f0-9]{32}$/.test(b.operation), 'Откройте форму замечания заново.')
    const key = JSON.stringify(['plan-pin', r.id, profile.account, user, b.operation])
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
    eventId = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
    if (await sql('SELECT id FROM board_events WHERE id=?', eventId).first()) return reply({ ok: true, replayed: true })
  } else eventId = crypto.randomUUID()
  if (kind === 'visit') {
    extra.date = date(b.date)
    requireValue(Number.isSafeInteger(b.fee) && b.fee >= 0, 'Укажите стоимость замера.')
    extra.fee = b.fee
  }
  if (kind === 'range') {
    requireValue(
      Number.isSafeInteger(b.low) && Number.isSafeInteger(b.high) && b.low > 0 && b.high >= b.low,
      'Укажите диапазон цены.',
    )
    extra.low = b.low
    extra.high = b.high
  }
  if (kind === 'change') {
    requireValue(Number.isSafeInteger(b.delta) && b.delta > 0 && b.delta < 1e12, 'Проверьте доплату.')
    extra.base = linked.cents
    extra.delta = b.delta
    extra.baseEnd = linked.end
    extra.end = date(b.end)
    requireValue(extra.end >= linked.start, 'Проверьте дату окончания.')
  }
  if (kind === 'pin') {
    extra.room = str(b.room, 70)
    requireValue(
      [b.x, b.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      'Поставьте метку.',
    )
    extra.x = b.x
    extra.y = b.y
  }
  if (kind === 'fix') {
    extra.pin = str(b.pin, 80)
    requireValue(
      await sql(
        "SELECT id FROM board_events WHERE id=? AND request_id=? AND peer=? AND kind='pin'",
        extra.pin,
        r.id,
        profile.account,
      ).first(),
      'Метка не найдена.',
    )
  }
  if (kind === 'pin') {
    extra.map = b.map === 'actual' ? 'actual' : 'typical'
    if (extra.map === 'actual') {
      const issued = await sql(`SELECT blob, shared_offer, (SELECT COUNT(*) FROM request_plan_history WHERE request_id=?) AS previousCount
        FROM request_plans WHERE request_id=?`, r.id,r.id).first()
      requireValue(issued, 'Для заявки ещё не передан план.')
      if (issued.shared_offer !== r.chosen) throw new Problem(403, 'Доступ к плану закрыт.')
      extra.revisionKey = issued.blob.split('/').pop()
      extra.planNumber = issued.previousCount + 1
      if (b.revisionKey !== extra.revisionKey && (issued.previousCount || b.revisionKey))
        throw new Problem(pinOperation ? 409 : 400, 'План изменился. Выберите точку на новом плане.', 'plan_revision_changed')
    }
  }
  const files = b.files || []
  requireValue(
    Array.isArray(files) && files.length <= 6 && new Set(files).size === files.length,
    'Можно приложить до шести файлов.',
  )
  if (files.length) {
    const checked = (
      await sql(
        'SELECT id,name,mime FROM message_files WHERE owner=? AND peer=? AND request_id=? AND id IN (SELECT value FROM json_each(?))',
        user,
        profile.account,
        r.id,
        JSON.stringify(files),
      ).all()
    ).results
    requireValue(checked.length === files.length, 'Файлы недоступны.')
    extra.files = checked
  }
  const photo = b.photo || null
  if (photo) {
    requireValue(files.length < 6, 'Можно приложить до шести файлов.')
    requireValue(
      typeof photo === 'string' &&
        photo.startsWith('/9j/') &&
        /^[A-Za-z0-9+/=]+$/.test(photo) &&
        photo.length <= 650000,
      'Загрузите фотографию меньшего размера.',
    )
  }
  const onPlan = kind === 'pin' && extra.map === 'actual'
  const inserted = await sql(
    'INSERT INTO board_events(id,request_id,peer,from_owner,kind,note,extra,photo) SELECT ?,?,?,?,?,?,?,?' +
      (onPlan ? ` WHERE EXISTS (SELECT 1 FROM request_plans p JOIN board_requests r ON r.id=p.request_id
        WHERE p.request_id=? AND p.blob=? AND p.shared_offer=r.chosen AND r.chosen=?)` : '') +
      (pinOperation ? ' ON CONFLICT(id) DO NOTHING' : ''),
    eventId,
    r.id,
    profile.account,
    owner ? 1 : 0,
    kind,
    note,
    JSON.stringify(extra),
    photo,
    ...(onPlan ? [r.id,'plans/'+extra.revisionKey,r.chosen] : []),
  ).run()
  if (onPlan && !inserted.meta.changes) {
    if (pinOperation && await sql('SELECT id FROM board_events WHERE id=?', eventId).first())
      return reply({ ok: true, replayed: true })
    throw new Problem(409, 'План или доступ изменились. Откройте план заново.', 'plan_revision_changed')
  }
  return reply({ ok: true })
}
