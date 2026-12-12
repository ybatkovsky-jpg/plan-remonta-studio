function measuredScope(p, j) {
  const requested = j.rooms || [],
    available = projectMeasurements(p)
  const needs = p.type === 'Квартира' || requested.length > 0
  const missing = requested.filter((name) => !available.some((r) => r.name === name))
  if (missing.length) throw Error('Добавьте обмеры: ' + missing.join(', ') + '.')
  const selected = available.filter((r) => !requested.length || requested.includes(r.name))
  if (needs && !selected.length) throw Error('Добавьте комнаты, в которых будут выполняться работы.')
  return selected.map((r) => {
    if (r.source === 'apartment-plan') return measuredRoom(r)
    const base = {
      name: r.name,
      mode: r.mode,
      width: r.width,
      depth: r.depth,
      height: r.height,
      openings: r.openings || [],
    }
    if (r.mode === 'polygon') {
      if (r.reference?.length !== 2 || !r.points?.length) throw Error('Уточните масштаб комнаты ' + r.name + '.')
      const scale = r.known / length2d(...r.reference),
        origin = r.points[0]
      base.points = r.points.map((p) => ({ x: (p.x - origin.x) * scale, y: (p.y - origin.y) * scale }))
    }
    return measuredRoom(base)
  })
}
function scopePayload(p, j) {
  const measured = measuredScope(p, j)
  return { propertyType: p.type, measured, rooms: j.rooms || [], volumeOverrides: j.volumes || {} }
}
function issuedRequestScope(p) {
  const measured = new Map(), jobs = []
  for (const job of p.jobs) {
    let scope
    try { scope = scopePayload(p, job) } catch { continue }
    if (scope.measured.length > 200 || new Set(scope.measured.map(room => room.name)).size !== scope.measured.length) continue
    for (const room of scope.measured) measured.set(room.name, room)
    jobs.push({ id: job.id, trade: job.trade, rooms: scope.rooms, volumeOverrides: scope.volumeOverrides })
  }
  if (jobs.length) return structuredClone({ propertyType: p.type, measured: [...measured.values()], jobs })
}
function requestScopeFromAlbum(album, job) {
  const scope = album?.requestScope
  const saved = scope?.jobs.find(entry => entry.id === job.id && entry.trade === job.trade)
  if (!saved) return null
  return { propertyType: scope.propertyType, rooms: saved.rooms, volumeOverrides: saved.volumeOverrides,
    measured: scope.measured.filter(room => !saved.rooms.length || saved.rooms.includes(room.name)),
    planRevision: { id: album.id, title: album.title } }
}
const requestScopeField = '<div data-scope-version hidden><label>Источник объёмов<select name="scope"></select></label></div>'
function fillRequestScopePicker(select, p, job, value) {
  const choices = (p.issuedAlbums || []).filter(album => requestScopeFromAlbum(album, job))
  select.replaceChildren(new Option('Текущие обмеры', ''), ...choices.map(album => new Option(album.title, album.id)))
  select.value = choices.some(album => album.id === value) ? value : ''
  select.closest('[data-scope-version]').hidden = !choices.length
}
function selectedRequestScope(p, job, id) {
  return requestScopeFromAlbum((p.issuedAlbums || []).find(album => album.id === id), job)
}
const requestRevisionLabel = request => request.plan_revision ?
  '<p class="muted">Источник объёмов · ' + esc(JSON.parse(request.plan_revision).title) + '</p>' : ''
function requestQuantityList(rows) {
  const known = rows.filter(row => row.qty != null)
  return known.length ? '<details><summary>Опубликованные объёмы работ</summary><ul>' +
    known.map(row => '<li>' + esc(row.label) + ' · ' + row.qty.toLocaleString('ru-RU') + ' ' + esc(row.unit) + '</li>').join('') +
    '</ul></details>' : ''
}
function roomSchedule(rooms) {
  if (!rooms.length) return ''
  const number = (n) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
  return (
    '<details class="scope-rooms"><summary>Обмерный план · помещений: ' +
    rooms.length +
    '</summary>' +
    rooms
      .map((r) => {
        const points =
          r.mode === 'rectangle'
            ? [
                { x: 0, y: 0 },
                { x: r.width, y: 0 },
                { x: r.width, y: r.depth },
                { x: 0, y: r.depth },
              ]
            : r.points
        const xs = points.map((p) => p.x),
          ys = points.map((p) => p.y),
          left = Math.min(...xs),
          top = Math.min(...ys),
          width = Math.max(...xs) - left,
          height = Math.max(...ys) - top,
          pad = Math.max(width, height) * 0.06
        return (
          '<section><svg width="110" height="76" viewBox="' +
          [left - pad, top - pad, width + 2 * pad, height + 2 * pad].join(' ') +
          '" aria-label="Контур помещения"><polygon points="' +
          points.map((p) => p.x + ',' + p.y).join(' ') +
          '" fill="#d9e7da" stroke="#45634d" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><strong>' +
          esc(r.name) +
          '</strong><p>' +
          (r.mode === 'rectangle' ? number(r.width) + ' × ' + number(r.depth) + ' м · ' : '') +
          'высота ' +
          number(r.height) +
          ' м</p><p>Пол ' +
          number(r.metrics.floor) +
          ' м² · потолок ' +
          number(r.metrics.ceiling) +
          ' м² · стены за вычетом проёмов ' +
          number(r.metrics.walls) +
          ' м²</p><small>' +
          ((r.openings || [])
            .map(
              (o) =>
                (o.kind === 'door' ? 'Дверь' : 'Окно') +
                ' ' +
                number(o.w) +
                ' × ' +
                number(o.h) +
                ' м, ' +
                o.count +
                ' шт.',
            )
            .join(' · ') || 'Проёмы не указаны') +
          '</small></section>'
        )
      })
      .join('') +
    '</details>'
  )
}
function scopeReview(p, j, scope) {
  try {
    const rooms = scope ? scope.measured : measuredScope(p, j)
    return (
      roomSchedule(rooms) +
      (rooms.length
        ? '<label class="check">' +
          input('confirmRooms', 'type="checkbox" required') +
          'Проверены все комнаты этой работы, высоты, окна и двери</label>'
        : '')
    )
  } catch (e) {
    return '<p role="status">' + esc(e.message) + '</p>' + btn('Заполнить обмеры', 'data-request-edit')
  }
}
let resumeRequest = null
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-request-edit]')) {
    resumeRequest = dialog.returnToRequest
    measureList()
  }
  if (e.target.closest('[data-resume-request]') && resumeRequest) {
    const next = resumeRequest
    resumeRequest = null
    next()
  }
})
