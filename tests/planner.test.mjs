import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import '../dist/geometry.js'

const { measuredRoom } = globalThis.repairGeometry
const points = (pairs) => pairs.map(([x, y]) => ({ x, y }))
const door = { kind: 'door', w: 0.9, h: 2.1, count: 1 }
const window = { kind: 'window', w: 1.2, h: 1.4, count: 1 }
const measure = (pairs, openings = []) =>
  measuredRoom({ name: 'Комната', mode: 'polygon', points: points(pairs), height: 2.7, openings }).metrics
const rectangle = (left, right, depth) => [[left, 0], [right, 0], [right, depth], [left, depth]]

test('контрольный план 1: комната 4 × 3 м с дверью', () => {
  assert.deepEqual(measure(rectangle(0, 4, 3), [door]), {
    floor: 12, ceiling: 12, perimeter: 14, walls: 35.91, baseboard: 13.1,
  })
})

test('контрольный план 2: общий участок смещён с 3 до 3,5 м', () => {
  const rooms = (partition) => [
    measure(rectangle(0, partition, 4), [door]),
    measure(rectangle(partition, 8, 4), [door, window]),
  ]
  assert.deepEqual(rooms(3), [
    { floor: 12, ceiling: 12, perimeter: 14, walls: 35.91, baseboard: 13.1 },
    { floor: 20, ceiling: 20, perimeter: 18, walls: 45.03, baseboard: 17.1 },
  ])
  assert.deepEqual(rooms(3.5), [
    { floor: 14, ceiling: 14, perimeter: 15, walls: 38.61, baseboard: 14.1 },
    { floor: 18, ceiling: 18, perimeter: 17, walls: 42.33, baseboard: 16.1 },
  ])
})

test('контрольный план 3: комната с диагональной стеной', () => {
  assert.deepEqual(measure([[0, 0], [5, 0], [5, 1], [2, 5], [0, 5]]), {
    floor: 19, ceiling: 19, perimeter: 18, walls: 48.6, baseboard: 18,
  })
})

let nodeSequence = 0
const planner = runInNewContext(
  readFileSync(new URL('../dist/geometry.js', import.meta.url), 'utf8') + String.fromCharCode(10) +
  readFileSync(new URL('../dist/planner.js', import.meta.url), 'utf8') +
    '\n;({ plannerDocument, plannerMoveNodes, plannerSharesWall, plannerWinding, plannerWallRooms, plannerCheckOpenings, plannerDoorPath, plannerOpeningRoomSide })',
  { document: { addEventListener() {} }, structuredClone, uid: () => 'node-' + ++nodeSequence },
)

test('дверь рисуется с любого края проёма по обе стороны стены', () => {
  const door = { w: 0.9, inside: 1, swing: 1 }
  assert.equal(planner.plannerDoorPath(door), 'M0 0 V0.9 A0.9 0.9 0 0 0 0.9 0')
  assert.equal(planner.plannerDoorPath({ ...door, swing: -1 }), 'M0 0 V-0.9 A0.9 0.9 0 0 1 0.9 0')
  assert.equal(planner.plannerDoorPath({ ...door, hinge: 'to' }), 'M0.9 0 V0.9 A0.9 0.9 0 0 1 0 0')
  assert.equal(planner.plannerDoorPath({ ...door, hinge: 'to', swing: -1 }), 'M0.9 0 V-0.9 A0.9 0.9 0 0 0 0 0')
})

test('со стороны каждой комнаты общая дверная створка открывается в своё помещение', () => {
  const left = { points:points(rectangle(0, 3, 4)) }, right = { points:points(rectangle(3, 8, 4)) }
  assert.equal(planner.plannerOpeningRoomSide(left, 1, 2), 1)
  assert.equal(planner.plannerOpeningRoomSide(right, 0, 3), -1)
  left.points.reverse()
  assert.equal(planner.plannerOpeningRoomSide(left, 2, 1), 1)
})

test('старый план получает общие узлы, перегородка двигается у обеих комнат', () => {
  const saved = {
    version: 2,
    rooms: [
      { closed: true, points: points(rectangle(0, 3, 4)) },
      { closed: true, points: points(rectangle(3, 8, 4)) },
    ],
  }
  const plan = planner.plannerDocument(saved)
  const [left, right] = plan.rooms
  const [start, end] = left.points.slice(1, 3)
  assert.equal(plan.version, 3)
  assert.equal(saved.rooms[0].points[1].node, undefined)
  assert.equal(planner.plannerSharesWall(right, start, end), true)
  const updated = planner.plannerMoveNodes(plan.rooms, new Map([
    [start.node, { x: 3.5, y: start.y }],
    [end.node, { x: 3.5, y: end.y }],
  ]))
  assert.equal(updated[0].points[1].x, 3.5)
  assert.equal(updated[1].points[0].x, 3.5)
  assert.equal(updated[0].points[2].x, 3.5)
  assert.equal(updated[1].points[3].x, 3.5)
  assert.equal(left.points[1].x, 3)
  assert.equal(planner.plannerSharesWall(updated[1], updated[0].points[1], updated[0].points[2]), true)
})

test('одно касание в углу не считается общей перегородкой', () => {
  const plan = planner.plannerDocument({
    version: 2,
    rooms: [
      { closed: true, points: points(rectangle(0, 3, 4)) },
      { closed: true, points: points([[3, 4], [6, 4], [6, 7], [3, 7]]) },
    ],
  })
  const [left, right] = plan.rooms
  assert.equal(left.points[2].node, right.points[0].node)
  assert.equal(planner.plannerSharesWall(right, left.points[1], left.points[2]), false)
  assert.equal(planner.plannerWinding(left.points), -planner.plannerWinding([...left.points].reverse()))
})

test('дверь относится к обеим комнатам, а положение окна считается с любого конца стены', () => {
  const { rooms } = planner.plannerDocument({
    version: 2,
    rooms: [
      { closed: true, height: 2.7, points: points(rectangle(0, 3, 4)) },
      { closed: true, height: 2.7, points: points(rectangle(3, 8, 4)) },
    ],
  })
  const [a, b] = rooms[0].points.slice(1, 3)
  const sharedDoor = { kind: 'door', from: a.node, to: b.node, offset: 1, w: 0.9, h: 2.1 }
  const reversedWindow = { kind: 'window', from: b.node, to: a.node, offset: 2, w: 1.2, h: 1.4 }
  assert.equal(planner.plannerWallRooms(rooms, sharedDoor).length, 2)
  assert.doesNotThrow(() => planner.plannerCheckOpenings(rooms, [sharedDoor]))
  assert.throws(() => planner.plannerCheckOpenings(rooms, [sharedDoor, reversedWindow]), /пересекаются/)
  assert.throws(() => planner.plannerCheckOpenings(rooms, [{ ...sharedDoor, offset: 3.5 }]), /не помещается/)
  assert.throws(() => planner.plannerCheckOpenings(rooms, [{ ...sharedDoor, h: 2.8 }]), /высоту комнаты/)
  const shortened = planner.plannerMoveNodes(rooms, new Map([[b.node, { x: 3, y: 1.7 }]]))
  assert.throws(() => planner.plannerCheckOpenings(shortened, [sharedDoor]), /не помещается/)
})
