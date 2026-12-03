const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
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
  requireValue(
    /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + 'T12:00Z').toISOString().slice(0, 10) === value,
    'Проверьте дату.',
  )
  return value
}
const publicRequest = 'r.id,r.city,r.trade,r.title,r.description,r.site_label,r.preferred,r.status,r.created'
async function board(request, env) {
  const user = request.headers.get('oai-authenticated-user-id')
  if (!user) return reply({ error: 'Войдите, чтобы работать с опубликованными заявками.' }, 401)
  const path = new URL(request.url).pathname.slice('/api/board'.length)
  const db = env.DB
  const sql = (q, ...args) => db.prepare(q).bind(...args)
  const rows = async (q, ...args) => (await sql(q, ...args).all()).results
  if (request.method === 'GET' && path === '') {
    const profile = await sql('SELECT public_id,name,city,skills FROM board_profiles WHERE account=?', user).first()
    const mine = await rows(
      'SELECT ' +
        publicRequest +
        ',r.project,r.job,r.chosen FROM board_requests r WHERE r.owner=? ORDER BY r.created DESC',
      user,
    )
    const responses = await rows(
      'SELECT o.id,o.request_id,o.name,o.cents,o.start,o.end,o.note,p.public_id FROM board_offers o JOIN board_profiles p ON p.account=o.maker JOIN board_requests r ON r.id=o.request_id WHERE r.owner=?',
      user,
    )
    const available = profile
      ? await rows(
          'SELECT ' +
            publicRequest +
            ' FROM board_requests r WHERE r.owner<>? AND r.status=? AND r.city=? AND r.trade IN (SELECT value FROM json_each(?)) ORDER BY r.created DESC',
          user,
          'open',
          profile.city,
          profile.skills,
        )
      : []
    const sent = await rows(
      'SELECT ' +
        publicRequest +
        ',o.id AS offer_id,o.cents,o.start,o.end,o.note,CASE WHEN r.chosen=o.id THEN 1 ELSE 0 END AS selected FROM board_offers o JOIN board_requests r ON r.id=o.request_id WHERE o.maker=? ORDER BY r.created DESC',
      user,
    )
    return reply({
      mine: mine.map((r) => ({ ...r, offers: responses.filter((o) => o.request_id === r.id) })),
      available,
      sent,
      profile: profile ? { ...profile, skills: JSON.parse(profile.skills) } : null,
    })
  }
  if (request.method !== 'POST') return reply({ error: 'Страница отсутствует' }, 404)
  if (request.headers.get('Origin') !== new URL(request.url).origin)
    return reply({ error: 'Недопустимый источник запроса' }, 403)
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
  if (path === '/profile') {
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
    await sql(
      'INSERT INTO board_profiles(account,public_id,name,city,skills) VALUES(?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET name=excluded.name,city=excluded.city,skills=excluded.skills',
      user,
      crypto.randomUUID(),
      name,
      city,
      JSON.stringify(skills),
    ).run()
  } else if (path === '/publish') {
    const project = str(b.project, 80),
      job = str(b.job, 80),
      city = str(b.city, 70),
      title = str(b.title, 120),
      description = str(b.description, 1800)
    requireValue(Number.isInteger(b.trade) && b.trade >= 0 && b.trade < 107, 'Выберите вид работ.')
    await sql(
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
    ).run()
  } else if (path === '/offer') {
    const rid = str(b.request, 80),
      start = date(b.start),
      end = date(b.end),
      note = str(b.note, 1800)
    requireValue(
      end >= start &&
        start >= new Date(Date.now() - 86400000).toISOString().slice(0, 10) &&
        Number.isSafeInteger(b.cents) &&
        b.cents > 0 &&
        b.cents <= 9999999999900,
      'Проверьте сумму и сроки.',
    )
    const result = await sql(
      "INSERT INTO board_offers(id,request_id,maker,name,cents,start,end,note) SELECT ?,r.id,p.account,p.name,?,?,?,? FROM board_requests r JOIN board_profiles p ON p.account=? WHERE r.id=? AND r.status='open' AND r.owner<>p.account AND r.city=p.city AND r.trade IN (SELECT value FROM json_each(p.skills)) ON CONFLICT(request_id,maker) DO UPDATE SET name=excluded.name,cents=excluded.cents,start=excluded.start,end=excluded.end,note=excluded.note",
      crypto.randomUUID(),
      b.cents,
      start,
      end,
      note,
      user,
      rid,
    ).run()
    if (!result.meta.changes) throw new Problem(409, 'Заявка закрыта или не соответствует вашему профилю.')
  } else if (path === '/accept') {
    const rid = str(b.request, 80),
      oid = str(b.offer, 80)
    const result = await sql(
      "UPDATE board_requests SET status='accepted',chosen=? WHERE id=? AND owner=? AND status='open' AND EXISTS (SELECT 1 FROM board_offers o WHERE o.id=? AND o.request_id=board_requests.id AND NOT EXISTS (SELECT 1 FROM board_requests active JOIN board_offers booked ON active.chosen=booked.id WHERE active.status='accepted' AND booked.maker=o.maker AND booked.start<=o.end AND booked.end>=o.start))",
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
      "UPDATE board_requests SET status='closed' WHERE owner=? AND id=? AND status='open'",
      user,
      str(b.request, 80),
    ).run()
    if (!result.meta.changes) throw new Problem(409, 'Заявка уже закрыта.')
  } else return reply({ error: 'Страница отсутствует' }, 404)
  return reply({ ok: true })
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
