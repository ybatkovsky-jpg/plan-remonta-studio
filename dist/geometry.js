const rnd = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000
const length2d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
function polygonStats(points, scale) {
  if (points.length < 3 || !(scale > 0)) throw Error('Задайте масштаб и минимум три угла комнаты.')
  let area = 0,
    perimeter = 0
  const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length]
    if (length2d(a, b) < 0.00001) throw Error('Две вершины совпадают.')
    for (let k = i + 2; k < points.length; k++) {
      if (i === 0 && k === points.length - 1) continue
      const c = points[k],
        d = points[(k + 1) % points.length]
      if (
        Math.min(a.x, b.x) <= Math.max(c.x, d.x) &&
        Math.min(c.x, d.x) <= Math.max(a.x, b.x) &&
        Math.min(a.y, b.y) <= Math.max(c.y, d.y) &&
        Math.min(c.y, d.y) <= Math.max(a.y, b.y) &&
        side(a, b, c) * side(a, b, d) <= 0 &&
        side(c, d, a) * side(c, d, b) <= 0
      )
        throw Error('Контур пересекает сам себя.')
    }
    area += a.x * b.y - b.x * a.y
    perimeter += length2d(a, b)
  }
  area = (Math.abs(area) / 2) * scale ** 2
  if (area < 0.01) throw Error('Проверьте контур комнаты.')
  return { floor: area, perimeter: perimeter * scale }
}
// Compare open interiors. Shared edges and corners alone do not add floor area.
function polygonsOverlap(first, second) {
  const epsilon = 1e-8
  const delta = (a,b) => ({x:b.x-a.x,y:b.y-a.y})
  const cross = (a,b) => a.x*b.y-a.y*b.x
  const dot = (a,b) => a.x*b.x+a.y*b.y
  function inside(p, ring) {
    let count = false
    for (const [i,a] of ring.entries()) {
      const b = ring[(i+1)%ring.length], edge = delta(a,b)
      if (Math.abs(cross(edge,delta(a,p))) <= epsilon * length2d(a,b) &&
          dot(delta(a,p),delta(b,p)) <= epsilon*epsilon) return false
      if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y)) count = !count
    }
    return count
  }
  const winding = ring => Math.sign(ring.reduce((sum,p,i) => sum+cross(p,ring[(i+1)%ring.length]),0))
  const sameWinding = winding(first) === winding(second)
  if (first.some(p => inside(p,second)) || second.some(p => inside(p,first))) return true
  function crossesInterior(source,target) {
    for (const [i,a] of source.entries()) {
      const b = source[(i+1)%source.length], ab = delta(a,b)
      const length = length2d(a,b)
      const cuts = [0,1]
      for (const [j,c] of target.entries()) {
        const d = target[(j+1)%target.length], cd = delta(c,d), ac = delta(a,c)
        const divisor = cross(ab,cd)
        if (Math.abs(divisor) <= epsilon * length * length2d(c,d)) {
          if (Math.abs(cross(ab,ac)) > epsilon * length) continue
          const u = dot(ac,ab)/(length*length), v = dot(delta(a,d),ab)/(length*length)
          // Coincident edges facing the same interior side imply positive shared area.
          if (sameWinding === (v > u) && Math.min(1,Math.max(u,v))-Math.max(0,Math.min(u,v)) > epsilon/length)
            return true
          for (const t of [u,v]) if (t > 0 && t < 1) cuts.push(t)
        } else {
          const t = cross(ac,cd)/divisor, u = cross(ac,ab)/divisor
          if (t > 0 && t < 1 && u >= -epsilon && u <= 1+epsilon) cuts.push(t)
        }
      }
      cuts.sort((u,v)=>u-v)
      for (let j=1; j<cuts.length; j++) {
        if ((cuts[j]-cuts[j-1])*length <= epsilon) continue
        const t = (cuts[j]+cuts[j-1])/2
        if (inside({x:a.x+ab.x*t,y:a.y+ab.y*t},target)) return true
      }
    }
    return false
  }
  return crossesInterior(first,second) || crossesInterior(second,first)
}
function roomMetrics(floor, perimeter, height, openings) {
  const deduction = openings.reduce((n, o) => n + o.w * o.h * o.count, 0),
    doors = openings.reduce((n, o) => n + (o.kind === 'door' ? o.w * o.count : 0), 0)
  if (deduction > perimeter * height || doors > perimeter || openings.some((o) => o.h > height))
    throw Error('Проверьте размеры проёмов и высоту помещения.')
  return {
    floor: rnd(floor),
    ceiling: rnd(floor),
    perimeter: rnd(perimeter),
    walls: rnd(perimeter * height - deduction),
    baseboard: rnd(perimeter - doors),
  }
}
function measuredRoom(input) {
  const positive = (n) => Number.isFinite(n) && n > 0
  if (
    !input ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 70 ||
    !positive(input.height)
  )
    throw Error('Укажите название и высоту каждой комнаты.')
  if (!Array.isArray(input.openings) || input.openings.length > 100) throw Error('Проверьте список проёмов.')
  const openings = input.openings.map((o) => {
    if (
      !o ||
      !['door', 'window'].includes(o.kind) ||
      !positive(o.w) ||
      !positive(o.h) ||
      !Number.isSafeInteger(o.count) ||
      o.count < 1
    )
      throw Error('Укажите размеры и количество дверей и окон.')
    return { kind: o.kind, w: o.w, h: o.h, count: o.count }
  })
  let size, shape
  if (input.mode === 'rectangle') {
    const { width, depth } = input
    if (!positive(width) || !positive(depth)) throw Error('Укажите длину и ширину комнаты.')
    size = { floor: width * depth, perimeter: 2 * (width + depth) }
    shape = { mode: 'rectangle', width, depth }
  } else {
    if (
      input.mode !== 'polygon' ||
      !Array.isArray(input.points) ||
      input.points.length < 3 ||
      input.points.length > 512 ||
      !input.points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    )
      throw Error('Проверьте контур комнаты.')
    const points = input.points.map(({ x, y }) => ({ x, y }))
    size = polygonStats(points, 1)
    shape = { mode: 'polygon', points }
  }
  const metrics = roomMetrics(size.floor, size.perimeter, input.height, openings)
  if (!Object.values(metrics).every((n) => Number.isFinite(n) && n >= 0) || metrics.floor <= 0)
    throw Error('Проверьте габариты помещения.')
  return { name: input.name.trim(), ...shape, height: input.height, openings, metrics }
}
globalThis.repairGeometry = { measuredRoom, rnd }
