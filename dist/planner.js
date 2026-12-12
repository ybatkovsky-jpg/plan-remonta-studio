const maxPlannerCorners = 100
const maxPlannerFileSize = 10 * 1024 * 1024

function plannerSvg(parent, tag, attributes = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
  parent.append(node)
  return node
}

async function plannerUnderlay(file, choosePage) {
  const isPdf=file.type==='application/pdf' || /\.pdf$/i.test(file.name)
  const limit=isPdf?64*1024*1024:maxPlannerFileSize
  if(file.size>limit)throw Error('Выберите файл размером до '+(isPdf?64:10)+' МБ.')
  let pageNumber
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  if (isPdf) {
    const pdfjs = await import('./vendor/pdf.js')
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf-worker.js', location.href).href
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true })
    try {
      const pdf=await task.promise
      pageNumber=pdf.numPages===1?1:await choosePage(pdf)
      if(!pageNumber)return null
      const page = await pdf.getPage(pageNumber)
      const unit = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 2400 / Math.max(unit.width, unit.height) })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvasContext: context, viewport }).promise
    } finally {
      await task.destroy()
    }
  } else {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('Выберите JPG, PNG, WebP или PDF.')
    const bitmap = await createImageBitmap(file)
    try {
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    } finally {
      bitmap.close()
    }
  }
  return { data: canvas.toDataURL('image/jpeg', 0.85), ratio: canvas.width / canvas.height, ...(isPdf?{pageNumber}:{}) }
}

function plannerDocument(saved) {
  if (saved?.version === 3) {
    const plan = structuredClone(saved)
    plan.openings ||= []
    return plan
  }
  const rooms = structuredClone(saved?.version === 2 ? saved.rooms : saved?.points?.length ? [{
    id: uid(), name: saved.name, height: saved.height, points: saved.points, closed: saved.points.length >= 3,
  }] : [])
  const nodes = new Map()
  for (const room of rooms) {
    for (const point of room.points) {
      const key = point.x + ',' + point.y
      if (!nodes.has(key)) nodes.set(key, uid())
      point.node = nodes.get(key)
    }
  }
  return { version: 3, rooms, openings: [], underlay: saved?.underlay ? structuredClone(saved.underlay) : null }
}

function plannerSourceScale(plan){
  const image=plan.underlay
  if(!image)return plan.sourceScale
  if(!image.reference && !image.sizeCheck)return null
  return {
    ...(image.reference?{reference:image.reference.length}:{}),
    ...(image.sizeCheck?{expected:image.sizeCheck.expected,measured:image.sizeCheck.measured}:{}),
    ...(image.pageNumber?{page:image.pageNumber}:{}),
  }
}

function plannerScaleDifference(scale){
  return scale.expected==null?null:Math.round((scale.measured-scale.expected)*1000)
}

function plannerScaleText(scale){
  if(!scale)return ''
  const reference=scale.reference==null?'':'Опорный отрезок '+rnd(scale.reference)+' м.'
  const difference=plannerScaleDifference(scale)
  const check=difference==null?'':'Контроль по подписи '+rnd(scale.expected)+' м, по точкам '+
    rnd(scale.measured)+' м. Разница '+(difference>0?'+':'')+difference+' мм.'
  const page=scale.page==null?'':'Страница исходного PDF '+scale.page+'.'
  return [page,reference,check].filter(Boolean).join(' ')
}

function plannerWallKey(a, b) {
  return [a.node, b.node].sort().join('|')
}

// The stored node fixes the direction of the wall normal, even when the adjacent
// room traverses the same line backwards. Legacy walls straddle their reference line.
function wallCenterOffset(a, b, width, sides) {
  const origin = sides?.[plannerWallKey(a, b)]
  if (!origin) return 0
  return origin === a.node ? width / 2 : -width / 2
}

function wallPlacement(room, a, b, plan) {
  const key = plannerWallKey(a, b)
  if (!plan.wallWidths?.[key]) return 'outside'
  const offset = wallCenterOffset(a, b, 1, plan.wallSides) * plannerWinding(room.points)
  return offset === 0 ? 'center' : offset < 0 ? 'outside' : 'inside'
}

function wallTranslation(a, b, offset) {
  const ratio = offset / (length2d(a, b) || 1)
  return 'translate(' + (a.y - b.y) * ratio + ' ' + (b.x - a.x) * ratio + ')'
}

// Intersect the inward faces of consecutive walls. A thickness change on a
// straight run adds a return between the two parallel faces.
function plannerWallCorners(room, widths = {}, sides, outer = false) {
  const ring = room.points
  if (!ring.some((a, i) => widths[plannerWallKey(a, ring[(i + 1) % ring.length])])) return ring.map(p => [p])
  const side = plannerWinding(ring)
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]
    const len = length2d(a, b)
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len
    const width = (widths[plannerWallKey(a, b)] || 0) / 1000
    const shift = (outer ? -1 : 1) * side * width / 2 + wallCenterOffset(a, b, width, sides)
    return { dx, dy, x: -dy * shift, y: dx * shift }
  })
  const corners = ring.map((p, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length], next = edges[i]
    const a = { x: p.x + prev.x, y: p.y + prev.y }
    const b = { x: p.x + next.x, y: p.y + next.y }
    const cross = prev.dx * next.dy - prev.dy * next.dx
    if (Math.abs(cross) < 1e-8) return length2d(a, b) < 1e-8 ? [a] : [a, b]
    const t = ((b.x - a.x) * next.dy - (b.y - a.y) * next.dx) / cross
    // Стык почти прямой стены, где меняется толщина: грани пересекаются далеко за пределами
    // соседних стен, и контур «исчезал», хотя толстая стена просто заканчивается у стыка —
    // так же, как на строго прямом участке выше.
    if (prev.dx * next.dx + prev.dy * next.dy > 0.866) {
      const along = ((a.y - b.y) * prev.dx - (a.x - b.x) * prev.dy) / cross
      if (Math.abs(t) > length2d(ring[(i + edges.length - 1) % edges.length], p) + 0.001 ||
          Math.abs(along) > length2d(p, ring[(i + 1) % ring.length]) + 0.001) {
        return length2d(a, b) < 1e-8 ? [a] : [a, b]
      }
    }
    return [{ x: a.x + t * prev.dx, y: a.y + t * prev.dy }]
  })
  if (outer) return corners
  for (const [i, edge] of edges.entries()) {
    const a = corners[i].at(-1), b = corners[(i + 1) % corners.length][0]
    if ((b.x - a.x) * edge.dx + (b.y - a.y) * edge.dy < 0.001) {
      const from = ring[i], to = ring[(i + 1) % ring.length]
      throw plannerShortWall(room, i, length2d(from, to))
    }
  }
  return corners
}

function plannerWallBands(room, plan) {
  const inside = plannerWallCorners(room, plan.wallWidths, plan.wallSides)
  const outside = plannerWallCorners(room, plan.wallWidths, plan.wallSides, true)
  return room.points.map((a, i) => {
    const next = (i + 1) % room.points.length
    const points = [inside[i].at(-1), inside[next][0], outside[next][0], outside[i].at(-1)]
    return points.map(point => point.x + ',' + point.y).join(' ')
  })
}

// Контур схлопывается вдоль стены, которая короче отступов соседних стен на её концах. Сообщение
// называет эту стену: «контур исчезает» не объясняло, какая стена мешает.
function plannerWallLabel(room, index) {
  return 'стена между углами ' + (index + 1) + ' и ' + ((index + 1) % room.points.length + 1) +
    (room.name ? ' в комнате «' + room.name + '»' : '')
}

function plannerMetres(length) {
  return String(Math.round(length * 100) / 100).replace('.', ',')
}

function plannerShortWall(room, index, length) {
  const text = 'Толщина не помещается: ' + plannerWallLabel(room, index) + ' длиной ' + plannerMetres(length) + ' м.'
  return Object.assign(Error(text), { plannerWall: { room, index, length } })
}

// Сообщение после неудачной толщины: какая стена мешает, какой предел и что делать. Стена короче
// полуметра чаще всего — случайный угол, остальным хватает меньшей толщины.
function plannerWidthFailure(wall, wanted, edited, limit) {
  const own = edited.room === wall.room && edited.index === wall.index
  return 'Толщина ' + wanted + ' мм не помещается: ' + plannerWallLabel(wall.room, wall.index) +
    ' длиной всего ' + plannerMetres(wall.length) + ' м.' +
    (limit > 0 ? ' Для ' + (own ? 'неё' : 'выбранной стены') + ' не больше ' + limit + ' мм.' : '') +
    (wall.length < 0.5
      ? ' Если один из углов ' + (wall.index + 1) + ' и ' + ((wall.index + 1) % wall.room.points.length + 1) +
        ' поставлен случайно — выберите его и нажмите «Удалить точку».'
      : ' Уменьшите толщину.')
}

// Наибольшая толщина стены, при которой внутренние контуры всех комнат ещё существуют.
function plannerWallWidthLimit(rooms, widths, key, wanted, sides) {
  const fits = (value) => {
    try {
      for (const room of rooms) plannerWallCorners(room, { ...widths, [key]: value }, sides)
    } catch {
      return false
    }
    return true
  }
  if (fits(wanted)) return wanted
  let low = 0
  for (let high = wanted - 1; low < high; ) {
    const middle = Math.ceil((low + high) / 2)
    if (fits(middle)) low = middle
    else high = middle - 1
  }
  return low
}

// Самая короткая стена комнаты, если она коротка настолько, что похожа на случайный угол.
function plannerShortWallNote(room) {
  let shortest = null
  for (const [index, from] of room.points.entries()) {
    const to = room.points[(index + 1) % room.points.length]
    const length = length2d(from, to)
    if (!shortest || length < shortest.length) shortest = { index, length }
  }
  if (!shortest || shortest.length >= 0.3) return ''
  return (
    'Стена между углами ' + (shortest.index + 1) + ' и ' + ((shortest.index + 1) % room.points.length + 1) +
    ' длиной всего ' + plannerMetres(shortest.length) +
    ' м. Если один из этих углов поставлен случайно — выберите его и нажмите «Удалить точку».'
  )
}

function plannerInsidePoints(room, widths, sides) {
  return plannerWallCorners(room, widths, sides).flat()
}

function plannerCheckRoomOverlap(plan, changed = null) {
  const rooms = plan.rooms.filter(room => room.closed).map(room => {
    const points = plannerInsidePoints(room,plan.wallWidths,plan.wallSides)
    return {room,points, bounds:['x','y'].map(axis => {
      const coords = points.map(p=>p[axis])
      return [Math.min(...coords),Math.max(...coords)]
    })}
  })
  for (const [i,a] of rooms.entries()) for (const b of rooms.slice(i+1)) {
    if (changed && !changed.has(a.room.id) && !changed.has(b.room.id)) continue
    if (a.bounds.some(([min,max],axis) => max <= b.bounds[axis][0]+1e-8 || b.bounds[axis][1] <= min+1e-8)) continue
    if (polygonsOverlap(a.points,b.points)) {
      throw Error('Помещения «'+a.room.name+'» и «'+b.room.name+'» перекрываются. Разведите их внутренние границы.')
    }
  }
}

function plannerRoomFaces(room, widths, sides) {
  const corners = plannerWallCorners(room, widths, sides)
  return room.points.map((a, i) => {
    const next = (i + 1) % corners.length
    const start = corners[i].at(-1), end = corners[next][0]
    return { key: plannerWallKey(a, room.points[next]), start, end,
      length: length2d(start, end), cornerReturn: length2d(corners[i][0], start) }
  })
}

// Clip each existing edge against the open rectangle in wall-local coordinates.
// Contact along a boundary is allowed, including the shared wall itself.
function plannerRectangleOverlap(ring, width, depth) {
  const eps = 1e-8
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length]
    let low = 0, high = 1
    for (const [axis, limit] of [['x', width], ['y', depth]]) {
      const delta = b[axis] - a[axis]
      if (Math.abs(delta) < eps) {
        if (a[axis] <= eps || a[axis] >= limit - eps) return false
        continue
      }
      const first = (eps - a[axis]) / delta, last = (limit - eps - a[axis]) / delta
      low = Math.max(low, Math.min(first, last))
      high = Math.min(high, Math.max(first, last))
    }
    return low < high
  }) || sheetPointInside({ x: width / 2, y: depth / 2 }, ring)
}

function plannerNeighborPoints(plan, room, index, depth, newId) {
  if (!Number.isFinite(depth) || depth < 0.02 || depth > 100) throw Error('Введите глубину комнаты от 0,02 до 100 м.')
  const a = room.points[index], b = room.points[(index + 1) % room.points.length]
  const width = length2d(a, b), side = plannerWinding(room.points)
  const dx = (b.x - a.x) / width, dy = (b.y - a.y) / width
  const nx = dy * side, ny = -dx * side
  const thickness = (plan.wallWidths?.[plannerWallKey(a, b)] || 0) / 1000
  const span = depth + thickness / 2 - side * wallCenterOffset(a, b, thickness, plan.wallSides)
  for (const other of plan.rooms.filter(entry => entry.closed)) {
    if (other !== room && plannerSharesWall(other, a, b)) throw Error('У этой стены уже есть соседняя комната.')
    const local = other.points.map(p => ({
      x: (p.x - a.x) * dx + (p.y - a.y) * dy,
      y: (p.x - a.x) * nx + (p.y - a.y) * ny,
    }))
    if (plannerRectangleOverlap(local, width, span)) throw Error('Новая комната пересекает помещение «' + other.name + '». Уменьшите глубину или разделите стену.')
  }
  const far = p => ({ node: newId(), x: p.x + nx * span, y: p.y + ny * span })
  return [{ ...b }, { ...a }, far(a), far(b)]
}

function splitPlannerWall(plan, a, b, distance, node) {
  const length = length2d(a, b)
  if (!Number.isFinite(distance) || distance < 0.02 || length - distance < 0.02 - 1e-8) {
    throw Error('Оставьте не менее 20 мм от каждого конца стены.')
  }
  const key = plannerWallKey(a, b)
  const point = { node, x: a.x + (b.x - a.x) * distance / length, y: a.y + (b.y - a.y) * distance / length }
  const wallSides = { ...plan.wallSides }
  if (wallSides[key]) {
    const forward = wallSides[key] === a.node
    wallSides[plannerWallKey(a, point)] = forward ? a.node : node
    wallSides[plannerWallKey(point, b)] = forward ? node : b.node
    delete wallSides[key]
  }
  const wallWidths = { ...plan.wallWidths }
  if (Object.hasOwn(wallWidths, key)) {
    wallWidths[plannerWallKey(a, point)] = wallWidths[key]
    wallWidths[plannerWallKey(point, b)] = wallWidths[key]
    delete wallWidths[key]
  }
  const rooms = plan.rooms.map(room => {
    if (!plannerSharesWall(room, a, b)) return room
    if (room.points.length >= maxPlannerCorners) throw Error('Достигнут предел числа углов в комнате «' + room.name + '».')
    const points = [...room.points]
    const index = points.findIndex((p, i) => plannerWallKey(p, points[(i + 1) % points.length]) === key)
    points.splice(index + 1, 0, { ...point })
    const updated = { ...room, points }
    polygonStats(plannerInsidePoints(updated, wallWidths, wallSides), 1)
    return updated
  })
  function reanchor(item, span) {
    if (!item.to || [item.from, item.to].sort().join('|') !== key) return item
    const cut = item.from === a.node ? distance : length - distance
    if (item.offset + span <= cut + 1e-8) return { ...item, to: node }
    if (item.offset < cut - 1e-8) throw Error('Точка попадает в проём. Выберите место за его краем.')
    return { ...item, from: node, offset: Math.max(0, item.offset - cut) }
  }
  const openings = plan.openings.map(o => reanchor(o, o.w))
  plannerCheckOpenings(rooms, openings, { wallWidths, wallSides })
  const fixtures = (plan.fixtures || []).map(f => reanchor(f, 0))
  return { ...plan, rooms, openings, fixtures, wallWidths, wallSides }
}

function mergePlannerWall(plan, room, index) {
  if (!room.closed || room.points.length < 4) return null
  const p = room.points[index]
  const a = room.points[(index + room.points.length - 1) % room.points.length]
  const b = room.points[(index + 1) % room.points.length]
  const left = length2d(a,p), right = length2d(p,b)
  const span=length2d(a,b)
  const deviation=Math.abs((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x))/span
  if (!span || deviation>1e-8 || Math.abs(span-left-right)>1e-8) return null
  const ap = plannerWallKey(a,p), pb = plannerWallKey(p,b), ab = plannerWallKey(a,b)
  const leftWidth = plan.wallWidths?.[ap] || 0, rightWidth = plan.wallWidths?.[pb] || 0
  const sideA = plan.wallSides?.[ap], sideB = plan.wallSides?.[pb]
  if (leftWidth !== rightWidth || (leftWidth && (Boolean(sideA) !== Boolean(sideB) ||
      (sideA && (sideA === a.node) !== (sideB === p.node))))){
    throw Error('У участков разная толщина или сторона привязки. Задайте одинаковые свойства перед объединением.')
  }
  const changed = new Set()
  const rooms = plan.rooms.map(entry=>{
    const j = entry.points.findIndex(point=>point.node===p.node)
    if (j < 0) {
      if (plannerSharesWall(entry,a,b)) throw Error('На этом месте уже есть другая стена.')
      return entry
    }
    const previous = entry.points[(j + entry.points.length - 1) % entry.points.length]
    const next = entry.points[(j + 1) % entry.points.length]
    if (!entry.closed || entry.points.length < 4 || plannerWallKey(previous,next) !== ab)
      throw Error('К этой точке примыкает другая стена. Измените примыкание перед удалением точки.')
    changed.add(entry.id)
    return {...entry,points:entry.points.filter(point=>point.node!==p.node)}
  })
  const wallWidths = {...plan.wallWidths}, wallSides = {...plan.wallSides}
  delete wallWidths[ap]; delete wallWidths[pb]; delete wallSides[ap]; delete wallSides[pb]
  delete wallWidths[ab]; delete wallSides[ab]
  if(leftWidth)wallWidths[ab]=leftWidth
  if(leftWidth && sideA)wallSides[ab]=sideA===a.node?a.node:b.node
  const reanchorXY=item=>({...item,from:a.node,dx:item.dx+p.x-a.x,dy:item.dy+p.y-a.y})
  function reanchor(item){
    if (!item.to) return item.from===p.node && changed.has(item.room) ? reanchorXY(item) : item
    const key=[item.from,item.to].sort().join('|')
    if (key!==ap && key!==pb) return item
    const forward=item.from===a.node || (item.from===p.node && item.to===b.node)
    return {...item,from:forward?a.node:b.node,to:forward?b.node:a.node,
      offset:item.offset+(item.from===p.node?(forward?left:right):0)}
  }
  const next = {...plan,rooms,wallWidths,wallSides,openings:plan.openings.map(reanchor)}
  if(plan.fixtures)next.fixtures=plan.fixtures.map(reanchor)
  if(plan.materials)next.materials=plan.materials.map(item=>{
    if(item.areaBox?.from!==p.node || !changed.has(item.room))return item
    return {...item,areaBox:reanchorXY(item.areaBox)}
  })
  for(const entry of rooms)if(changed.has(entry.id))polygonStats(plannerInsidePoints(entry,wallWidths,wallSides),1)
  plannerCheckOpenings(rooms,next.openings,next)
  plannerCheckRoomOverlap(next,changed)
  return next
}

function plannerMoveNodes(rooms, changes) {
  return rooms.map((room) => {
    if (!room.points.some((point) => changes.has(point.node))) return room
    return { ...room, points: room.points.map((point) => changes.has(point.node)
      ? { ...point, ...changes.get(point.node) } : point) }
  })
}

function plannerWinding(points) {
  return Math.sign(points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length]
    return sum + point.x * next.y - next.x * point.y
  }, 0))
}

function plannerSharesWall(room, start, end) {
  return room.closed && room.points.some((point, index) => {
    const next = room.points[(index + 1) % room.points.length]
    return (point.node === start.node && next.node === end.node) ||
      (point.node === end.node && next.node === start.node)
  })
}

function plannerWallRooms(rooms, opening) {
  return rooms.filter((room) => plannerSharesWall(room, { node: opening.from }, { node: opening.to }))
}

function plannerOpeningRoomSide(room, from, to) {
  const forward=(from+1)%room.points.length===to
  return plannerWinding(room.points)*(forward?1:-1)
}

function plannerDoorPath(door) {
  const y=door.w*plannerDoorSide(door)
  const fromEnd=door.hinge==='to'
  const hinge=fromEnd?door.w:0, latch=fromEnd?0:door.w
  const clockwise=(y>0)===fromEnd?1:0
  return 'M'+hinge+' 0 V'+y+' A'+door.w+' '+door.w+' 0 0 '+clockwise+' '+latch+' 0'
}
function plannerDoorSide(door) {
  return door.inside*door.swing
}

function plannerOpeningInterval(other, opening, length) {
  if (other.from === opening.from && other.to === opening.to) return [other.offset, other.offset + other.w]
  if (other.from === opening.to && other.to === opening.from) return [length - other.offset - other.w, length - other.offset]
  return null
}

// Coordinates along the opening's stored direction, including reversed room traversal.
function plannerFaceInterval(face, a, b) {
  const length = length2d(a, b)
  const along = p => ((p.x-a.x)*(b.x-a.x) + (p.y-a.y)*(b.y-a.y)) / length
  const start = Math.min(along(face.start), along(face.end))
  return { start, end: start + face.length }
}

function plannerOpeningBounds(layout, attached, from, to, cache = new Map()) {
  const key = plannerWallKey(from, to)
  const faces = attached.map(room => {
    if (!cache.has(room)) cache.set(room, plannerRoomFaces(room, layout.wallWidths, layout.wallSides))
    const face = cache.get(room).find(f => f.key === key)
    return { room, ...plannerFaceInterval(face, from, to) }
  })
  return { faces, start: Math.max(0, ...faces.map(f => f.start)), end: Math.min(length2d(from, to), ...faces.map(f => f.end)) }
}

function plannerFreeOpening(bounds, occupied, width) {
  let start = bounds.start
  for (const [next, end] of [...occupied, [bounds.end, bounds.end]]) {
    const last = Math.min(next, bounds.end) - width
    if (last >= start - 1e-8) return Math.max(start, Math.min(start + 0.15, last))
    start = Math.max(start, end)
  }
  return null
}

function plannerCheckOpenings(rooms, openings, layout, editedId) {
  const cache = new Map()
  for (const [index, opening] of openings.entries()) {
    const attached = plannerWallRooms(rooms, opening)
    if (!attached.length) throw Error('Проём потерял стену. Сначала удалите проём.')
    const from = attached[0].points.find((point) => point.node === opening.from)
    const to = attached[0].points.find((point) => point.node === opening.to)
    const length = length2d(from, to)
    const { w, h, offset } = opening
    if (![w, h, offset].every(Number.isFinite) || w < 0.1 || h < 0.1 || offset < 0) {
      throw Error('Укажите ширину и высоту от 0,1 м и отступ от начала стены.')
    }
    if (offset + w > length + 0.00001) throw Error('Проём не помещается на стене. Измените отступ или ширину.')
    if (layout && (editedId === undefined || editedId === opening.id)) {
      const { faces } = plannerOpeningBounds(layout, attached, from, to, cache)
      for (const face of faces) {
        const overlap = Math.max(face.start - offset, offset + w - face.end)
        if (overlap > 1e-8) {
          const kind = opening.kind === 'door' ? 'Дверь' : 'Окно'
          throw Error(kind + ' П' + (index + 1) + ' выходит за внутренний угол комнаты «' + face.room.name +
            '» на ' + Math.ceil(overlap * 1000 - 1e-6) + ' мм. Измените отступ или ширину проёма.')
        }
      }
    }
    const sill = opening.kind === 'window' ? opening.sill ?? 0 : 0
    if (!Number.isFinite(sill) || sill < 0) throw Error('Проверьте высоту подоконника.')
    if (attached.some((room) => h + sill > room.height + 0.00001)) throw Error('Высота проёма превышает высоту комнаты.')
    for (const other of openings.slice(0, index)) {
      const interval = plannerOpeningInterval(other, opening, length)
      if (interval && Math.min(interval[1], offset + w) - Math.max(interval[0], offset) > 0.00001) {
        throw Error('Проёмы на стене пересекаются.')
      }
    }
  }
}

function readPlanVariants(project) {
  const images = [project.apartmentPlan?.underlay?.data, ...(project.planVariantImages || [])]
  return (project.planVariants || []).map((item) => {
    const plan = plannerDocument(item.plan)
    if (plan.underlay) plan.underlay.data = images[item.imageIndex]
    return { id: item.id, name: item.name, plan }
  })
}

function savePlanVariants(project, current, others) {
  const images = [current.plan.underlay?.data]
  const variants = others.map((item) => {
    const plan = { ...item.plan }
    let imageIndex = null
    if (plan.underlay) {
      const { data, ...placement } = plan.underlay
      imageIndex = images.indexOf(data)
      if (imageIndex < 0) imageIndex = images.push(data) - 1
      plan.underlay = placement
    }
    return { id: item.id, name: item.name, plan, imageIndex }
  })
  const survey = [current, ...others].find(v => v.id === 'base')
  if (!project.surveyPlan && others.length && survey?.plan.rooms.some(r => r.closed)) {
    project.surveyPlan = compactSheetPlan(survey.plan)
  }
  Object.assign(project, {
    apartmentPlan: current.plan, planVariantId: current.id, planVariantName: current.name,
    planVariants: variants, planVariantImages: images.slice(1),
  })
}

function openApartmentPlanner() {
  const active = project()
  if (!active) return
  let draft = plannerDocument(active.apartmentPlan)
  let variantId = active.planVariantId || 'base'
  let variantName = active.planVariantName || 'Исходный план'
  const alternatives = readPlanVariants(active)
  const actions = []
  let activeRoom = draft.rooms[0]?.id
  let selected = null
  let selectedWall = null
  let selectedOpening = null
  let calibration = null
  let drag = null
  let loading = false
  let hideUnderlay = false

  show('План квартиры',
    '<section class="apartment-planner">' +
    '<div data-recovery hidden><strong>Незавершённые планы на этом устройстве</strong></div>' +
    '<input name="planner-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden>' +
    '<div class="planner-start" data-plan-start hidden><h3>С чего начнём?</h3>' +
    '<p>Загрузите план, чтобы обвести комнаты поверх него. Если плана нет, начните с пустого листа.</p>' +
    '<div class="planner-start-actions"><button type="button" class="button primary" data-upload>Загрузить план</button>' +
    '<button type="button" class="button" data-start-blank>Начать с пустого листа</button></div>' +
    '<small>JPG, PNG, WebP или страница из PDF-альбома</small></div>' +
    '<section data-pdf-picker hidden><h3>Выберите страницу PDF</h3><label>Страница <select data-pdf-page></select></label>' +
    '<div><canvas data-page-preview style="max-width:100%;height:auto" aria-label="Предпросмотр страницы"></canvas></div>' +
    '<button type="button" class="button primary" data-page-ok>Использовать эту страницу</button> ' +
    '<button type="button" class="button" data-page-cancel>Отмена</button></section>' +
    '<div class="planner-step" data-plan-step hidden><div class="planner-step-copy">' +
    '<h3 data-plan-title></h3><p id="planner-hint" data-plan-hint></p></div>' +
    '<div class="planner-step-actions">' +
    '<button type="button" class="button primary" data-add-room>Добавить комнату</button>' +
    '<label data-wall-length-field hidden>Длина по контуру, м<input name="wall-length" type="number" step="any" min="0.02"></label>' +
    '<label data-wall-anchor-field hidden>Неподвижный конец<select name="wall-anchor"><option value="start"></option><option value="end"></option></select></label>' +
    '<button type="button" class="button" data-apply-length hidden>Применить длину</button>' +
    '<label data-wall-width-field hidden>Толщина, мм<input name="wall-width" type="number" step="1" min="0" max="2000"></label>' +
    '<label data-wall-side-field hidden>От контура комнаты<select name="wall-side">' +
    '<option value="outside">Наружу</option><option value="center">По центру</option><option value="inside">Внутрь</option></select></label>' +
    '<button type="button" class="button primary" data-apply-width hidden>Применить толщину</button>' +
    '<label data-split-field hidden><span></span><input name="split-mm" type="number" min="20" step="any" disabled></label>' +
    '<button type="button" class="button" data-split-wall hidden>Разделить стену</button>' +
    '<button type="button" class="button" data-new-opening="door" hidden>Добавить дверь</button>' +
    '<button type="button" class="button" data-new-opening="window" hidden>Добавить окно</button>' +
    '<button type="button" class="button" data-done-opening hidden>К комнате</button>' +
    '<button type="button" class="button primary" data-close-room>Замкнуть комнату</button>' +
    '<button type="button" class="button primary" data-start-scale>Задать масштаб</button>' +
    '<label data-distance-field hidden>Длина А–Б, м<input name="planner-distance" type="number" min="0.05" max="100" step="any" placeholder="Например, 4" disabled></label>' +
    '<button type="button" class="button primary" data-apply-scale hidden>Применить масштаб</button>' +
    '<button type="button" class="button" data-cancel-scale hidden>Отмена</button></div></div>' +
    '<details data-variants hidden><summary>Варианты планировки</summary><div class="planner-variant-controls">' +
    '<label>Текущий вариант<select data-variant-list></select></label>' +
    '<label>Название варианта<input data-variant-name maxlength="60"></label>' +
    '<button class="button" type="button" data-variant-copy>Создать копию</button>' +
    '<p>После сохранения смета и заявки используют выбранный вариант.</p></div></details>' +
    '<div class="planner-toolbar" aria-label="Инструменты плана" hidden>' +
    '<button type="button" class="button" data-upload>Загрузить план</button>' +
    '<button type="button" class="button" data-scale>Изменить масштаб</button>' +
    '<button type="button" class="button" data-check-scale>Проверить размер</button>' +
    '<output data-scale-result hidden></output>' +
    '<button type="button" class="button" data-underlay>Скрыть подложку</button>' +
    '<button type="button" class="button" data-print-plan>Печать / PDF</button>' +
    '<button type="button" class="button" data-undo>Отменить действие</button></div>' +
    '<div class="planner-workspace">' +
    '<div class="planner-sheet"><svg class="planner-board" tabindex="0" aria-label="Чертёж квартиры" aria-describedby="planner-hint"></svg>' +
    '<div class="planner-view"><span data-plan-view></span><span>Мышь: тяните фон левой кнопкой или любое место правой. На экране: двигайте план и меняйте масштаб двумя пальцами.</span><div>' +
    '<button type="button" class="button" data-pan aria-pressed="false">Двигать план</button>' +
    '<button type="button" class="button" data-zoom="out" aria-label="Отдалить">−</button>' +
    '<button type="button" class="button" data-zoom="in" aria-label="Приблизить">+</button>' +
    '<button type="button" class="button" data-zoom="fit">Весь план</button></div></div>' +
    '</div>' +
    '<aside class="planner-rooms" aria-label="Помещения"><h3>Помещения</h3>' +

    '<div class="planner-room-list" data-room-list></div><output data-plan-metrics aria-live="polite"></output>' +
    '<div class="planner-room-fields" data-room-fields hidden>' +
    '<div data-neighbor hidden><strong>Смежная комната</strong><small data-neighbor-info></small>' +
    '<label>Глубина внутри, м<input name="neighbor-depth" type="number" step="any" placeholder="Например, 4" disabled></label>' +
    '<button class="button" type="button" data-add-neighbor>Пристроить комнату</button></div>' +
    '<div data-inner-room hidden><button class="button" type="button" data-align-room>Все стены наружу</button>' +
    '<small>Контур станет внутренней границей комнаты. Общие стены займут место в соседних комнатах.</small></div>' +
    '<label>Название<input name="planner-name" maxlength="70"></label>' +
    '<label>Высота стен, м<input name="planner-height" type="number" min="0.01" max="20" step="any"></label>' +
    '<label>Площадь по исходному чертежу, м²<input name="survey-area" type="number" min="0.001" step="any" placeholder="Если указана"></label>' +
    '<label>Примечание к обмеру<input name="survey-note" maxlength="250" placeholder="Например, уточнить размер на объекте"></label>' +
    '<button type="button" class="button planner-danger" data-delete-room>Удалить комнату</button></div>' +
    '<fieldset class="planner-point" data-point-panel hidden><legend data-point-title></legend>' +
    '<div><label>X, м<input name="planner-x" type="number" step="any"></label>' +
    '<label>Y, м<input name="planner-y" type="number" step="any"></label></div>' +
    '<button type="button" class="button" data-move-point>Переместить</button>' +
    '<button type="button" class="button planner-danger" data-delete-point>Удалить точку</button></fieldset>' +
    '<fieldset class="planner-point" data-opening-panel hidden><legend data-opening-title></legend>' +
    '<div><label>Ширина, м<input name="opening-width" type="number" step="any"></label>' +
    '<label>Высота, м<input name="opening-height" type="number" step="any"></label></div>' +
    '<label data-window-sill>Подоконник от пола, м<input name="opening-sill" type="number" min="0" step="any" placeholder="Не измерен"></label>' +
    '<label>От какого угла<select name="opening-anchor"><option value="from"></option><option value="to"></option></select></label>' +
    '<label data-opening-offset>От угла до края, м<input name="opening-offset" type="number" step="any"></label>' +
    '<small data-opening-clearance></small>' +
    '<label>Примечание к проёму<input name="opening-note" maxlength="250" placeholder="Например, уточнить высоту подоконника"></label>' +
    '<label data-door-swing>Куда открывается<select name="opening-swing"><option value="1"></option><option value="-1"></option></select></label>' +
    '<label data-door-hinge>С какой стороны петли<select name="opening-hinge"><option value="from"></option><option value="to"></option></select></label>' +
    '<button type="button" class="button" data-update-opening>Применить свойства проёма</button>' +
    '<p class="planner-feedback" data-opening-status role="status" hidden></p>' +
    '<button type="button" class="button planner-danger" data-delete-opening>Удалить проём</button></fieldset></aside></div>' +
    '<small data-draft-status role="status" hidden></small>' +
    '<p class="planner-feedback" data-plan-status role="status" hidden></p></section>',
    () => {
      const plan = validatedPlan()
      savePlanVariants(project(), { id: variantId, name: variantName, plan }, alternatives)
      finish('План сохранён')
      clearSavedDrafts()
    },
    'Сохранить план',
  )
  function validatedPlan() {
      if (loading || calibration || drag) throw Error('Завершите текущее действие перед сохранением.')
      if (selectedWall !== null && !calibration) {
        const pendingSide = get('[name=wall-side]').value
        const pendingWidth = widthInput.value
        applyWallLength()
        widthInput.value = pendingWidth
        get('[name=wall-side]').value = pendingSide
        applyWallWidth()
      }
      if (project()?.id !== active.id) throw Error('Снова откройте план выбранного объекта.')
      for (const room of draft.rooms) {
        if (!room.name.trim() || !(room.height > 0 && room.height <= 20)) throw Error('Укажите название и высоту каждой комнаты.')
        if (room.closed) measure(room)
      }
      const openings = opening() ? editedOpenings() : draft.openings
      plannerCheckOpenings(draft.rooms, openings, draft)
      plannerCheckRoomOverlap(draft)
      const names = draft.rooms.filter((room) => room.closed).map((room) => room.name.trim().toLowerCase())
      if (new Set(names).size !== names.length) throw Error('Для сметы у каждой замкнутой комнаты должно быть своё название.')
      return { ...draft, openings }
  }
  const panel = dialog.querySelector('.apartment-planner')
  const get = (name) => panel.querySelector(name)
  const board = get('svg')
  const layer = plannerSvg(board, 'g')
  const preview = plannerSvg(board, 'line', { class: 'planner-preview', visibility: 'hidden' })
  const viewLabel = get('[data-plan-view]')
  const fields = get('[data-room-fields]')
  const roomList = get('[data-room-list]')
  const pointPanel = get('[data-point-panel]')
  const name = get('[name=planner-name]')
  const height = get('[name=planner-height]')
  const distance = get('[name=planner-distance]')
  const x = get('[name=planner-x]')
  const y = get('[name=planner-y]')
  const status = get('[data-plan-status]')
  const room = () => draft.rooms.find((entry) => entry.id === activeRoom)
  const number = (value) => Number(value.toFixed(2))
  const openingPanel = get('[data-opening-panel]')
  const openingWidth = get('[name=opening-width]')
  const openingHeight = get('[name=opening-height]')
  const openingOffset = get('[name=opening-offset]')
  const openingAnchor = get('[name=opening-anchor]')
  let activeFace, openingRoomSide
  function showOpeningClearance() {
    const other = activeFace.end - activeFace.start - openingWidth.valueAsNumber - openingOffset.valueAsNumber
    const hint = get('[data-opening-clearance]')
    const overlap = -Math.min(openingOffset.valueAsNumber, other)
    if (!Number.isFinite(other)) hint.textContent = 'Введите ширину и отступ.'
    else if (overlap > 1e-8) hint.textContent = 'Проём выходит за угол на ' + Math.ceil(overlap * 1000 - 1e-6) + ' мм.'
    else hint.textContent = 'До другого угла ' + rnd(other) + ' м. Внутренняя длина ' + rnd(activeFace.end - activeFace.start) + ' м.'
  }
  openingAnchor.onchange = () => {
    const other = activeFace.end - activeFace.start - openingWidth.valueAsNumber - openingOffset.valueAsNumber
    if (Number.isFinite(other)) openingOffset.value = Number(other.toFixed(10))
    showOpeningClearance()
  }
  openingWidth.oninput = openingOffset.oninput = showOpeningClearance
  const openingSwing = get('[name=opening-swing]')
  const openingHinge = get('[name=opening-hinge]')
  const opening = () => draft.openings.find((item) => item.id === selectedOpening)
  const measure = (entry, layout = draft) => repairGeometry.measuredRoom({
    name: entry.name, height: entry.height, mode: 'polygon', points: plannerInsidePoints(entry, layout.wallWidths, layout.wallSides),
    openings: draft.openings.filter((item) => plannerSharesWall(entry, { node: item.from }, { node: item.to }))
      .map((item) => ({ kind: item.kind, w: item.w, h: item.h, count: 1 })),
  }).metrics
  let view
  let visibleWidth, visibleHeight
  let panMode = false
  let panGesture = null
  const touches = new Map()
  let pinch = null, suppressTouchEdit = false

  function setPanMode(enabled) {
    panMode = enabled
    board.classList.toggle('is-panning', enabled)
    get('[data-pan]').setAttribute('aria-pressed', String(enabled))
    get('[data-pan]').textContent = enabled ? 'Вернуться к редактированию' : 'Двигать план'
    preview.setAttribute('visibility', 'hidden')
  }

  function message(text = '') {
    const openingStatus = get('[data-opening-status]')
    const atOpening = Boolean(opening() && !calibration)
    status.textContent = atOpening ? '' : text
    status.hidden = atOpening || !text
    openingStatus.textContent = atOpening ? text : ''
    openingStatus.hidden = !atOpening || !text
  }

  const recovery = get('[data-recovery]')
  const draftStatus = get('[data-draft-status]')
  const account = cacheKey
  const prefix = ['planner-draft', account, active.id]
  const session = uid()
  const recoveredDrafts = new Map()
  let finished = false
  let pendingDraft = false

  function draftNotice(text) {
    draftStatus.hidden = false
    draftStatus.textContent = text
  }

  async function changeDrafts(change) {
    const db = await cabinetDatabase()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('accounts', 'readwrite')
      change(tx.objectStore('accounts'))
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
  }

  // Another tab can keep editing the original draft after recovery.
  function removeUnchangedDraft(store, previous) {
    const request = store.get(previous.key)
    request.onsuccess = () => {
      const current = request.result
      if (current && current.time === previous.time && current.revision === previous.revision) store.delete(previous.key)
    }
  }

  function saveDraft() {
    if (pendingDraft || finished) return
    pendingDraft = true
    queueMicrotask(async () => {
      pendingDraft = false
      if (finished) return
      const key = [...prefix, session, variantId]
      const previous = recoveredDrafts.get(variantId)
      const entry = {
        key, variantName, activeRoom, plan: draft, time: Date.now(), revision: uid(),
        calibration: calibration && { ...calibration, distance: distance.value },
      }
      try {
        await changeDrafts(store => {
          if (!entry.plan.rooms.length && !entry.plan.underlay) store.delete(key)
          else store.put(entry, key)
          if (previous) removeUnchangedDraft(store, previous)
        })
        if (previous) recoveredDrafts.delete(key[4])
        if (!finished) draftNotice(calibration ? 'Настройка отрезка сохранена на этом устройстве.' :
          'Черновик на этом устройстве · для обновления проекта нажмите «Сохранить план».')
      } catch {
        draftNotice('Черновик недоступен. Сохраните план перед закрытием вкладки.')
      }
    })
  }

  async function clearSavedDrafts() {
    finished = true
    try {
      if (cloud.owner) {
        const cached = await readCabinet(account)
        const stored = cached?.state?.projects.find(p => p.id === active.id)
        if (JSON.stringify(stored?.apartmentPlan) !== JSON.stringify(active.apartmentPlan)) return
      }
      await changeDrafts(store => {
        store.delete(IDBKeyRange.bound([...prefix, session], [...prefix, session, []]))
        for (const previous of recoveredDrafts.values()) removeUnchangedDraft(store, previous)
      })
    } catch {
      toast('План сохранён. Локальная копия черновика могла остаться на устройстве.')
    }
  }

  function offerDraft(entry) {
    const row = document.createElement('div')
    row.className = 'planner-start-actions'
    const label = document.createElement('span')
    const count = entry.plan.rooms.reduce((n, r) => n + r.points.length, 0)
    label.textContent = entry.variantName + ' · ' + new Date(entry.time).toLocaleString('ru-RU') + ' · точек: ' + count
    if (entry.calibration) {
      const mode = entry.calibration.verify ? 'Проверка размера' : 'Масштаб'
      label.textContent += ' · ' + mode + ' · ' + entry.calibration.points.length + ' из 2 точек'
    }
    const restore = document.createElement('button'), discard = document.createElement('button')
    restore.type = discard.type = 'button'
    restore.className = discard.className = 'button'
    restore.textContent = 'Восстановить'
    discard.textContent = 'Удалить черновик'
    const removeRow = () => {
      row.remove()
      recovery.hidden = !recovery.querySelector('button')
    }
    discard.onclick = async () => {
      try {
        await changeDrafts(store => removeUnchangedDraft(store, entry))
        removeRow()
      } catch { draftNotice('Не удалось удалить черновик.') }
    }
    restore.onclick = () => {
      try {
        if (draft.rooms.length || draft.underlay) {
          const current = validatedPlan()
          alternatives.push({ id: variantId, name: variantName, plan: current })
          variantId = uid()
          let number = 1
          while (alternatives.some(v => v.name === 'Восстановлено ' + number)) number++
          variantName = 'Восстановлено ' + number
        }
        draft = entry.plan
        recoveredDrafts.set(variantId, { key: entry.key, revision: entry.revision, time: entry.time })
        calibration = entry.calibration || null
        distance.value = calibration?.distance || ''
        actions.length = 0
        hideUnderlay = false
        setPanMode(false)
        activate(entry.activeRoom || draft.rooms[0]?.id)
        fit()
        refreshVariants()
        removeRow()
        draftNotice(calibration ? 'Восстановлен отрезок. Продолжите настройку по подсказке.' :
          'Черновик восстановлен. Для обновления проекта нажмите «Сохранить план».')
      } catch (error) { message(error.message) }
    }
    row.append(label, restore, discard)
    recovery.append(row)
    recovery.hidden = false
  }

  async function findDrafts() {
    const db = await cabinetDatabase()
    const range = IDBKeyRange.bound(prefix, [...prefix, []])
    const request = db.transaction('accounts').objectStore('accounts').getAll(range)
    request.onsuccess = () => {
      if (finished || !panel.isConnected) return
      request.result.filter(entry => entry.key[3] !== session).sort((a,b) => b.time - a.time).forEach(offerDraft)
    }
    request.onerror = () => draftNotice('Не удалось проверить локальные черновики.')
  }

  function remember() {
    saveDraft()
    actions.push({
      rooms: structuredClone(draft.rooms), openings: draft.openings, fixtures: draft.fixtures, materials: draft.materials, wallWidths: draft.wallWidths, wallSides: draft.wallSides,
      underlay: draft.underlay, activeRoom, selected, selectedWall, selectedOpening,
    })
    if (actions.length > 40) actions.shift()
  }

  function activate(id) {
    activeRoom = id
    selected = null
    selectedWall = null
    selectedOpening = null
    if (room()) {
      name.value = room().name
      height.value = room().height
      get('[name=survey-area]').value = room().surveyArea ?? ''
      get('[name=survey-note]').value = room().surveyNote || ''
    }
    message()
    render()
  }

  function fit() {
    const points = draft.rooms.flatMap((entry) => entry.closed
      ? [...entry.points, ...plannerWallCorners(entry, draft.wallWidths, draft.wallSides, true).flat()] : entry.points)
    const image = draft.underlay
    if (image && !hideUnderlay) points.push(
      { x: image.x, y: image.y },
      { x: image.x + image.width, y: image.y + image.width / image.ratio },
    )
    if (!points.length) {
      view = { x: 0, y: 0, width: 12, height: 8 }
    } else {
      const minX = Math.min(...points.map((point) => point.x))
      const maxX = Math.max(...points.map((point) => point.x))
      const minY = Math.min(...points.map((point) => point.y))
      const maxY = Math.max(...points.map((point) => point.y))
      const margin = Math.max(0.7, Math.max(maxX - minX, maxY - minY) * 0.1)
      view = { x: minX - margin, y: minY - margin, width: maxX - minX + margin * 2, height: maxY - minY + margin * 2 }
    }
    draw()
  }

  function zoom(factor, center = { x: view.x + view.width / 2, y: view.y + view.height / 2 }) {
    if (view.width * factor < 1 || view.width * factor > 220) return
    view = {
      x: center.x + (view.x - center.x) * factor,
      y: center.y + (view.y - center.y) * factor,
      width: view.width * factor,
      height: view.height * factor,
    }
    draw()
  }

  function caption(position, text, className) {
    plannerSvg(layer, 'text', { x: position.x, y: position.y, class: className }).textContent = text
  }

  function updateViewport(gridPath) {
    board.setAttribute('viewBox', [view.x, view.y, view.width, view.height].join(' '))
    // SVG centres the fitted rectangle and exposes additional drawing space on either side.
    const scale = Math.max(visibleWidth, visibleHeight * 1.5)
    const left = view.x + (view.width - visibleWidth) / 2
    const top = view.y + (view.height - visibleHeight) / 2
    const right = left + visibleWidth
    const bottom = top + visibleHeight
    const grid = scale >= 45 ? 5 : scale > 5 ? 1 : 0.25
    let lines = ''
    for (let i = Math.ceil(left / grid) * grid; i <= right; i += grid) lines += 'M' + i + ',' + top + 'V' + bottom
    for (let i = Math.ceil(top / grid) * grid; i <= bottom; i += grid) lines += 'M' + left + ',' + i + 'H' + right
    gridPath.setAttribute('d', lines)
  }

  function draw() {
    if (!view) return
    const pixelsPerMetre = Math.max(0.01, Math.min(board.clientWidth / view.width, board.clientHeight / view.height))
    const pixel = 1 / pixelsPerMetre
    visibleWidth = board.clientWidth * pixel || view.width
    visibleHeight = board.clientHeight * pixel || view.height
    board.style.setProperty('--planner-unit', 12 * pixel + 'px')
    viewLabel.textContent = calibration
      ? 'Настройка масштаба подложки'
      : 'Поле ' + number(visibleWidth) + ' × ' + number(visibleHeight) + ' м'
    layer.replaceChildren()
    preview.setAttribute('visibility', 'hidden')
    updateViewport(plannerSvg(layer, 'path', { class: 'planner-grid-line' }))
    const image = draft.underlay
    if (image && !hideUnderlay) plannerSvg(layer, 'image', {
      href: image.data, x: image.x, y: image.y, width: image.width, height: image.width / image.ratio,
    })
    const drawnWalls = new Set()
    const wallBands = new Map()
    for (const entry of draft.rooms.filter((r) => r.closed)) {
      let bands
      // Transient drag positions can collapse a wall before release validates it.
      try { bands = plannerWallBands(entry, draft) } catch { continue }
      wallBands.set(entry.id, bands)
      entry.points.forEach((a, i) => {
        const b = entry.points[(i + 1) % entry.points.length]
        const key = plannerWallKey(a, b)
        const width = draft.wallWidths?.[key]
        if (!width || drawnWalls.has(key)) return
        drawnWalls.add(key)
        plannerSvg(layer, 'polygon', { points: bands[i], fill: '#647a70',
          'pointer-events': 'none', 'data-solid-wall': width })
      })
    }
    for (const entry of [...draft.rooms.filter((item) => item !== room()), ...draft.rooms.filter((item) => item === room())]) {
      const points = entry.points
      if (!points.length) continue
      const isActive = entry.id === activeRoom
      plannerSvg(layer, entry.closed ? 'polygon' : 'polyline', {
        points: points.map((point) => point.x + ',' + point.y).join(' '),
        class: 'planner-outline' + (isActive ? ' is-active' : ''), 'data-drawn-room': entry.id,
      })
      if (entry.closed) {
        const center = points.reduce((sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }), { x: 0, y: 0 })
        caption(center, entry.name, 'planner-room-label')
      }
      if (calibration) continue
      if (entry.closed && room() && !room().closed) {
        for (const point of points) plannerSvg(layer, 'circle', {
          cx: point.x, cy: point.y, r: 4.5 * pixel, class: 'planner-marker-dot',
          'pointer-events': 'none', 'data-join-node': point.node,
        })
      }
      if (entry.closed && room()?.closed) for (const [index, point] of points.entries()) {
        const next = points[(index + 1) % points.length]
        const coordinates = { x1: point.x, y1: point.y, x2: next.x, y2: next.y }
        const band = wallBands.get(entry.id)?.[index]
        if (band && draft.wallWidths?.[plannerWallKey(point, next)]) {
          plannerSvg(layer, 'polygon', { points: band, fill: 'transparent', cursor: 'pointer',
            class: 'planner-wall-hit-area', 'data-wall': index, 'data-wall-room': entry.id })
        }
        plannerSvg(layer, 'line', {
          ...coordinates, class: 'planner-wall-target' + (isActive && selectedWall === index ? ' is-selected' : ''),
          'data-wall': index, 'data-wall-room': entry.id,
        })
        plannerSvg(layer, 'line', { ...coordinates, class: 'planner-wall-highlight' })
      }
      const faces = isActive && wallBands.has(entry.id) ? plannerRoomFaces(entry, draft.wallWidths, draft.wallSides) : null
      if (!isActive) continue
      for (const [index, point] of points.entries()) {
        const next = points[index + 1] || (entry.closed ? points[0] : null)
        if (next) caption({
          x: (point.x + next.x) / 2,
          y: (point.y + next.y) / 2 - 10 * pixel,
        }, faces && rnd(faces[index].length) !== rnd(length2d(point, next))
          ? rnd(faces[index].length) + ' м внутри' : rnd(length2d(point, next)) + ' м', 'planner-dimension')
        const marker = plannerSvg(layer, 'g', {
          transform: 'translate(' + point.x + ' ' + point.y + ')',
          class: 'planner-marker' + (selected === index ? ' is-selected' : ''),
          'data-corner': index,
        })
        plannerSvg(marker, 'circle', { r: 13 * pixel, class: 'planner-marker-target' })
        plannerSvg(marker, 'circle', { r: 5.5 * pixel, class: 'planner-marker-dot' })
        plannerSvg(marker, 'text', { x: 11 * pixel, y: -10 * pixel, class: 'planner-corner-label' }).textContent = index + 1
      }
    }
    if (!calibration) {
      const nodes = new Map(draft.rooms.flatMap((entry) => entry.points.map((point) => [point.node, point])))
      for (const item of draft.openings) {
        const from = nodes.get(item.from)
        const to = nodes.get(item.to)
        if (!from || !to) continue
        const angle = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI
        const depth = (draft.wallWidths?.[plannerWallKey(from, to)] || 0) / 1000
        const shift = wallCenterOffset(from, to, depth, draft.wallSides)
        const graphic = plannerSvg(layer, 'g', {
          transform: 'translate(' + from.x + ' ' + from.y + ') rotate(' + angle + ') translate(' + item.offset + ' ' + shift + ')',
          class: 'planner-opening' + (item.id === selectedOpening ? ' is-selected' : ''),
          'data-opening-id': item.id,
        })
        if (depth) plannerSvg(graphic, 'rect', { x: 0, y: -depth / 2, width: item.w, height: depth, fill: '#f5faf7' })
        plannerSvg(graphic, 'line', { x1: 0, x2: item.w, class: 'planner-opening-gap' })
        if (item.kind === 'window') {
          for (const offset of [-3, 3]) {
            plannerSvg(graphic, 'line', { x1: 0, x2: item.w, y1: offset * pixel, y2: offset * pixel, class: 'planner-window' })
          }
        } else {
          plannerSvg(graphic, 'path', {
            d: plannerDoorPath(item),
            class: 'planner-door',
          })
        }
        plannerSvg(graphic, 'line', { x1: 0, x2: item.w, class: 'planner-opening-hit' })
      }
    }
    function drawReference(marks, control, length){
      const kind=control?'control':'scale'
      const group=plannerSvg(layer,'g',{'data-underlay-measure':kind,'pointer-events':'none'})
      const suffix=control?' is-control':''
      const labels=control?['В','Г']:['А','Б']
      if(marks.length===2){
        const [a,b]=marks
        plannerSvg(group,'line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,class:'planner-reference'+suffix})
        if(length!=null)plannerSvg(group,'text',{
          x:(a.x+b.x)/2,y:(a.y+b.y)/2+17*pixel,class:'planner-calibration-label'+suffix,
        }).textContent=(control?'Контроль ':'Масштаб ')+rnd(length)+' м'
      }
      for(const [index,point] of marks.entries()){
        plannerSvg(group,'circle',{cx:point.x,cy:point.y,r:5*pixel,class:'planner-reference-mark'+suffix})
        plannerSvg(group,'text',{x:point.x,y:point.y-12*pixel,class:'planner-calibration-label'+suffix}).textContent=labels[index]
      }
    }
    if(!hideUnderlay && image?.reference && (!calibration || calibration.verify)){
      drawReference(image.reference.points,false,image.reference.length)
    }
    if(calibration)drawReference(calibration.points,Boolean(calibration.verify))
    else if(!hideUnderlay && image?.sizeCheck?.points)drawReference(image.sizeCheck.points,true,image.sizeCheck.measured)
  }

  function describeWall(current, start, end) {
    const shared = draft.rooms.filter(entry => entry !== current && plannerSharesWall(entry, start, end))
    const thickness = draft.wallWidths?.[plannerWallKey(start, end)] || 0
    get('[data-plan-title]').textContent = (shared.length ? 'Общая перегородка' : 'Стена') + ' · ' + thickness + ' мм'
    const neighbor = shared.map(r => r.name).join(' / ')
    const descriptions = {
      outside: 'Толщина откладывается за контур комнаты «' + current.name + '».' +
        (shared.length ? ' Толщина уйдёт в соседнее помещение «' + neighbor + '».' : ''),
      center: shared.length ? 'В каждой комнате учитывается половина толщины перегородки.' :
        'Контур проходит по оси. Половина толщины вычитается из комнаты.',
      inside: 'Вся толщина вычитается из комнаты «' + current.name + '».' +
        (shared.length ? ' Со стороны «' + neighbor + '» стена проходит по границе комнаты.' : ''),
    }
    get('[data-plan-hint]').textContent = descriptions[get('[name=wall-side]').value]
  }
  get('[name=wall-side]').onchange = () => {
    const current = room()
    if (selectedWall !== null && current?.closed) {
      widthInput.setCustomValidity('')
      describeWall(current, current.points[selectedWall], current.points[(selectedWall + 1) % current.points.length])
    }
  }

  function render() {
    const current = room()
    const point = current?.points[selected]
    const currentOpening = opening()
    openingPanel.hidden = !currentOpening || Boolean(calibration)
    if (currentOpening) {
      get('[data-opening-title]').textContent = currentOpening.kind === 'door' ? 'Дверь' : 'Окно'
      openingWidth.value = currentOpening.w
      get('[data-window-sill]').hidden = currentOpening.kind !== 'window'
      get('[name=opening-sill]').value = currentOpening.sill ?? ''
      openingHeight.value = currentOpening.h
      get('[name=opening-note]').value=currentOpening.surveyNote||''
      get('[data-door-swing]').hidden = currentOpening.kind !== 'door'
      get('[data-door-hinge]').hidden = currentOpening.kind !== 'door'
      const from = current.points.findIndex(point => point.node === currentOpening.from)
      const to = current.points.findIndex(point => point.node === currentOpening.to)
      if (currentOpening.kind==='door') {
        openingRoomSide=plannerOpeningRoomSide(current,from,to)
        const nextRoom=plannerWallRooms(draft.rooms,currentOpening).find(entry=>entry.id!==current.id)
        openingSwing.options[0].textContent='В «'+current.name+'»'
        openingSwing.options[1].textContent=nextRoom?'В «'+nextRoom.name+'»':'На другую сторону стены'
        openingSwing.value=currentOpening.swing*currentOpening.inside*openingRoomSide
        const a=current.points[from],b=current.points[to]
        const edges=a.x===b.x?['Сверху на плане','Снизу на плане']:['Слева на плане','Справа на плане']
        const first=a.x<b.x || a.x===b.x && a.y<b.y
        openingHinge.options[0].textContent=edges[first?0:1]
        openingHinge.options[1].textContent=edges[first?1:0]
        openingHinge.value=currentOpening.hinge||'from'
      }
      activeFace = plannerOpeningBounds(draft, [current], current.points[from], current.points[to]).faces[0]
      if (openingAnchor.dataset.opening !== currentOpening.id) openingAnchor.value = 'from'
      openingAnchor.dataset.opening = currentOpening.id
      openingAnchor.options[0].textContent = 'Угол ' + (from + 1)
      openingAnchor.options[1].textContent = 'Угол ' + (to + 1)
      const gap = openingAnchor.value === 'to' ? activeFace.end - currentOpening.offset - currentOpening.w : currentOpening.offset - activeFace.start
      openingOffset.value = Number(gap.toFixed(10))
      showOpeningClearance()
    }
    const showWidth = selectedWall !== null && current?.closed && !calibration
    get('[data-wall-width-field]').hidden = !showWidth
    get('[data-wall-side-field]').hidden = !showWidth
    get('[data-apply-width]').hidden = !showWidth
    get('[name=wall-width]').disabled = !showWidth
    const adjacent = showWidth && !draft.rooms.some(other => other !== current &&
      plannerSharesWall(other, current.points[selectedWall], current.points[(selectedWall + 1) % current.points.length]))
    get('[data-neighbor]').hidden = !adjacent
    depthInput.disabled = !adjacent
    if (adjacent) {
      const a = current.points[selectedWall], b = current.points[(selectedWall + 1) % current.points.length]
      const key = current.id + ':' + plannerWallKey(a, b)
      if (depthInput.dataset.key !== key) depthInput.value = ''
      depthInput.dataset.key = key
      get('[data-neighbor-info]').textContent = 'Ширина ' + rnd(length2d(a, b)) + ' м. Глубину измерьте от дальней грани перегородки. Её толщину редактор учтёт сам.'
    }
    get('[data-wall-length-field]').hidden = !showWidth
    get('[data-wall-anchor-field]').hidden = !showWidth
    get('[data-apply-length]').hidden = !showWidth
    get('[data-split-field]').hidden = !showWidth
    get('[data-split-wall]').hidden = !showWidth
    splitInput.disabled = !showWidth
    lengthInput.disabled = !showWidth
    if (showWidth) {
      const next = (selectedWall + 1) % current.points.length
      lengthInput.value = rnd(length2d(current.points[selectedWall], current.points[next]))
      lengthInput.defaultValue = lengthInput.value
      get('[data-split-field] span').textContent = 'От точки ' + (selectedWall + 1) + ' по контуру, мм'
      splitInput.value = Math.round(lengthInput.valueAsNumber * 500)
      const anchor = get('[name=wall-anchor]')
      anchor.options[0].textContent = 'Точка ' + (selectedWall + 1)
      anchor.options[1].textContent = 'Точка ' + (next + 1)
      const key = plannerWallKey(current.points[selectedWall], current.points[(selectedWall + 1) % current.points.length])
      get('[name=wall-side]').value = wallPlacement(current, current.points[selectedWall], current.points[next], draft)
      get('[name=wall-width]').setCustomValidity('')
      get('[name=wall-width]').value = draft.wallWidths?.[key] || 0
    }
    for (const button of panel.querySelectorAll('[data-new-opening]')) {
      button.hidden = selectedWall === null || !current?.closed || Boolean(calibration)
    }
    get('[data-done-opening]').hidden = !currentOpening || Boolean(calibration)
    fields.hidden = !current || Boolean(currentOpening)
    get('[data-inner-room]').hidden = !current?.closed || !current.points.some((a, i) => {
      const b = current.points[(i + 1) % current.points.length]
      return wallPlacement(current, a, b, draft) !== 'outside'
    })
    pointPanel.hidden = !point || Boolean(calibration)
    if (point) {
      get('[data-point-title]').textContent = 'Точка ' + (selected + 1)
      x.value = number(point.x)
      y.value = number(point.y)
    }
    const empty = !draft.underlay && !draft.rooms.length
    const needsScale = !current && draft.underlay && !draft.underlay.reference && !calibration
    const drawing = Boolean(current && !current.closed && !calibration)
    const step = calibration?.points.length
    const enterDistance = step === 2
    panel.classList.toggle('is-starting', empty)
    panel.classList.toggle('is-calibrating', Boolean(calibration))
    get('[data-variants]').hidden = (empty && !alternatives.length) || Boolean(calibration)
    get('[data-plan-start]').hidden = !empty
    get('[data-plan-step]').hidden = empty
    get('.planner-workspace').hidden = empty
    get('.planner-rooms').hidden = Boolean(calibration)
    get('.planner-toolbar').hidden = empty || Boolean(calibration)
    dialog.querySelector('form button:not([type])').hidden = empty || Boolean(calibration)
    for (const button of panel.querySelectorAll('[data-upload]')) button.disabled = loading
    get('[data-start-blank]').disabled = loading
    get('[data-scale]').hidden = !draft.underlay || Boolean(needsScale)
    get('[data-check-scale]').hidden = !draft.underlay?.reference
    const check=draft.underlay?.sizeCheck
    get('[data-scale-result]').hidden=!check
    if(check){
      const difference=check.measured-check.expected
      const signed=value=>value>0?'+'+value:String(value)
      get('[data-scale-result]').textContent='Контроль В–Г: по подписи '+check.expected+
        ' м, по точкам '+rnd(check.measured)+' м. Разница '+signed(Math.round(difference*1000))+
        ' мм ('+signed(rnd(difference/check.expected*100))+' %).'
    }
    get('[data-underlay]').hidden = !draft.underlay
    get('[data-underlay]').textContent = hideUnderlay ? 'Показать подложку' : 'Скрыть подложку'
    get('[data-add-room]').hidden = Boolean(calibration || drawing || needsScale || selectedWall !== null || currentOpening)
    get('[data-print-plan]').hidden = !draft.rooms.some((entry) => entry.closed) || Boolean(calibration)
    get('[data-undo]').disabled = !actions.length
    get('[data-close-room]').hidden = !drawing || current.points.length < 3
    get('[data-start-scale]').hidden = !needsScale
    get('[data-distance-field]').hidden = !enterDistance
    get('[data-apply-scale]').hidden = !enterDistance
    get('[data-apply-scale]').textContent=calibration?.verify?'Сравнить размеры':'Применить масштаб'
    get('[data-cancel-scale]').hidden = !calibration
    distance.disabled = !enterDistance
    const title = get('[data-plan-title]')
    const hint = get('[data-plan-hint]')
    if (calibration) {
      title.textContent = ['Щёлкните по началу стены', 'Щёлкните по концу той же стены', 'Введите длину стены'][step]
      hint.textContent = [
        'Выберите на подложке стену, длину которой вы знаете. Щёлкните по одному её концу.',
        'На чертеже появилась метка А. Теперь поставьте метку Б на другом конце.',
        'Введите расстояние между А и Б в метрах и нажмите «Применить масштаб».',
      ][step]
      if(calibration.verify){
        title.textContent=['Выберите начало контрольного отрезка','Выберите конец контрольного отрезка','Сверьте с подписью на чертеже'][step]
        hint.textContent=step===2?'Введите подписанную длину в метрах и нажмите «Сравнить размеры».':'Выберите другой подписанный отрезок для независимой проверки масштаба.'
      }
    } else if (needsScale) {
      title.textContent = 'Задайте масштаб плана'
      hint.textContent = 'Выберите стену с известной длиной, чтобы редактор правильно считал размеры комнат.'
    } else if (drawing) {
      const corners = current.points.length
      title.textContent = corners ? 'Отметьте следующий угол' : 'Щёлкните по первому углу комнаты'
      hint.textContent = corners >= 3
        ? 'Продолжайте обводить комнату или щёлкните по точке 1, чтобы замкнуть её.'
        : draft.rooms.some(r => r.closed) ? 'Щёлкните по зелёной точке соседней комнаты для общей границы.' : 'Ставьте точки по внутренним углам комнаты по порядку, как если бы обходили её вдоль стен.'
    } else {
      if (currentOpening) {
        title.textContent = currentOpening.kind === 'door' ? 'Выбрана дверь' : 'Выбрано окно'
        hint.textContent = currentOpening.kind === 'door'
          ? 'Укажите, куда открывается дверь и с какого края проёма находятся петли.'
          : 'Выберите номер внутреннего угла и укажите расстояние до ближайшего края проёма.'
      } else if (current && selectedWall !== null) {
        const start = current.points[selectedWall]
        const end = current.points[(selectedWall + 1) % current.points.length]
        describeWall(current, start, end)
      } else {
        title.textContent = selected === null ? current?.name || 'Добавьте комнату' : 'Выбрана точка ' + (selected + 1)
        hint.textContent = current
          ? 'Выберите стену, чтобы добавить смежную комнату, дверь или окно. Стены и углы можно перетаскивать.'
          : 'Нажмите «Добавить комнату», чтобы начать обводку.'
      }
    }
    const metrics = get('[data-plan-metrics]')
    try {
      if (current?.closed) {
        const amounts = measure(current)
        metrics.textContent = 'Пол ' + amounts.floor + ' м² · Стены без проёмов ' + amounts.walls +
          ' м² · Плинтус ' + amounts.baseboard + ' м'
        if(current.surveyArea!=null)metrics.textContent+=' · Разница с исходным чертежом '+rnd(amounts.floor-current.surveyArea)+' м²'
      } else metrics.textContent = current ? 'Углов на контуре: ' + current.points.length : ''
    } catch (error) {
      metrics.textContent = error.message
    }
    roomList.replaceChildren()
    for (const entry of draft.rooms) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'button planner-room'
      const label = document.createElement('span')
      label.textContent = entry.name.trim() || 'Без названия'
      button.append(label)
      const area = document.createElement('small')
      try {
        area.textContent = entry.closed ? measure(entry).floor + ' м²' : 'Контур открыт'
      } catch {
        area.textContent = 'Проверьте контур'
      }
      button.append(area)
      button.disabled = Boolean(calibration)
      button.setAttribute('aria-pressed', entry === current)
      button.onclick = () => activate(entry.id)
      roomList.append(button)
    }
    board.classList.toggle('is-drawing', Boolean(calibration || current && !current.closed))
    draw()
  }

  function closeRoom() {
    const current = room()
    if (!current || current.points.length < 3) return message('Отметьте хотя бы три угла комнаты.')
    try {
      const closed = { ...current, closed: true }
      measure(closed)
      const rooms = draft.rooms.map(entry => entry === current ? closed : entry)
      plannerCheckOpenings(rooms, draft.openings, draft)
      plannerCheckRoomOverlap({ ...draft, rooms },new Set([closed.id]))
    } catch (error) {
      return message(error.message)
    }
    remember()
    current.closed = true
    selected = null
    render()
    message(plannerShortWallNote(current))
  }

  function removePoint() {
    const current = room()
    if (calibration || !current?.points[selected]) return
    try {
      const merged = mergePlannerWall(draft,current,selected)
      if (merged){
        remember()
        draft=merged
        selected=null
        render()
        message('Участки стены объединены. Проёмы и монтажные привязки сохранены.')
        return
      }
    } catch (error) { return message(error.message) }
    const candidate = { ...current, points: current.points.filter((_, index) => index !== selected) }
    if (candidate.closed) {
      try {
        measure(candidate)
      } catch {
        candidate.closed = false
      }
    }
    const rooms = draft.rooms.map((entry) => entry === current ? candidate : entry)
    try {
      plannerCheckOpenings(rooms, draft.openings, draft)
      plannerCheckRoomOverlap({ ...draft, rooms },new Set([current.id]))
    } catch (error) {
      return message(error.message)
    }
    remember()
    draft.rooms = rooms
    if (current.closed && !candidate.closed) message('Контур открыт. Замкните его, когда закончите.')
    selected = null
    render()
  }

  function boardPoint(event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(board.getScreenCTM().inverse())
  }

  function snapped(point) {
    return { x: number(point.x), y: number(point.y) }
  }

  function closestCorner(point, current) {
    const matrix = board.getScreenCTM()
    let closest = 12 / matrix.a
    let joined = null
    for (const entry of draft.rooms) {
      if (entry === current) continue
      for (const candidate of entry.points) {
        const distance = length2d(point, candidate)
        if (distance <= closest) {
          joined = candidate
          closest = distance
        }
      }
    }
    return joined
  }

  function touchCenter(a,b){
    return { clientX:(a.clientX+b.clientX)/2, clientY:(a.clientY+b.clientY)/2 }
  }
  function trackTouchStart(event){
    if(event.pointerType!=='touch')return false
    touches.set(event.pointerId,event)
    if(touches.size < 2 && !suppressTouchEdit)return false
    event.preventDefault()
    board.setPointerCapture(event.pointerId)
    if(suppressTouchEdit)return true
    suppressTouchEdit = true
    if(drag?.changes)draft.rooms = drag.rooms
    drag = panGesture = null
    board.classList.remove('is-pan-dragging')
    const [[aId,a],[bId,b]] = touches
    const center = touchCenter(a,b)
    pinch = { aId,bId,center,anchor:boardPoint(center),view:{...view},scale:board.getScreenCTM().a,
      distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)) }
    draw()
    return true
  }
  function moveTouch(event){
    if(event.pointerType!=='touch' || !touches.has(event.pointerId))return false
    touches.set(event.pointerId,event)
    if(!suppressTouchEdit)return false
    if(!pinch)return true
    const {aId,bId,center,anchor,scale,distance,view:initialView} = pinch
    const a=touches.get(aId), b=touches.get(bId)
    const next=touchCenter(a,b)
    const span=Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))
    const factor=Math.max(1/initialView.width,Math.min(220/initialView.width,distance/span))
    view = {
      x:anchor.x+(initialView.x-anchor.x-(next.clientX-center.clientX)/scale)*factor,
      y:anchor.y+(initialView.y-anchor.y-(next.clientY-center.clientY)/scale)*factor,
      width:initialView.width*factor,height:initialView.height*factor,
    }
    draw()
    return true
  }
  function finishPointer(event,cancelled=false){
    if(event.pointerType==='touch'){
      touches.delete(event.pointerId)
      if(suppressTouchEdit){
        if(pinch?.aId===event.pointerId || pinch?.bId===event.pointerId)pinch=null
        if(!touches.size)suppressTouchEdit=false
        return
      }
    }
    finishDrag(event,cancelled)
  }

  board.addEventListener('pointerdown', (event) => {
    if (trackTouchStart(event) || drag || panGesture) return
    if (![0, 1, 2].includes(event.button)) return
    event.preventDefault()
    board.focus({ preventScroll: true })
    const handle = event.target.closest('[data-corner],[data-wall]')
    if (event.button === 0 && handle && !panMode && !calibration) {
      return editAt(event)
    }
    // Defer a click until release so a pan never adds a corner or calibration point.
    panGesture = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY, view: { ...view },
      scale: board.getScreenCTM().a, press: event, moved: false,
    }
    board.setPointerCapture(event.pointerId)
    preview.setAttribute('visibility', 'hidden')
  })

  function renderAtPointer() {
    // The toolbar can grow when a third corner enables closing the room.
    const top = board.getBoundingClientRect().top
    render()
    dialog.scrollTop += board.getBoundingClientRect().top - top
  }

  function editAt(event) {
    const point = boardPoint(event)
    if (calibration) {
      if (calibration.points.length === 2) return
      const image = draft.underlay
      if (point.x < image.x || point.x > image.x + image.width ||
          point.y < image.y || point.y > image.y + image.width / image.ratio) {
        return message('Обе точки должны находиться внутри изображения.')
      }
      const [first] = calibration.points
      if (first && length2d(first, point) < Math.max(view.width, view.height) / 100) {
        return message('Второй конец слишком близко. Выберите более длинный отрезок или приблизьте план.')
      }
      calibration.points.push({ x: point.x, y: point.y })
      saveDraft()
      message()
      render()
      if (calibration.points.length === 2) distance.focus()
      return
    }
    const openingMark = event.target.closest('[data-opening-id]')
    if (openingMark && (!room() || room().closed)) {
      const item = draft.openings.find((entry) => entry.id === openingMark.dataset.openingId)
      const attached = plannerWallRooms(draft.rooms, item)
      if (!attached.some((entry) => entry.id === activeRoom)) activate(attached[0]?.id)
      selected = selectedWall = null
      selectedOpening = item.id
      message()
      render()
      return
    }
    const marker = event.target.closest('[data-corner]')
    const wall = event.target.closest('[data-wall]')
    if (wall && wall.dataset.wallRoom !== activeRoom) activate(wall.dataset.wallRoom)
    const current = room()
    if (current && (marker || wall)) {
      selectedOpening = null
      selected = marker ? Number(marker.dataset.corner) : null
      selectedWall = wall ? Number(wall.dataset.wall) : null
      const start = current.points[selected ?? selectedWall]
      const end = wall ? current.points[(selectedWall + 1) % current.points.length] : null
      const length = end ? length2d(start, end) : 1
      drag = {
        pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        origin: point, rooms: draft.rooms, nodes: end ? [start, end] : [start], changes: null,
        normal: end ? { x: (start.y - end.y) / length, y: (end.x - start.x) / length } : null,
      }
      board.setPointerCapture(event.pointerId)
      message()
      renderAtPointer()
      return
    }
    const drawnRoom = event.target.closest('[data-drawn-room]')
    if ((!current || current.closed) && drawnRoom) return activate(drawnRoom.dataset.drawnRoom)
    if (!current || current.closed) {
      selected = null
      selectedWall = null
      selectedOpening = null
      render()
      return
    }
    if (current.points.length >= maxPlannerCorners) return message('Достигнут предел числа углов.')
    // Клик рядом с первой точкой замыкает комнату: промах мимо маркера добавлял угол в нескольких
    // сантиметрах от первого, и потом на этой стенке не помещалась никакая толщина.
    if (current.points.length >= 3 && length2d(point, current.points[0]) <= 16 / board.getScreenCTM().a)
      return closeRoom()
    const joined = closestCorner(point, current)
    const next = joined ? { ...joined } : { ...snapped(point), node: uid() }
    if (current.points.some((entry) => length2d(entry, next) < 0.02)) return message('Угол уже отмечен.')
    remember()
    current.points.push(next)
    selected = null
    message()
    renderAtPointer()
  }

  board.addEventListener('pointerleave', () => preview.setAttribute('visibility', 'hidden'))
  board.addEventListener('pointermove', (event) => {
    if (moveTouch(event)) return
    if (panGesture) {
      if (panGesture.pointer !== event.pointerId) return
      if (!panGesture.moved && Math.hypot(event.clientX - panGesture.x, event.clientY - panGesture.y) < 4) return
      panGesture.moved = true
      board.classList.add('is-pan-dragging')
      view = { ...panGesture.view,
        x: panGesture.view.x - (event.clientX - panGesture.x) / panGesture.scale,
        y: panGesture.view.y - (event.clientY - panGesture.y) / panGesture.scale,
      }
      updateViewport(layer.querySelector('.planner-grid-line'))
      return
    }
    if (panMode) return
    if (!drag) {
      const current = room()
      const from = calibration?.points.length === 1 ? calibration.points[0]
        : !calibration && !current?.closed ? current?.points.at(-1) : null
      if (!from) return
      const cursor = boardPoint(event)
      const next = (calibration ? null : closestCorner(cursor, current)) || cursor
      for (const [key, value] of Object.entries({ x1: from.x, y1: from.y, x2: next.x, y2: next.y })) {
        preview.setAttribute(key, value)
      }
      preview.setAttribute('visibility', 'visible')
      return
    }
    if (drag.pointer !== event.pointerId) return
    if (!drag.changes && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return
    const point = boardPoint(event)
    let dx = point.x - drag.origin.x
    let dy = point.y - drag.origin.y
    if (drag.normal) {
      const shift = dx * drag.normal.x + dy * drag.normal.y
      dx = shift * drag.normal.x
      dy = shift * drag.normal.y
    }
    drag.changes = new Map(drag.nodes.map((node) => [node.node, snapped({ x: node.x + dx, y: node.y + dy })]))
    draft.rooms = plannerMoveNodes(drag.rooms, drag.changes)
    draw()
  })

  function finishDrag(event, cancelled = false) {
    if (panGesture?.pointer === event.pointerId) {
      const { press, moved } = panGesture
      panGesture = null
      board.classList.remove('is-pan-dragging')
      if (cancelled || moved || panMode) return
      if (press.button === 0) return editAt(press)
      const marker = press.target.closest('[data-corner]')
      if (press.button === 2 && marker && !calibration) {
        selected = Number(marker.dataset.corner)
        selectedWall = selectedOpening = null
        render()
        get('[data-delete-point]').focus({ preventScroll: true })
      }
      return
    }
    if (drag?.pointer !== event.pointerId) return
    const movement = drag
    drag = null
    const current = room()
    if (movement.changes) {
      draft.rooms = movement.rooms
      const changed = movement.nodes.some((node) => length2d(node, movement.changes.get(node.node)) > 0)
      if (!cancelled && changed) applyNodeMove(movement.changes)
    } else if (!cancelled && !current.closed && selected === 0 && current.points.length >= 3) {
      closeRoom()
    }
    render()
  }
  board.addEventListener('pointerup', event=>finishPointer(event))
  board.addEventListener('pointercancel', event=>finishPointer(event,true))
  board.addEventListener('lostpointercapture', event=>finishPointer(event,true))
  board.addEventListener('contextmenu', (event) => event.preventDefault())
  board.addEventListener('keydown', (event) => {
    if (panMode) return
    if ((event.key === 'Delete' || event.key === 'Backspace') && !drag && !calibration) {
      if (selected === null && !opening()) return
      event.preventDefault()
      if (opening()) deleteOpening()
      else removePoint()
    }
  })
  board.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    if (panGesture || drag) return
    zoom(event.deltaY > 0 ? 1.2 : 1 / 1.2, boardPoint(event))
  }, { passive: false })

  function applyNodeMove(changes) {
    for (const next of changes.values()) {
      if (![next.x, next.y].every((value) => Number.isFinite(value) && Math.abs(value) <= 300)) {
        return message('Введите координаты от −300 до 300 м.')
      }
    }
    const candidate = plannerMoveNodes(draft.rooms, changes)
    try {
      plannerCheckOpenings(candidate, draft.openings, draft)
      for (const [index, entry] of candidate.entries()) {
        if (entry === draft.rooms[index]) continue
        if (entry.points.some((point, i) => entry.points.slice(i + 1).some((next) => length2d(point, next) < 0.02))) {
          throw Error('Точки комнаты «' + entry.name + '» совпали.')
        }
        if (entry.closed) {
          measure(entry)
          if (plannerWinding(entry.points) !== plannerWinding(draft.rooms[index].points)) {
            throw Error('Стена вышла за границы комнаты «' + entry.name + '».')
          }
        }
      }
      plannerCheckRoomOverlap({ ...draft, rooms:candidate },new Set(candidate.filter((r,i)=>r!==draft.rooms[i]).map(r=>r.id)))
    } catch (error) {
      return message(error.message)
    }
    remember()
    draft.rooms = candidate
    message()
    render()
    return true
  }

  function movePoint(next) {
    const point = room()?.points[selected]
    if (calibration || !point || point.x === next.x && point.y === next.y) return
    applyNodeMove(new Map([[point.node, next]]))
  }

  function storeOpenings(items, id, pending) {
    try {
      plannerCheckOpenings(draft.rooms, items, pending || draft, id)
    } catch (error) {
      return message(error.message)
    }
    remember()
    if (pending) Object.assign(draft, pending)
    draft.openings = items
    selectedOpening = id
    selectedWall = selected = null
    message()
    render()
  }

  function addOpening(kind) {
    const entry = room()
    if (!entry?.closed || selectedWall === null || calibration) return
    if (draft.openings.length >= 100) return message('На плане можно добавить до 100 проёмов.')
    if (lengthInput.value !== lengthInput.defaultValue) return message('Сначала примените длину стены.')
    let pending
    try {
      pending = pendingWallLayout()
      if (pending) validateWallLayout(pending.wallWidths, pending.wallSides)
    } catch (error) { return message(error.message) }
    const from = entry.points[selectedWall]
    const to = entry.points[(selectedWall + 1) % entry.points.length]
    const length = length2d(from, to)
    const w = kind === 'door' ? 0.9 : 1.2
    const base = { from: from.node, to: to.node }
    const occupied = draft.openings.map((item) => plannerOpeningInterval(item, base, length))
      .filter(Boolean).sort((a, b) => a[0] - b[0])
    const bounds = plannerOpeningBounds(pending || draft, plannerWallRooms(draft.rooms, base), from, to)
    const offset = plannerFreeOpening(bounds, occupied, w)
    if (offset === null) return message('Между внутренними углами и другими проёмами нет свободного участка шириной ' + w + ' м.')
    const item = {
      ...base, id: uid(), kind, w, offset,
      h: kind === 'door' ? 2.1 : 1.4, swing: 1, inside: plannerWinding(entry.points),
    }
    storeOpenings([...draft.openings, item], item.id, pending)
  }

  function deleteOpening() {
    if (opening()) storeOpenings(draft.openings.filter((entry) => entry.id !== selectedOpening), null)
  }

  for (const button of panel.querySelectorAll('[data-new-opening]')) {
    button.onclick = () => addOpening(button.dataset.newOpening)
  }
  function editedOpenings() {
    const item = opening()
    const updated = {
      ...item, w: openingWidth.valueAsNumber, h: openingHeight.valueAsNumber,
      offset: openingAnchor.value === 'to'
        ? activeFace.end - openingOffset.valueAsNumber - openingWidth.valueAsNumber
        : activeFace.start + openingOffset.valueAsNumber,
      surveyNote:get('[name=opening-note]').value.trim(),
    }
    if (Math.abs(updated.offset - item.offset) < 1e-9) updated.offset = item.offset
    if (Math.abs(updated.offset) < 1e-9) updated.offset = 0
    const sill = get('[name=opening-sill]')
    if (item.kind === 'window') updated.sill = sill.value === '' ? null : sill.valueAsNumber
    else {
      updated.swing = Number(openingSwing.value)*item.inside*openingRoomSide
      updated.hinge = openingHinge.value
    }
    return draft.openings.map((entry) => entry === item ? updated : entry)
  }

  get('[data-update-opening]').onclick = () => {
    if (opening()) storeOpenings(editedOpenings(), selectedOpening)
  }
  get('[data-done-opening]').onclick = () => activate(activeRoom)
  get('[data-delete-opening]').onclick = deleteOpening

  function printPlan() {
    let plan
    try { plan = validatedPlan() } catch (error) { return message(error.message) }
    const rooms = plan.rooms.filter((entry) => entry.closed)
    const sheet = window.open('', '_blank')
    if (!sheet) return message('Разрешите открытие окна для печати плана.')
    sheet.opener = null
    const doc = sheet.document
    doc.title = active.name + ' — ' + variantName
    doc.documentElement.lang = 'ru'
    doc.body.className = 'planner-print'
    const heading = doc.createElement('h1')
    heading.textContent = doc.title
    const note = doc.createElement('p')
    const drawing = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    drawing.setAttribute('class', 'planner-board')
    drawWorkSheet(drawing, plan, plan, 'layout')
    note.textContent = new Date().toLocaleDateString('ru-RU') + ' · Подгонка под лист · ' + drawingLegend(drawing, plan)
    const scaleText=plannerScaleText(plannerSourceScale(plan))
    const sourceNote=doc.createElement('p')
    sourceNote.textContent=scaleText?'Масштаб подложки. '+scaleText:''
    sourceNote.hidden=!scaleText
    const table = doc.createElement('table')
    for (const values of [
      ['Помещение', 'Пол, м²', 'Периметр, м', 'Стены без проёмов, м²', 'Плинтус, м'],
      ...rooms.map((entry) => { const m = sheetMetrics(plan, entry); return [entry.name, m.floor, m.perimeter, m.walls, m.baseboard] }),
    ]) {
      const row = table.insertRow()
      for (const value of values) row.insertCell().textContent = value
    }
    const print = doc.createElement('button')
    print.textContent = 'Печать / Сохранить в PDF'
    print.onclick = () => sheet.print()
    doc.body.append(print, heading, note, sourceNote, drawing, table)
    const css = doc.createElement('link')
    css.rel = 'stylesheet'
    css.href = new URL('planner.css', document.baseURI).href
    print.disabled = true
    css.onload = () => { print.disabled = false }
    doc.head.append(css)
  }
  function validateWallLayout(next, sides) {
    plannerCheckOpenings(draft.rooms, draft.openings, { wallWidths: next, wallSides: sides })
    for (const r of draft.rooms.filter((r) => r.closed)) {
      const points = plannerInsidePoints(r, next, sides)
      const stats = polygonStats(points, 1)
      const openings = draft.openings.filter((o) => plannerSharesWall(r, { node: o.from }, { node: o.to }))
      roomMetrics(stats.floor, stats.perimeter, r.height, openings.map((o) => ({ ...o, count: 1 })))
    }
    const changed = new Set(draft.rooms.filter(room => room.closed && room.points.some((a,i) => {
      const key = plannerWallKey(a,room.points[(i+1)%room.points.length])
      return draft.wallWidths?.[key] !== next?.[key] || draft.wallSides?.[key] !== sides?.[key]
    })).map(room=>room.id))
    plannerCheckRoomOverlap({ ...draft, wallWidths:next, wallSides:sides },changed)
  }
  function commitWallLayout(next, sides) {
    validateWallLayout(next, sides)
    remember()
    draft.wallWidths = next
    draft.wallSides = sides
    message()
  }
  get('[data-align-room]').onclick = () => {
    const current = room()
    if (!current?.closed) return
    const sides = { ...draft.wallSides }
    const winding = plannerWinding(current.points)
    current.points.forEach((a, index) => {
      const b = current.points[(index + 1) % current.points.length]
      const key = plannerWallKey(a, b)
      if (draft.wallWidths?.[key]) sides[key] = winding > 0 ? b.node : a.node
    })
    try {
      commitWallLayout(draft.wallWidths, sides)
      render()
      message('Площадь комнаты рассчитана по обведённому контуру.')
    } catch (error) { message(error.message) }
  }
  function pendingWallLayout() {
    const entry = room()
    if (!entry?.closed || selectedWall === null) return
    const key = plannerWallKey(entry.points[selectedWall], entry.points[(selectedWall + 1) % entry.points.length])
    const input = get('[name=wall-width]')
    input.setCustomValidity('')
    const value = input.valueAsNumber
    const old = draft.wallWidths || {}
    try {
      if (!Number.isInteger(value) || value < 0 || value > 2000) throw Error('Введите толщину от 0 до 2000 мм.')
      const a = entry.points[selectedWall], b = entry.points[(selectedWall + 1) % entry.points.length]
      const placement = get('[name=wall-side]').value
      if (value === (old[key] || 0) && (!value || placement === wallPlacement(entry, a, b, draft))) return
      const sides = { ...draft.wallSides }
      if (!value || placement === 'center') delete sides[key]
      else {
        const direction = plannerWinding(entry.points) * (placement === 'outside' ? -1 : 1)
        sides[key] = direction > 0 ? a.node : b.node
      }
      const next = { ...old, [key]: value }
      return { wallWidths: next, wallSides: sides }
    } catch (error) {
      input.setCustomValidity(error.message)
      input.reportValidity()
      throw error
    }
  }
  function applyWallWidth() {
    const layout = pendingWallLayout()
    if (!layout) return message()
    try {
      commitWallLayout(layout.wallWidths, layout.wallSides)
    } catch (error) {
      const wall = error.plannerWall
      let text = error.message
      if (wall) {
        const entry = room()
        const key = plannerWallKey(entry.points[selectedWall], entry.points[(selectedWall + 1) % entry.points.length])
        const value = layout.wallWidths[key]
        const closed = draft.rooms.filter(r => r.closed)
        const limit = plannerWallWidthLimit(closed, draft.wallWidths, key, value, layout.wallSides)
        text = plannerWidthFailure(wall, value, { room: entry, index: selectedWall }, limit)
      }
      widthInput.setCustomValidity(text)
      widthInput.reportValidity()
      throw Error(text)
    }
    render()
  }
  const lengthInput = get('[name=wall-length]')
  function applyWallLength() {
    const current = room()
    if (!current?.closed || selectedWall === null || lengthInput.value === lengthInput.defaultValue) return
    const length = lengthInput.valueAsNumber
    if (!Number.isFinite(length) || length < 0.02) throw Error('Введите длину стены от 0,02 м.')
    const start = current.points[selectedWall], end = current.points[(selectedWall + 1) % current.points.length]
    const [fixed, moving] = get('[name=wall-anchor]').value === 'end' ? [end,start] : [start,end]
    const factor = length / length2d(fixed,moving)
    const point = { x:fixed.x+(moving.x-fixed.x)*factor, y:fixed.y+(moving.y-fixed.y)*factor }
    if (!applyNodeMove(new Map([[moving.node,point]]))) throw Error(status.textContent)
  }
  get('[data-apply-length]').onclick = () => {
    const pendingWidth = widthInput.value
    const pendingSide = get('[name=wall-side]').value
    try { applyWallLength() } catch (error) { message(error.message) }
    widthInput.value = pendingWidth
    get('[name=wall-side]').value = pendingSide
  }
  lengthInput.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); get('[data-apply-length]').click() }
  }
  const splitInput = get('[name=split-mm]')
  get('[data-split-wall]').onclick = () => {
    const current = room()
    if (!current?.closed || selectedWall === null) return
    const a = current.points[selectedWall], b = current.points[(selectedWall + 1) % current.points.length]
    try {
      const next = splitPlannerWall(draft, a, b, splitInput.valueAsNumber / 1000, uid())
      remember()
      draft = next
      selected = selectedWall + 1
      selectedWall = null
      render()
      message('Точка ' + (selected + 1) + ' добавлена. Для примыкания начните соседнюю комнату с этой точки.')
    } catch (error) { message(error.message) }
  }
  splitInput.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); get('[data-split-wall]').click() }
  }
  const widthInput = get('[name=wall-width]')
  widthInput.oninput = () => widthInput.setCustomValidity('')
  get('[data-apply-width]').onclick = () => {
    const pendingLength = lengthInput.value
    try { applyWallWidth() } catch (error) { message(error.message) }
    lengthInput.value = pendingLength
  }
  widthInput.onkeydown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      get('[data-apply-width]').click()
    }
  }
  get('[data-print-plan]').onclick = printPlan

  const variantList = get('[data-variant-list]')
  const variantField = get('[data-variant-name]')
  function refreshVariants() {
    variantList.replaceChildren(...[{ id: variantId, name: variantName }, ...alternatives].map(
      (item) => new Option(item.name, item.id),
    ))
    variantList.value = variantId
    variantField.value = variantName
  }
  variantField.onchange = () => {
    const value = variantField.value.trim()
    if (!value || alternatives.some((item) => item.name.toLowerCase() === value.toLowerCase())) {
      variantField.value = variantName
      return message('Укажите уникальное название варианта.')
    }
    variantName = value
    saveDraft()
    refreshVariants()
  }
  function changeVariant(copy) {
    try {
      const plan = validatedPlan()
      const current = { id: variantId, name: variantName, plan }
      let next
      if (copy) {
        let n = 1
        const names = new Set([variantName, ...alternatives.map((item) => item.name)].map((s) => s.toLowerCase()))
        while (names.has('вариант ' + n)) n++
        next = { id: uid(), name: 'Вариант ' + n, plan: structuredClone(plan) }
      } else {
        const index = alternatives.findIndex((item) => item.id === variantList.value)
        if (index < 0) return
        next = alternatives.splice(index, 1)[0]
      }
      alternatives.push(current)
      draft = next.plan
      variantId = next.id
      variantName = next.name
      if (copy) saveDraft()
      actions.length = 0
      hideUnderlay = false
      activate(draft.rooms[0]?.id)
      fit()
      refreshVariants()
      message(copy ? 'Копия создана. Теперь можно менять её планировку.' : 'Открыт вариант «' + variantName + '».')
    } catch (error) {
      refreshVariants()
      message(error.message)
    }
  }
  variantList.onchange = () => changeVariant(false)
  get('[data-variant-copy]').onclick = () => changeVariant(true)
  refreshVariants()

  const depthInput = get('[name=neighbor-depth]')
  depthInput.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); get('[data-add-neighbor]').click() }
  }
  get('[data-add-neighbor]').onclick = () => {
    const current = room()
    if (!current?.closed || selectedWall === null || depthInput.disabled) return
    if (draft.rooms.length >= 40) return message('На одном плане можно добавить до 40 комнат.')
    if (lengthInput.value !== lengthInput.defaultValue) return message('Сначала примените длину стены.')
    const depth = depthInput.valueAsNumber
    try {
      if (!Number.isFinite(depth)) throw Error('Введите глубину смежной комнаты в метрах.')
      const pending = pendingWallLayout()
      const layout = pending ? { ...draft, ...pending } : draft
      if (pending) validateWallLayout(layout.wallWidths, layout.wallSides)
      const points = plannerNeighborPoints(layout, current, selectedWall, depth, uid)
      const entry = { id: uid(), name: nextRoomName(), height: current.height, points, closed: true }
      const metrics = measure(entry, layout)
      const rooms = [...draft.rooms,entry]
      plannerCheckOpenings(rooms, draft.openings, layout)
      plannerCheckRoomOverlap({ ...layout, rooms }, new Set([entry.id]))
      remember()
      if (pending) Object.assign(draft, pending)
      draft.rooms.push(entry)
      depthInput.value = ''
      setPanMode(false)
      activate(entry.id)
      fit()
      message('Смежная комната добавлена. Внутри ' + rnd(length2d(points[0], points[1])) + ' × ' + depth + ' м, площадь ' + metrics.floor + ' м².')
    } catch (error) { message(error.message) }
  }
  function nextRoomName() {
    let index = 1
    while (draft.rooms.some(entry => entry.name.trim().toLowerCase() === 'комната ' + index)) index++
    return 'Комната ' + index
  }
  function addRoom() {
    setPanMode(false)
    if (draft.rooms.length >= 40) return message('На одном плане можно добавить до 40 комнат.')
    remember()
    const entry = { id: uid(), name: nextRoomName(), height: 2.7, points: [], closed: false }
    draft.rooms.push(entry)
    activate(entry.id)
    board.focus({ preventScroll: true })
  }
  get('[data-add-room]').onclick = addRoom
  get('[data-start-blank]').onclick = addRoom
  for (const button of panel.querySelectorAll('[data-upload]')) {
    button.onclick = () => get('[name=planner-file]').click()
  }
  get('[data-start-scale]').onclick = startCalibration
  get('[data-delete-room]').onclick = () => {
    if (!room()) return
    remember()
    const index = draft.rooms.findIndex((entry) => entry.id === activeRoom)
    draft.rooms.splice(index, 1)
    const count = draft.openings.length
    draft.openings = draft.openings.filter((item) => plannerWallRooms(draft.rooms, item).length)
    activate(draft.rooms[Math.min(index, draft.rooms.length - 1)]?.id)
    message(count === draft.openings.length
      ? 'Комната удалена. Её можно вернуть кнопкой «Отменить действие».'
      : 'Комната и её отдельные проёмы удалены. Их можно вернуть кнопкой «Отменить действие».')
  }
  get('[data-close-room]').onclick = closeRoom
  get('[data-delete-point]').onclick = () => {
    removePoint()
    board.focus({ preventScroll: true })
  }
  get('[data-move-point]').onclick = () => movePoint({ x: x.valueAsNumber, y: y.valueAsNumber })
  get('[data-undo]').onclick = () => {
    const last = actions.pop()
    if (!last) return
    saveDraft()
    const imageChanged = draft.underlay !== last.underlay
    draft.wallWidths = last.wallWidths
    draft.wallSides = last.wallSides
    draft.rooms = last.rooms
    draft.openings = last.openings
    draft.fixtures = last.fixtures
    draft.materials = last.materials
    draft.underlay = last.underlay
    activate(last.activeRoom)
    selected = last.selected
    selectedWall = last.selectedWall
    selectedOpening = last.selectedOpening
    if (imageChanged) fit()
    render()
  }
  name.onchange = () => {
    if (room() && room().name !== name.value.trim()) {
      remember()
      room().name = name.value.trim()
      render()
    }
  }
  const surveyArea=get('[name=survey-area]'),surveyNote=get('[name=survey-note]')
  surveyArea.onchange=()=>{
    if(!room() || !surveyArea.validity.valid)return
    const value=surveyArea.value===''?null:surveyArea.valueAsNumber
    if(value===(room().surveyArea??null))return
    remember();room().surveyArea=value;render()
  }
  surveyNote.onchange=()=>{
    if(!room() || surveyNote.value.trim()===(room().surveyNote||''))return
    remember();room().surveyNote=surveyNote.value.trim();render()
  }
  height.onchange = () => {
    const entry = room()
    const value = height.valueAsNumber
    if (!entry || entry.height === value) return
    try {
      if (!(value > 0 && value <= 20)) throw Error('Укажите высоту комнаты до 20 м.')
      plannerCheckOpenings(draft.rooms.map((item) => item === entry ? { ...entry, height: value } : item), draft.openings)
    } catch (error) {
      height.value = entry.height
      return message(error.message)
    }
    remember()
    entry.height = value
    message()
    render()
  }
  get('[data-pan]').onclick = () => setPanMode(!panMode)
  get('[data-zoom=out]').onclick = () => zoom(1.25)
  get('[data-zoom=in]').onclick = () => zoom(0.8)
  get('[data-zoom=fit]').onclick = () => { setPanMode(false); fit() }
  get('[data-underlay]').onclick = () => {
    hideUnderlay = !hideUnderlay
    render()
  }
  function startCalibration(verify=false) {
    setPanMode(false)
    if (!draft.underlay) return
    hideUnderlay = false
    calibration = { points: [],verify:verify===true }
    distance.value = calibration.verify?'':draft.underlay.reference?.length || ''
    saveDraft()
    message()
    fit()
    render()
    board.focus({ preventScroll: true })
  }
  get('[data-scale]').onclick = startCalibration
  get('[data-check-scale]').onclick = ()=>startCalibration(true)
  distance.oninput = saveDraft
  get('[data-cancel-scale]').onclick = () => {
    calibration = null
    saveDraft()
    message()
    render()
  }
  function applyScale() {
    const [first, second] = calibration?.points || []
    const length = distance.valueAsNumber
    if (!second) return
    if (!(length >= 0.05 && length <= 100)) return message('Введите фактическую длину отрезка от 0,05 до 100 м.')
    if(calibration.verify){
      remember()
      draft.underlay={...draft.underlay,sizeCheck:{expected:length,measured:length2d(first,second),points:[first,second]}}
      calibration=null
      render()
      message('Контрольный размер сохранён.')
      return
    }
    const ratio = length / length2d(first, second)
    const image = draft.underlay
    const width = image.width * ratio
    if (Math.max(width, width / image.ratio) > 160) return message('Получилась подложка больше 160 м. Проверьте длину или выберите более длинный отрезок.')
    const transform = (point) => ({
      x: first.x + (point.x - first.x) * ratio,
      y: first.y + (point.y - first.y) * ratio,
    })
    remember()
    draft.underlay = { ...image, ...transform(image), width, sizeCheck:null, reference: { points: [first, transform(second)], length } }
    calibration = null
    fit()
    if (!draft.rooms.length) addRoom()
    else render()
    message('Масштаб задан: А–Б = ' + length + ' м.')
  }
  get('[data-apply-scale]').onclick = applyScale
  distance.onkeydown = (event) => {
    if (event.key === 'Enter' && calibration) {
      event.preventDefault()
      applyScale()
    }
  }
  function choosePdfPage(pdf) {
    if(!dialog.open || !panel.isConnected)return null
    const picker=get('[data-pdf-picker]'),select=get('[data-pdf-page]'),preview=get('[data-page-preview]')
    select.replaceChildren(...Array.from({length:pdf.numPages},(_,i)=>new Option((i+1)+' из '+pdf.numPages,String(i+1))))
    picker.hidden=false
    picker.scrollIntoView({block:'nearest'})
    select.focus()
    return new Promise(resolve=>{
      let ticket=0,renderTask
      const ok=get('[data-page-ok]')
      function finish(number){
        ticket++;renderTask?.cancel();picker.hidden=true
        dialog.removeEventListener('close',cancel)
        select.onchange=ok.onclick=get('[data-page-cancel]').onclick=null
        resolve(number)
      }
      const cancel=()=>finish(null)
      async function refresh(){
        const request=++ticket
        renderTask?.cancel()
        ok.disabled=true
        preview.hidden=true
        try{
          const page=await pdf.getPage(Number(select.value))
          if(request!==ticket)return
          const unit=page.getViewport({scale:1}),viewport=page.getViewport({scale:520/Math.max(unit.width,unit.height)})
          const buffer=document.createElement('canvas')
          buffer.width=Math.ceil(viewport.width);buffer.height=Math.ceil(viewport.height)
          renderTask=page.render({canvasContext:buffer.getContext('2d'),viewport})
          await renderTask.promise
          if(request!==ticket)return
          preview.width=buffer.width;preview.height=buffer.height
          preview.getContext('2d').drawImage(buffer,0,0)
          preview.hidden=false;ok.disabled=false
        }catch(error){if(request===ticket)message(error.message||'Не удалось показать страницу.')}
      }
      dialog.addEventListener('close',cancel,{once:true})
      select.onchange=refresh;ok.onclick=()=>finish(Number(select.value))
      get('[data-page-cancel]').onclick=cancel
      refresh()
    })
  }
  get('[name=planner-file]').onchange = async (event) => {
    const input = event.target
    const [file] = input.files
    if (!file) return
    loading = input.disabled = true
    render()
    message('Загружаем подложку…')
    try {
      const image = await plannerUnderlay(file,choosePdfPage)
      if(!image || !panel.isConnected || !dialog.open){message();return}
      remember()
      draft.underlay = { ...image, width: Math.min(11, 7 * image.ratio), x: 0.5, y: 0.5 }
      startCalibration()
      if (image.pageNumber) message('Загружена страница PDF № '+image.pageNumber+'. Укажите известный отрезок для масштаба.')
    } catch (error) {
      message(error.message || 'Не удалось прочитать файл.')
    } finally {
      loading = input.disabled = false
      input.value = ''
      render()
    }
  }

  fit()
  activate(activeRoom)
  findDrafts().catch(() => draftNotice('На этом устройстве недоступно восстановление черновиков.'))
  const resize = new ResizeObserver(draw)
  resize.observe(board)
  dialog.addEventListener('close', () => resize.disconnect(), { once: true })
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-apartment-plan]')) openApartmentPlanner()
})
