import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Толщина стены в планировщике: пользователь задал толщину и получил «внутренний контур комнаты
// исчезает» без пояснения. Причины: случайный угол в нескольких сантиметрах от соседнего и
// промежуточная точка на почти прямой стене. Сообщение должно назвать мешающую стену и предел.
let nodeSequence = 0
const planner = runInNewContext(
  readFileSync(new URL('../dist/geometry.js', import.meta.url), 'utf8') + String.fromCharCode(10) +
  readFileSync(new URL('../dist/planner.js', import.meta.url), 'utf8') +
    '\n;({ plannerDocument, plannerInsidePoints, plannerWallKey, plannerWallWidthLimit, plannerWidthFailure, plannerShortWallNote })',
  { document: { addEventListener() {} }, structuredClone, uid: () => 'node-' + ++nodeSequence },
)
const { plannerDocument, plannerInsidePoints, plannerWallKey, plannerWallWidthLimit, plannerWidthFailure, plannerShortWallNote } = planner
const roomOf = (name, pairs) => plannerDocument({ version: 2, rooms: [
  { name, closed: true, points: pairs.map(([x, y]) => ({ x, y })) },
] }).rooms[0]
const widthsFor = (room, index, value) => ({ [plannerWallKey(room.points[index], room.points[(index + 1) % room.points.length])]: value })
const everyWidth = (room, value) => Object.assign({}, ...room.points.map((_, index) => widthsFor(room, index, value)))
const failure = (room, widths) => {
  try {
    plannerInsidePoints(room, widths)
    return null
  } catch (error) {
    return error
  }
}
const area = (points) => Math.abs(points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length]
  return sum + point.x * next.y - next.x * point.y
}, 0)) / 2
// Комната 4 × 3 м с уступом 0,3 × 0,3 м в углу: короткая стенка перпендикулярна толстой стене.
const stepped = () => roomOf('Кухня', [[0, 0], [4, 0], [4, 3], [0.3, 3], [0.3, 2.7], [0, 2.7]])

test('короткая стенка: сообщение называет комнату, стену и её длину', () => {
  const room = stepped()
  const error = failure(room, widthsFor(room, 2, 600))
  assert.ok(error, 'толщина 600 мм рядом со стенкой 0,3 м не помещается')
  assert.equal(error.message, 'Толщина не помещается: стена между углами 4 и 5 в комнате «Кухня» длиной 0,3 м.')
  assert.deepEqual(Object.keys(error.plannerWall), ['room', 'index', 'length'])
})

test('после неудачной толщины сказано, какая стена мешает и какой предел', () => {
  const room = stepped()
  const { plannerWall } = failure(room, widthsFor(room, 2, 600))
  assert.equal(
    plannerWidthFailure(plannerWall, 600, { room, index: 2 }, 598),
    'Толщина 600 мм не помещается: стена между углами 4 и 5 в комнате «Кухня» длиной всего 0,3 м. ' +
      'Для выбранной стены не больше 598 мм. Если один из углов 4 и 5 поставлен случайно — ' +
      'выберите его и нажмите «Удалить точку».',
  )
})

test('наибольшая толщина для стены: сам предел проходит, чуть больше — нет', () => {
  const room = stepped()
  const key = plannerWallKey(room.points[2], room.points[3])
  const limit = plannerWallWidthLimit([room], {}, key, 600)
  assert.equal(failure(room, { [key]: limit }), null, 'предел помещается')
  assert.ok(failure(room, { [key]: limit + 2 }), 'на 2 мм больше предела — уже нет')
  assert.ok(limit >= 590 && limit <= 598, 'предел около удвоенной длины стенки: ' + limit)
  assert.equal(plannerWallWidthLimit([room], {}, key, 400), 400, 'если запрошенная толщина помещается, она и остаётся')
})

test('обычная комната 4 × 3 м: толщина до 2000 мм на любой стене проходит', () => {
  const room = roomOf('', [[0, 0], [4, 0], [4, 3], [0, 3]])
  for (let index = 0; index < 4; index++) {
    assert.equal(failure(room, widthsFor(room, index, 2000)), null, 'стена ' + index)
    assert.equal(plannerWallWidthLimit([room], {}, plannerWallKey(room.points[index], room.points[(index + 1) % 4]), 2000), 2000)
  }
})

test('замыкающая стена 0,6 м: названа углами N и 1, совет — уменьшить толщину', () => {
  // Замыкающая стена — 0,6 м: комната нарисована от угла (0,3; 0) к углу (0; 0).
  const room = roomOf('', [[0.6, 0], [4.6, 0], [4.6, 3], [0, 3], [0, 0]])
  const error = failure(room, widthsFor(room, 3, 2000))
  assert.ok(error)
  assert.equal(error.message, 'Толщина не помещается: стена между углами 5 и 1 длиной 0,6 м.')
  const limit = plannerWallWidthLimit([room], {}, plannerWallKey(room.points[3], room.points[4]), 2000)
  assert.equal(limit, 1198)
  assert.equal(
    plannerWidthFailure(error.plannerWall, 2000, { room, index: 3 }, limit),
    'Толщина 2000 мм не помещается: стена между углами 5 и 1 длиной всего 0,6 м. ' +
      'Для выбранной стены не больше 1198 мм. Уменьшите толщину.',
  )
})

test('толщина задана самой короткой стене: предел относится к ней', () => {
  const room = roomOf('Кладовка', [[0, 0], [0.3, 0], [0.3, 3], [0, 3]])
  const error = failure(room, everyWidth(room, 700))
  assert.equal(error.message, 'Толщина не помещается: стена между углами 1 и 2 в комнате «Кладовка» длиной 0,3 м.')
  assert.equal(
    plannerWidthFailure(error.plannerWall, 700, { room, index: 0 }, 298),
    'Толщина 700 мм не помещается: стена между углами 1 и 2 в комнате «Кладовка» длиной всего 0,3 м. ' +
      'Для неё не больше 298 мм. Если один из углов 1 и 2 поставлен случайно — выберите его и нажмите «Удалить точку».',
  )
})

test('после замыкания подсказка предупреждает о стенке короче 30 см', () => {
  const sliver = roomOf('', [[0, 0], [4, 0], [4, 3], [0.12, 3], [0, 3]])
  assert.equal(
    plannerShortWallNote(sliver),
    'Стена между углами 4 и 5 длиной всего 0,12 м. Если один из этих углов поставлен случайно — выберите его и нажмите «Удалить точку».',
  )
  assert.equal(plannerShortWallNote(roomOf('', [[0, 0], [4, 0], [4, 3], [0, 3]])), '')
})

test('промежуточная точка на почти прямой стене не мешает толщине', () => {
  // Нижняя стена 8 м поставлена двумя точками с отклонением 1 и 5 см: это одна стена, а не препятствие.
  for (const [kink, deviation] of [[0.05, 5], [0.01, 1]]) {
    const room = roomOf('Гостиная', [[0, 0], [4, kink], [8, 0], [8, 3], [0, 3]])
    assert.equal(failure(room, widthsFor(room, 0, 400)), null, 'толщина 400 мм на первом участке, отклонение ' + deviation + ' см')
    assert.equal(failure(room, widthsFor(room, 1, 400)), null, 'толщина 400 мм на втором участке, отклонение ' + deviation + ' см')
    assert.equal(failure(room, { ...widthsFor(room, 0, 400), ...widthsFor(room, 1, 100) }), null, 'разная толщина участков')
    const inner = plannerInsidePoints(room, widthsFor(room, 0, 400))
    assert.equal(inner.length, 6, 'у стыка появляется торец толстой стены, отклонение ' + deviation + ' см')
    assert.ok(Math.abs(inner[1].y - (0.2 + kink)) < 1e-3 && inner[1].x > 3.99 && inner[1].x < 4, 'торец стоит у стыка: ' + inner[1].x + ', ' + inner[1].y)
    assert.ok(Math.abs(inner[2].x - 4) < 1e-9 && Math.abs(inner[2].y - kink) < 1e-9, 'дальше контур идёт по тонкому участку')
    assert.ok(Math.abs(area(inner) - (area(room.points) - 0.8)) < 0.02, 'площадь меньше на полосу 4 × 0,2 м под толстой стеной: ' + area(inner))
  }
})

test('настоящий угол не затронут: узкий выступ тоньше стены по-прежнему не помещается', () => {
  const room = roomOf('Шип', [[0, 0], [4, 0], [4, 3], [2.1, 3], [2, 6], [1.9, 3], [0, 3]])
  const error = failure(room, everyWidth(room, 400))
  assert.equal(error.message, 'Толщина не помещается: стена между углами 4 и 5 в комнате «Шип» длиной 3 м.')
})
