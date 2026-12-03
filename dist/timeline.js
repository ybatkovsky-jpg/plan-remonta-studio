let timeStart = day(),
  timeSpan = 30,
  timeScope = 'project',
  timeRevision = 0
const dayMs = 86400000
function shiftDay(s, n) {
  return new Date(Date.parse(s + 'T12:00:00Z') + dayMs * n).toISOString().slice(0, 10)
}
const dayCount = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / dayMs) + 1
function requestWindowMatch(request, window, today) {
  const firstDay = window.start < today ? today : window.start
  const days = request.duration || 1
  if (firstDay > window.end || dayCount(firstDay, window.end) < days) return null
  const lastStart = shiftDay(window.end, 1 - days)
  if (!request.preferred) {
    if (request.created.slice(0, 10) < shiftDay(today, -29)) return null
    return { rank: 2, distance: 0, start: firstDay, end: request.duration ? shiftDay(firstDay, days - 1) : window.end }
  }
  const start = [firstDay, request.preferred, lastStart].sort()[1]
  const distance = Math.abs(dayCount(request.preferred, start) - 1)
  if (request.preferred < shiftDay(firstDay, -3) || request.preferred > shiftDay(window.end, 3)) return null
  return { rank: distance ? 1 : 0, distance, start, end: shiftDay(start, days - 1) }
}
function openRequestsForWindow(requests, window, today) {
  return requests
    .filter((r) => r.status === 'open')
    .map((r) => ({ request: r, match: requestWindowMatch(r, window, today) }))
    .filter((entry) => entry.match)
    .sort(
      (a, b) =>
        a.match.rank - b.match.rank ||
        a.match.distance - b.match.distance ||
        b.request.created.localeCompare(a.request.created),
    )
}
function bidDateSuggestion(request, offer, window, today) {
  if (offer) return { start: offer.start, end: offer.end }
  const match = window && requestWindowMatch(request, window, today)
  if (match) return match
  const start = request.preferred > today ? request.preferred : today
  return { start, end: shiftDay(start, (request.duration || 1) - 1) }
}
function offerDateLabel(request, offer) {
  if (!request.preferred || request.preferred === offer.start) return ''
  return Math.abs(dayCount(request.preferred, offer.start) - 1) <= 3
    ? 'Предлагает соседние даты'
    : 'Предлагает другую дату начала'
}
const intersects = (a, b, c, d) => a <= d && c <= b
function rangeAvailable(m, start, end, except) {
  if (end < start || start < day()) return false
  const periods = m.periods || [],
    free = periods.filter((x) => x.kind === 'free').sort((a, b) => a.start.localeCompare(b.start))
  if (periods.some((x) => x.kind === 'busy' && intersects(x.start, x.end, start, end))) return false
  if (free.length) {
    let cursor = start,
      covered = false
    for (const window of free) {
      if (window.end < cursor) continue
      if (window.start > cursor) break
      if (window.end >= end) {
        covered = true
        break
      }
      cursor = shiftDay(window.end, 1)
    }
    if (!covered) return false
  } else if (start < first(m)) return false
  if (
    state.projects.some((p) =>
      p.jobs.some(
        (j) => j.id !== except && j.provider === m.id && j.date && intersects(j.date, j.endDate || j.date, start, end),
      ),
    )
  )
    return false
  return !(m.id === state.user.id && market.sent.some((r) => r.selected && intersects(r.start, r.end, start, end)))
}
function timelineItems() {
  const customer = isCustomer(),
    p = project(),
    local = []
  for (const obj of state.projects) {
    if (customer && timeScope === 'project' && obj.id !== p?.id) continue
    for (const j of obj.jobs) {
      if (!j.date || (!customer && j.provider !== state.user.id)) continue
      local.push({
        ref: j.boardAccepted,
        title: jobLabel(j),
        sub: customer ? (who(j.provider)?.name || 'Исполнитель') + ' · ' + obj.name : obj.name + ' · ' + obj.city,
        start: j.date,
        end: j.endDate || j.date,
        project: obj.id,
        job: j.id,
      })
    }
  }
  if (customer) {
    for (const r of market.mine) {
      const b = r.offers.find((x) => x.id === r.chosen)
      if (!b || local.some((x) => x.ref === b.id) || (timeScope === 'project' && r.project !== p?.id)) continue
      local.push({ title: r.title, sub: b.name + ' · ' + r.site_label, start: b.start, end: b.end })
    }
  } else {
    for (const r of market.sent.filter((x) => x.selected))
      if (!local.some((x) => x.ref === r.offer_id))
        local.push({ title: r.title, sub: r.site_label + ' · ' + r.city, start: r.start, end: r.end })
  }
  return local.sort((a, b) => a.start.localeCompare(b.start))
}
function freeBands(items, profile, start, span) {
  const result = [],
    windows = profile?.periods || [],
    free = windows.filter((w) => w.kind === 'free')
  for (let i = 0; i < span; i++) {
    const d = shiftDay(start, i),
      booked = items.some((x) => x.start <= d && d <= x.end)
    const closed =
      profile &&
      (windows.some((w) => w.kind === 'busy' && w.start <= d && d <= w.end) ||
        (free.length ? !free.some((w) => w.start <= d && d <= w.end) : d < first(profile)))
    const kind = booked ? 'booked' : closed ? 'blocked' : 'free',
      last = result[result.length - 1]
    if (last?.kind === kind) last.end = d
    else result.push({ kind, start: d, end: d })
  }
  return result
}
function timelineMarkup() {
  const customer = isCustomer(),
    profile = customer ? null : state.providers.find((m) => m.id === state.user.id)
  const end = shiftDay(timeStart, timeSpan - 1),
    items = timelineItems().filter((x) => intersects(x.start, x.end, timeStart, end))
  const bands = freeBands(items, profile, timeStart, timeSpan),
    labels = { booked: 'Назначены работы', blocked: 'Недоступно', free: customer ? 'Без работ' : 'Свободно' }
  const place = (a, b) =>
    'grid-column:' + Math.max(1, dayCount(timeStart, a)) + ' / ' + (Math.min(timeSpan, dayCount(timeStart, b)) + 1)
  const marker = Array.from(
    { length: timeSpan },
    (_, i) =>
      '<small title="' + ruDate(shiftDay(timeStart, i)) + '">' + Number(shiftDay(timeStart, i).slice(-2)) + '</small>',
  ).join('')
  const rows = items
    .map(
      (x) =>
        '<div class="tl-row"><div class="tl-name"><b>' +
        esc(x.title) +
        '</b><small>' +
        esc(x.sub) +
        '</small></div><div class="tl-track"><span class="tl-bar booked" style="' +
        place(x.start, x.end) +
        '" title="' +
        ruDate(x.start) +
        ' — ' +
        ruDate(x.end) +
        '"></span></div></div>',
    )
    .join('')
  const freeWindows = bands.filter((x) => x.kind === 'free')
  return (
    '<div class="tl-controls">' +
    field(
      'Показать с',
      input('tlStart', 'id="tl-start" type="date" min="1900-01-01" max="9900-01-01" value="' + timeStart + '"'),
    ) +
    field(
      'Период',
      '<select id="tl-span">' +
        [14, 30, 60]
          .map((n) => '<option ' + (timeSpan === n ? 'selected' : '') + ' value="' + n + '">' + n + ' дней</option>')
          .join('') +
        '</select>',
    ) +
    (customer
      ? field(
          'Объекты',
          '<select id="tl-project"><option value="project">Текущий объект</option><option value="all" ' +
            (timeScope === 'all' ? 'selected' : '') +
            '>Все мои объекты</option></select>',
        )
      : '') +
    btn('Сегодня', 'data-tl="today"') +
    btn('Назад', 'data-tl="prev"') +
    btn('Вперёд', 'data-tl="next"') +
    '</div>' +
    '<section class="card"><div class="section-head"><h2>' +
    ruDate(timeStart) +
    ' — ' +
    ruDate(end) +
    '</h2></div><div class="tl-legend">' +
    Object.entries(labels)
      .filter(([k]) => !customer || k !== 'blocked')
      .map(([k, l]) => '<span><i class="' + k + '"></i>' + l + '</span>')
      .join('') +
    '</div><div class="tl-scroll"><div class="tl-grid" style="--span:' +
    timeSpan +
    ';min-width:' +
    Math.max(640, 180 + timeSpan * 20) +
    'px"><div class="tl-row"><div class="tl-name">Дни месяца</div><div class="tl-track">' +
    marker +
    '</div></div><div class="tl-row"><div class="tl-name">Общая занятость</div><div class="tl-track">' +
    bands
      .map(
        (x) =>
          '<span class="tl-bar ' +
          x.kind +
          '" style="' +
          place(x.start, x.end) +
          '" title="' +
          labels[x.kind] +
          ' · ' +
          dayCount(x.start, x.end) +
          ' дн."></span>',
      )
      .join('') +
    '</div></div>' +
    rows +
    '</div></div></section>' +
    '<div class="columns"><section class="card"><h2>' +
    (customer ? 'Промежутки без работ' : 'Свободные окна') +
    '</h2>' +
    (freeWindows
      .map(
        (w) =>
          '<p class="tl-line"><span>' +
          ruDate(w.start) +
          ' — ' +
          ruDate(w.end) +
          '</span><b>' +
          dayCount(w.start, w.end) +
          ' дн.</b>' +
          (!customer
            ? btn('Найти заявку', 'data-window-start="' + w.start + '" data-window-end="' + w.end + '"')
            : '') +
          '</p>',
      )
      .join('') || '<p class="empty">В выбранном периоде свободных дней нет.</p>') +
    '</section><section class="card"><h2>' +
    (customer ? 'Мастера и этапы' : 'Мои объекты') +
    '</h2>' +
    (items
      .map(
        (x) =>
          '<div class="tl-item"><b>' +
          esc(x.title) +
          '</b><small>' +
          esc(x.sub) +
          '</small><small>' +
          ruDate(x.start) +
          ' — ' +
          ruDate(x.end) +
          ' · ' +
          dayCount(x.start, x.end) +
          ' дн.</small></div>',
      )
      .join('') || '<p class="empty">В этом периоде назначений нет.</p>') +
    '</section></div>'
  )
}
async function loadTimeline() {
  const token = ++timeRevision
  content.innerHTML =
    title(
      isCustomer() ? 'Таймлайн ремонта' : 'Таймлайн исполнителя',
      isCustomer() ? esc(project()?.name || 'Объекты') : 'Работы на всех объектах и личная занятость',
    ) +
    '<div class="stack" id="timeline">' +
    timelineMarkup() +
    '</div><div class="muted" id="tl-status" aria-live="polite"></div>'
  const status = document.querySelector('#tl-status')
  try {
    const data = await boardApi()
    if (page !== 'schedule' || token !== timeRevision) return
    market = data
    applyMatches()
    document.querySelector('#timeline').innerHTML = timelineMarkup()
  } catch (e) {
    if (status.isConnected)
      status.innerHTML =
        e.status === 401
          ? 'Показан график из этого браузера. ' + signin
          : 'Показан сохранённый график. ' + boardError(e)
  }
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'tl-start') {
    if (!e.target.value || !e.target.validity.valid) return
    timeStart = e.target.value
  } else if (e.target.id === 'tl-span') timeSpan = Number(e.target.value)
  else if (e.target.id === 'tl-project') timeScope = e.target.value
  else return
  loadTimeline()
})
document.addEventListener('click', (e) => {
  const action = e.target.closest('[data-tl]')?.dataset.tl
  if (!action) return
  timeStart = action === 'today' ? day() : shiftDay(timeStart, action === 'prev' ? -timeSpan : timeSpan)
  loadTimeline()
})
