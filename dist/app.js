const cities = [
  'Владивосток',
  'Хабаровск',
  'Москва',
  'Санкт-Петербург',
  'Екатеринбург',
  'Казань',
  'Новосибирск',
  'Краснодар',
]
const trades = [
  ['◫', 'Стяжка пола', 'Черновые работы'],
  ['▤', 'Укладка ламината', 'Чистовая отделка'],
  ['≋', 'Тёплый пол', 'Инженерные системы'],
  ['▧', 'Штукатурка стен', 'Черновые работы'],
  ['ϟ', 'Электрика', 'Инженерные системы'],
  ['⌘', 'Инженерные системы', 'Инженерные системы'],
  ['▱', 'Натяжные потолки', 'Чистовая отделка'],
  ['▦', 'Плитка', 'Чистовая отделка'],
  ['♧', 'Сантехника', 'Инженерные системы'],
  ['❄', 'Кондиционирование', 'Инженерные системы'],
  ['≋', 'Вентиляция', 'Инженерные системы'],
  ['✎', 'Дизайн интерьера', 'Проектирование'],
  ['▦', 'Корпусная мебель', 'Изготовление и монтаж'],
  ['⊞', 'Окна', 'Изготовление и монтаж'],
  ['▯', 'Двери', 'Изготовление и монтаж'],
]
trades.push(
  ...[
    ['▧', 'Обмерный план', 'Обмеры и проектирование'],
    ['▧', 'Архитектурный проект', 'Обмеры и проектирование'],
    ['▧', 'Проект инженерных сетей', 'Обмеры и проектирование'],
    ['▧', 'Смета и комплектация', 'Обмеры и проектирование'],
    ['▧', 'Технический надзор', 'Обмеры и проектирование'],
    ['▧', 'Авторский надзор', 'Обмеры и проектирование'],
    ['▧', 'Демонтаж отделки', 'Подготовка'],
    ['▧', 'Демонтаж перегородок', 'Подготовка'],
    ['▧', 'Вывоз строительного мусора', 'Подготовка'],
    ['▧', 'Защита помещений', 'Подготовка'],
    ['▧', 'Доставка и подъём материалов', 'Подготовка'],
    ['▧', 'Возведение перегородок', 'Черновые работы'],
    ['▧', 'Кладочные работы', 'Черновые работы'],
    ['▧', 'Гипсокартонные конструкции', 'Черновые работы'],
    ['▧', 'Шпаклёвка', 'Черновые работы'],
    ['▧', 'Наливные полы', 'Черновые работы'],
    ['▧', 'Гидроизоляция помещений', 'Черновые работы'],
    ['▧', 'Звукоизоляция', 'Черновые работы'],
    ['▧', 'Утепление изнутри', 'Черновые работы'],
    ['▧', 'Устройство проёмов', 'Черновые работы'],
    ['▧', 'Укладка паркета', 'Напольные покрытия'],
    ['▧', 'Укладка инженерной доски', 'Напольные покрытия'],
    ['▧', 'Кварцвинил и ПВХ', 'Напольные покрытия'],
    ['▧', 'Линолеум и ковролин', 'Напольные покрытия'],
    ['▧', 'Шлифовка паркета', 'Напольные покрытия'],
    ['▧', 'Монтаж плинтусов', 'Напольные покрытия'],
    ['▧', 'Покраска стен', 'Стены и потолки'],
    ['▧', 'Поклейка обоев', 'Стены и потолки'],
    ['▧', 'Декоративная штукатурка', 'Стены и потолки'],
    ['▧', 'Стеновые панели', 'Стены и потолки'],
    ['▧', 'Мозаика и камень', 'Стены и потолки'],
    ['▧', 'Покраска потолков', 'Стены и потолки'],
    ['▧', 'Подвесные потолки', 'Стены и потолки'],
    ['▧', 'Лепнина и карнизы', 'Стены и потолки'],
    ['▧', 'Электрощиты и защита', 'Электрика и автоматика'],
    ['▧', 'Проводка и розетки', 'Электрика и автоматика'],
    ['▧', 'Монтаж освещения', 'Электрика и автоматика'],
    ['▧', 'Слаботочные сети', 'Электрика и автоматика'],
    ['▧', 'Умный дом', 'Электрика и автоматика'],
    ['▧', 'Охранные системы', 'Электрика и автоматика'],
    ['▧', 'Видеонаблюдение', 'Электрика и автоматика'],
    ['▧', 'Разводка водоснабжения', 'Вода и климат'],
    ['▧', 'Внутренняя канализация', 'Вода и климат'],
    ['▧', 'Радиаторы и отопление', 'Вода и климат'],
    ['▧', 'Водонагреватели', 'Вода и климат'],
    ['▧', 'Фильтрация воды', 'Вода и климат'],
    ['▧', 'Защита от протечек', 'Вода и климат'],
    ['▧', 'Установка душевых и ванн', 'Вода и климат'],
    ['▧', 'Кухни на заказ', 'Мебель и столярные работы'],
    ['▧', 'Встроенные шкафы', 'Мебель и столярные работы'],
    ['▧', 'Гардеробные', 'Мебель и столярные работы'],
    ['▧', 'Сборка мебели', 'Мебель и столярные работы'],
    ['▧', 'Столешницы', 'Мебель и столярные работы'],
    ['▧', 'Монтаж бытовой техники', 'Мебель и столярные работы'],
    ['▧', 'Входные двери', 'Окна, двери и балконы'],
    ['▧', 'Межкомнатные двери', 'Окна, двери и балконы'],
    ['▧', 'Откосы и подоконники', 'Окна, двери и балконы'],
    ['▧', 'Остекление балконов', 'Окна, двери и балконы'],
    ['▧', 'Отделка лоджий', 'Окна, двери и балконы'],
    ['▧', 'Регулировка окон и дверей', 'Окна, двери и балконы'],
    ['▧', 'Послестроительная уборка', 'Завершение ремонта'],
    ['▧', 'Устранение дефектов', 'Завершение ремонта'],
    ['▧', 'Приёмка и обследование', 'Завершение ремонта'],
    ['▧', 'Геология и геодезия', 'Строительство дома', 'house'],
    ['▧', 'Земляные работы', 'Строительство дома', 'house'],
    ['▧', 'Фундамент', 'Строительство дома', 'house'],
    ['▧', 'Возведение несущих стен', 'Строительство дома', 'house'],
    ['▧', 'Перекрытия', 'Строительство дома', 'house'],
    ['▧', 'Стропильная система', 'Строительство дома', 'house'],
    ['▧', 'Кровельные работы', 'Строительство дома', 'house'],
    ['▧', 'Утепление кровли', 'Строительство дома', 'house'],
    ['▧', 'Водосточная система', 'Строительство дома', 'house'],
    ['▧', 'Устройство мансарды', 'Строительство дома', 'house'],
    ['▧', 'Фасадные работы', 'Строительство дома', 'house'],
    ['▧', 'Наружное утепление', 'Строительство дома', 'house'],
    ['▧', 'Цоколь и отмостка', 'Строительство дома', 'house'],
    ['▧', 'Крыльцо и терраса', 'Строительство дома', 'house'],
    ['▧', 'Котельная', 'Инженерия частного дома', 'house'],
    ['▧', 'Автономное отопление', 'Инженерия частного дома', 'house'],
    ['▧', 'Скважина и колодец', 'Инженерия частного дома', 'house'],
    ['▧', 'Септик и очистные сооружения', 'Инженерия частного дома', 'house'],
    ['▧', 'Наружные сети', 'Инженерия частного дома', 'house'],
    ['▧', 'Дренаж и ливневая канализация', 'Инженерия частного дома', 'house'],
    ['▧', 'Молниезащита', 'Инженерия частного дома', 'house'],
    ['▧', 'Дымоходы и камины', 'Инженерия частного дома', 'house'],
    ['▧', 'Планировка участка', 'Участок и благоустройство', 'house'],
    ['▧', 'Озеленение', 'Участок и благоустройство', 'house'],
    ['▧', 'Укладка брусчатки', 'Участок и благоустройство', 'house'],
    ['▧', 'Заборы и ворота', 'Участок и благоустройство', 'house'],
    ['▧', 'Уличное освещение', 'Участок и благоустройство', 'house'],
    ['▧', 'Автополив', 'Участок и благоустройство', 'house'],
    ['▧', 'Навесы и беседки', 'Участок и благоустройство', 'house'],
  ],
)
const allowedTrade = (type, index) => Boolean(trades[index]) && (trades[index][3] !== 'house' || type === 'Дом')
const people = [
  {
    id: 'm1',
    name: 'Алексей Орлов',
    city: cities[0],
    skills: [0, 1, 3, 7, 12, 14],
    rating: 9.8,
    days: 2,
    review: 'Ровная стяжка, аккуратно сдал объект в срок.',
    color: '#8c765f',
  },
  {
    id: 'm2',
    name: 'Дмитрий Волков',
    city: cities[0],
    skills: [2, 4, 5, 8, 9, 10],
    rating: 9.6,
    days: 4,
    review: 'Заранее согласовал схему и показал результат.',
    color: '#667e7b',
  },
  {
    id: 'm3',
    name: 'Анна Белова',
    city: cities[0],
    skills: [6, 11, 7, 1],
    rating: 9.9,
    days: 5,
    review: 'Учла наши пожелания и предложила несколько вариантов.',
    color: '#9b8662',
  },
  {
    id: 'm4',
    name: 'Илья Соколов',
    city: cities[0],
    skills: [0, 3, 4, 8, 13],
    rating: 9.4,
    days: 7,
    review: 'Работа выполнена аккуратно, оставил чистый объект.',
    color: '#6e7c63',
  },
  {
    id: 'm5',
    name: 'Мария Лебедева',
    city: cities[1],
    skills: [11, 0, 1, 3, 6, 7],
    rating: 9.7,
    days: 3,
    review: 'Хорошо спланировала последовательность работ.',
    color: '#9b8662',
  },
  {
    id: 'm6',
    name: 'Михаил Романов',
    city: cities[1],
    skills: [2, 4, 5, 8, 9, 10],
    rating: 9.6,
    days: 4,
    review: 'Все этапы согласованы заранее.',
    color: '#667e7b',
  },
  {
    id: 'm7',
    name: 'Никита Котов',
    city: cities[2],
    skills: [0, 1, 3, 4, 6, 7, 8],
    rating: 9.8,
    days: 2,
    review: 'Понятная смета и чистая работа.',
    color: '#6e7c63',
  },
]
const interiors = [
  { name: 'Кухня с корпусной мебелью', data: 'media/kitchen.jpg' },
  { name: 'Гостиная после отделки', data: 'media/living.jpg' },
  { name: 'Интерьер жилого помещения', data: 'media/interior.jpg' },
]
people.forEach((m, index) => {
  m.photo = { data: 'media/' + m.id + '.jpg' }
  m.portfolio = [interiors[index % 3], interiors[(index + 1) % 3]].map((f, i) => ({ ...f, trade: m.skills[i] }))
})
// Five independent demo profiles per specialty let visitors try every quote tier.
const demoGroups = new Map()
trades.forEach((trade, index) => {
  if (!demoGroups.has(trade[2])) demoGroups.set(trade[2], [])
  demoGroups.get(trade[2]).push(index)
})
const demoFirst = ['Роман', 'Олег', 'Артём', 'Павел', 'Тимур', 'Антон', 'Вадим', 'Сергей', 'Иван', 'Юрий', 'Максим']
const demoLast = [
  'Миронов',
  'Белов',
  'Денисов',
  'Крылов',
  'Титов',
  'Фролов',
  'Серов',
  'Власов',
  'Никитин',
  'Быков',
  'Давыдов',
  'Лапин',
  'Калинин',
]
cities.forEach((city, cityIndex) => {
  ;[...demoGroups.values()].forEach((skills, group) => {
    for (let n = 0; n < 5; n++) {
      const k = group * 5 + n + cityIndex * 13
      people.push({
        id: 'demo-' + cityIndex + '-' + group + '-' + n,
        city,
        skills,
        name: demoFirst[k % demoFirst.length] + ' ' + demoLast[Math.floor(k / demoFirst.length) % demoLast.length],
        rating: Math.round((8.2 + (k % 14) / 10) * 10) / 10,
        days: 1 + (k % 9),
        color: '#627767',
        portfolio: [],
      })
    }
  })
})
const plan = ['Обычный', 'Стандарт', 'Премиум']
const prices = [500, 1490, 2900]
const limits = [1, 3, 5]
const demo = {
  id: 'demo',
  name: 'Квартира на Светланской',
  city: cities[0],
  type: 'Квартира',
  area: 68,
  notes: '',
  files: [],
  jobs: [
    { id: 'a', trade: 0, rooms: [], req: [] },
    { id: 'b', trade: 4, rooms: [], req: [] },
    { id: 'c', trade: 7, rooms: [], req: [] },
  ],
}
const initial = {
  projects: [demo],
  active: 'demo',
  user: { name: 'Демо-профиль', role: 'Заказчик', id: 'local' },
  providers: [],
  tier: 0,
}
let state
try {
  state = JSON.parse(localStorage.getItem('remont-1')) || structuredClone(initial)
} catch {
  state = structuredClone(initial)
}
let page = 'project',
  room = '',
  tradeFilter = '',
  minRating = '',
  dayFilter = '',
  timer
const content = document.querySelector('#content'),
  dialog = document.querySelector('#dialog')
const project = () => state.projects.find((p) => p.id === state.active)
const esc = (x = '') =>
  String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const uid = () => crypto.randomUUID()
const demoIds = new Set(people.map((m) => m.id))
function all() {
  const totals = new Map()
  for (const p of state.projects)
    for (const job of p.jobs)
      if (job.review) {
        const values = totals.get(job.provider) || []
        values.push(job.review.rating)
        totals.set(job.provider, values)
      }
  return [...new Map([...state.providers, ...cloud.directory, ...people].map((m) => [m.id, m])).values()].map((m) => {
    const values = totals.get(m.id) || []
    // Рейтинг из каталога — среднее по нескольким отзывам, поэтому входит в общую оценку с их числом.
    const weight = m.reviews || (m.rating ? 1 : 0)
    const count = values.length + weight
    return {
      ...m,
      rating: count ? (values.reduce((sum, r) => sum + r, 0) + (m.rating || 0) * weight) / count : 0,
      demo: demoIds.has(m.id),
    }
  })
}
const who = (id) => all().find((p) => p.id === id)
const day = (n = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}
const fmt = (date) => new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
const first = (m) => m.available || day(m.days)
const busy = (id, date, except) =>
  (id === state.user.id && market.sent.some((r) => r.selected && r.start <= date && date <= r.end)) ||
  state.projects.some((p) =>
    p.jobs.some((j) => j.id !== except && j.provider === id && j.date <= date && date <= (j.endDate || j.date)),
  )
function nextAvailable(master, from) {
  const periods = master.periods || []
  const free = periods.filter((p) => p.kind === 'free').sort((a, b) => a.start.localeCompare(b.start))
  const blocks = periods.filter((p) => p.kind === 'busy')
  let date = [from, day(), ...(free.length ? [] : [first(master)])].sort().pop()
  while (date <= '9999-12-31') {
    if (free.length) {
      const window = free.find((p) => p.end >= date)
      if (!window) return ''
      if (date < window.start) date = window.start
    }
    const blocked = blocks.find((p) => p.start <= date && date <= p.end)
    if (!blocked && !busy(master.id, date)) return date
    const last = blocked?.end || date
    if (last === '9999-12-31') return ''
    date = nextDay(last)
  }
  return ''
}
function candidates(p, trade = '', rating = 0, date = '') {
  return all()
    .filter(
      (m) =>
        m.city === p.city &&
        m.skills.some((i) => allowedTrade(p.type, i)) &&
        (trade === '' || (allowedTrade(p.type, Number(trade)) && m.skills.includes(Number(trade)))) &&
        m.rating >= Number(rating || 0) &&
        (!date || nextAvailable(m, date) === date),
    )
    .sort((a, b) => b.rating - a.rating)
}
function toast(message) {
  const t = document.querySelector('#toast')
  t.textContent = message
  t.style.display = 'block'
  clearTimeout(timer)
  timer = setTimeout(() => (t.style.display = 'none'), 3600)
}
function save() {
  try {
    if (cloud.owner) persistCloud().catch(() => syncLabel('Локальная копия недоступна · проверьте синхронизацию'))
    else localStorage.setItem(cacheKey, JSON.stringify(state))
    queueCloud()
    return true
  } catch {
    toast('Не удалось сохранить данные. Уменьшите размер файлов.')
    return false
  }
}
function finish(message) {
  if (!save()) throw Error('Не удалось сохранить данные. Уменьшите размер файлов.')
  dialog.close()
  render()
  if (message) toast(message)
}
const nav = [
  ['project', '▣', 'Мои проекты'],
  ['work', '▤', 'Виды работ'],
  ['people', '♙', 'Специалисты'],
  ['board', '▧', 'Заявки'],
  ['inbox', '◉', 'Требует ответа'],
  ['schedule', '▦', 'Таймлайн'],
  ['docs', '▧', 'Документы'],
  ['tariff', '◇', 'Подписка'],
]
const btn = (label, attr, cls = '') =>
  '<button type="button" class="button ' + cls + '" ' + attr + '>' + label + '</button>'
const icon = (x) => '<span class="icon" aria-hidden="true">' + x + '</span>'
const initials = (n) =>
  n
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
const title = (label, desc = '') =>
  '<div class="topline"><div><h1>' +
  label +
  '</h1>' +
  (desc ? '<p class="muted">' + desc + '</p>' : '') +
  '</div></div>'
const info = (m) =>
  m.rating ? '★ ' + m.rating.toFixed(1) + ' / 10' + (m.reviews ? ' · отзывов: ' + m.reviews : '') : 'Новый профиль'
function iso() {
  const rooms = [
    ['Кухня', 0, 0, 4, 3, 2.1, 2.1],
    ['Гостиная', 4, 0, 9, 3, 6.6, 2.3],
    ['Санузел', 0, 3, 2.4, 6, 1.3, 4.7],
    ['Прихожая', 2.4, 3, 5.3, 6, 3.8, 4.6],
    ['Спальня', 5.3, 3, 9, 6, 7.15, 5.25],
  ]
  const pt = (x, y, z = 0) => [247 + (x - y) * 31, 57 + (x + y) * 14.6 - z * 32]
  const polygon = (vertices, fill, attr = '') =>
    '<polygon points="' + vertices.map((v) => pt(...v).join(',')).join(' ') + '" fill="' + fill + '" ' + attr + '/>'
  const plane = (x, y, w, d, h, fill) =>
    polygon(
      [
        [x, y, h],
        [x + w, y, h],
        [x + w, y + d, h],
        [x, y + d, h],
      ],
      fill,
    )
  const line = (a, b, color, width = 1) => {
    const [x, y] = pt(...a),
      [u, v] = pt(...b)
    return (
      '<path d="M' +
      x +
      ' ' +
      y +
      ' L' +
      u +
      ' ' +
      v +
      '" stroke="' +
      color +
      '" stroke-width="' +
      width +
      '" fill="none"/>'
    )
  }
  const block = (x, y, w, d, base, h, top, front, side) =>
    polygon(
      [
        [x, y + d, base],
        [x + w, y + d, base],
        [x + w, y + d, h],
        [x, y + d, h],
      ],
      front,
    ) +
    polygon(
      [
        [x + w, y, base],
        [x + w, y + d, base],
        [x + w, y + d, h],
        [x + w, y, h],
      ],
      side,
    ) +
    plane(x, y, w, d, h, top)
  const oval = (x, y, z, rx, ry, color) => {
    const [cx, cy] = pt(x, y, z)
    return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + color + '"/>'
  }
  let art = block(0, 0, 9, 6, -0.21, 0, '#e1bd95', '#ad8b70', '#7f6d5f')
  // Oak boards follow the floor plane. Joints alternate across successive courses.
  for (let row = 0; row < 20; row++) {
    const y = row * 0.3
    art += plane(0, y, 9, 0.294, 0.005, ['#e2bf98', '#dfb991', '#e8cba7', '#dbb58c'][row % 4])
    for (let x = (row % 3) * 0.65; x < 9; x += 2.1) art += line([x, y, 0.011], [x, y + 0.294, 0.011], '#bf9b78', 0.6)
  }
  art += plane(0, 3, 2.4, 3, 0.02, '#a4b7aa')
  for (let i = 0; i < 5; i++) art += line([i * 0.5, 3, 0.03], [i * 0.5, 6, 0.03], '#d9e3da', 0.9)
  for (let i = 0; i < 7; i++) art += line([0, 3 + i * 0.5, 0.03], [2.4, 3 + i * 0.5, 0.03], '#d9e3da', 0.9)
  // Window glazing, sills and mullions on the two back walls.
  art += block(-0.13, -0.13, 9.13, 0.14, 0, 1.32, '#fff9e9', '#d9cfba', '#b9ac98')
  art += block(-0.13, 0, 0.14, 6, 0, 1.32, '#fff7e7', '#cfbfaa', '#e6dbca')
  for (const [x, w] of [
    [0.45, 2.15],
    [4.4, 3.7],
  ]) {
    art += polygon(
      [
        [x, 0.02, 0.53],
        [x + w, 0.02, 0.53],
        [x + w, 0.02, 1.17],
        [x, 0.02, 1.17],
      ],
      'url(#plan-glass)',
      'stroke="#fff9ee" stroke-width="2.5"',
    )
    art +=
      line([x + w / 2, 0.02, 0.53], [x + w / 2, 0.02, 1.17], '#fdfaf0', 2) +
      block(x - 0.06, 0.02, w + 0.12, 0.13, 0.48, 0.54, '#fffbed', '#cabca8', '#d4c7b1')
  }
  art += polygon(
    [
      [4.6, 0.03, 0.03],
      [8.2, 0.03, 0.03],
      [6.8, 2.75, 0.03],
      [4.15, 2.75, 0.03],
    ],
    '#fff0d3',
    'opacity=".32"',
  )
  // Walnut cabinetry, stone worktop, sink and hob.
  art += block(0.16, 0.18, 3.48, 0.78, 0, 0.62, '#aa7854', '#995e3b', '#775038')
  for (let i = 1; i <= 5; i++)
    art += line([0.16 + i * 0.57, 0.965, 0.04], [0.16 + i * 0.57, 0.965, 0.58], '#784d35', 0.8)
  art += block(0.12, 0.15, 3.57, 0.85, 0.61, 0.69, '#f8f2df', '#ddd1b8', '#c9baa1')
  art +=
    plane(0.58, 0.31, 0.73, 0.45, 0.7, '#7c8b87') +
    plane(0.66, 0.36, 0.57, 0.3, 0.71, '#b3c0bb') +
    plane(2.55, 0.3, 0.79, 0.53, 0.7, '#343c39')
  for (const x of [2.77, 3.11]) for (const y of [0.44, 0.68]) art += oval(x, y, 0.72, 3, 1.8, '#929894')
  art +=
    block(0.42, 1.36, 1.58, 0.81, 0, 0.57, '#b98259', '#9b6b49', '#815639') +
    block(0.38, 1.32, 1.66, 0.9, 0.57, 0.65, '#efddbc', '#cebb9b', '#b89c7c')
  art += oval(1.7, 2.45, 0.31, 7, 3.5, '#86634b') + oval(0.88, 2.45, 0.31, 7, 3.5, '#86634b')
  // Living area, woven rug, moss-green sofa and low coffee table.
  art += plane(4.5, 0.87, 3.86, 1.9, 0.04, '#c09672') + plane(4.57, 0.94, 3.72, 1.76, 0.05, '#eee0ca')
  for (let i = 0; i < 15; i++) art += line([4.64 + i * 0.24, 1, 0.06], [4.64 + i * 0.24, 2.63, 0.06], '#d9c6a9', 0.7)
  art += block(5, 0.37, 2.93, 1.03, 0.04, 0.32, '#8a9b79', '#64795d', '#536a52')
  art += block(5, 0.37, 2.93, 0.27, 0.32, 0.78, '#acb898', '#7d9273', '#697c62')
  for (let i = 0; i < 3; i++)
    art += block(5.2 + i * 0.85, 0.68, 0.82, 0.67, 0.32, 0.43, '#a2b28f', '#899c7b', '#7a8f70')
  for (const x of [5, 7.73]) art += block(x, 0.56, 0.19, 0.86, 0.32, 0.57, '#a8b695', '#879877', '#76896c')
  art +=
    block(6.11, 1.79, 1.29, 0.52, 0.06, 0.26, '#845c43', '#714a34', '#60432f') +
    plane(6.28, 1.84, 0.39, 0.29, 0.28, '#faf2df')
  // Short partitions keep the rooms visible.
  for (const [x, y, w, d] of [
    [3.93, 0, 0.12, 1.52],
    [0, 2.94, 1.48, 0.13],
    [2.32, 3.03, 0.12, 1.7],
    [5.23, 4.05, 0.13, 1.95],
    [6.6, 2.94, 2.4, 0.13],
  ]) {
    art += block(x, y, w, d, 0, 0.72, '#f8efdc', '#d0bfa6', '#b6a58e')
  }
  art += block(0.17, 3.37, 0.84, 1.85, 0.02, 0.47, '#fff8e9', '#dedfd1', '#bfc9be')
  art +=
    plane(0.28, 3.48, 0.61, 1.57, 0.48, '#bbd2c8') +
    block(1.5, 3.23, 0.54, 0.67, 0.02, 0.47, '#faf4e5', '#d7c8ac', '#bca98e')
  art += block(2.66, 5.4, 1.56, 0.42, 0.02, 0.34, '#b88964', '#9d7354', '#825d47')
  // Bed with a padded headboard, linen cushions and a folded terracotta throw.
  art += plane(5.87, 3.24, 2.91, 2.52, 0.04, '#cab298')
  art +=
    block(6.09, 3.38, 2.41, 2.17, 0.05, 0.27, '#b19b7c', '#997d60', '#7f6b56') +
    block(6.06, 3.3, 2.46, 0.17, 0.05, 0.81, '#d7c4a6', '#bea88d', '#a99378') +
    block(6.1, 3.51, 2.38, 2, 0.27, 0.45, '#f8eddc', '#dbcfb9', '#d2c3ad')
  for (const x of [6.25, 7.37]) art += block(x, 3.55, 0.95, 0.48, 0.45, 0.56, '#fff8ed', '#e6d9c6', '#d6c6b1')
  art += block(6.09, 4.67, 2.4, 0.63, 0.45, 0.49, '#b9755d', '#a66450', '#91533f')
  const plant = (x, y) => {
    let plantArt =
      oval(x, y, 0.03, 10, 5, '#a89076') +
      block(x - 0.13, y - 0.13, 0.26, 0.26, 0, 0.36, '#cfb793', '#ba9e7d', '#9c856f')
    for (const [dx, dy, h, tint] of [
      [-0.19, 0, 0.64, '#697c58'],
      [0.11, -0.14, 0.77, '#536c4d'],
      [0.19, 0.13, 0.57, '#879675'],
      [-0.06, 0.14, 0.8, '#82916d'],
    ])
      plantArt += oval(x + dx, y + dy, h, 5.8, 8, tint)
    return plantArt
  }
  art += plant(8.55, 0.55) + plant(4.72, 5.47)
  const targets = rooms
    .map(([name, x, y, u, v, lx, ly]) => {
      const [cx, cy] = pt(lx, ly, 0.05),
        width = name.length * 6.8 + 12
      return (
        '<g class="plan-room" tabindex="0" role="button" aria-label="' +
        name +
        '" data-room="' +
        name +
        '">' +
        plane(x, y, u - x, v - y, 0.05, 'transparent') +
        '<g transform="translate(' +
        cx +
        ' ' +
        cy +
        ')"><rect x="' +
        -width / 2 +
        '" y="-9" width="' +
        width +
        '" height="18" rx="7"/><text y="3.8" text-anchor="middle">' +
        name +
        '</text></g></g>'
      )
    })
    .join('')
  return (
    '<svg viewBox="39 7 514 288" aria-label="Интерактивная типовая планировка" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="plan-glass" x2="1" y2="1"><stop stop-color="#b1cdc8"/><stop offset="1" stop-color="#f6eee0"/></linearGradient></defs><g class="plan-model">' +
    art +
    '</g>' +
    targets +
    '</svg><footer>Типовая планировка</footer>'
  )
}

// Работа, назначенная через заявку, живёт на доске: её состояние и приёмка — там же.
function boardRequest(j, p) {
  return j.boardAccepted ? market.mine.find((r) => r.project === p.id && r.job === j.id) : undefined
}
function boardStage(r) {
  const events = (market.events || []).filter((e) => e.request_id === r.id)
  return {
    done: events.filter((e) => e.kind === 'done').at(-1),
    review: events.filter((e) => e.kind === 'review').at(-1),
  }
}
// Короткое состояние работы для списков; пусто, пока работа в исполнении.
function boardState(r) {
  const { done } = boardStage(r)
  if (r.status === 'done') return 'принята'
  if (r.status !== 'accepted') return r.status === 'open' ? 'поиск открыт заново' : 'поиск закрыт'
  return done?.state === 'open' ? 'на приёмке' : done?.state === 'declined' ? 'возвращена с замечаниями' : ''
}
function workRow(j) {
  const [i, name] = trades[j.trade]
  const m = who(j.provider)
  const p = project()
  const request = m && p && boardRequest(j, p)
  const stage = request ? boardState(request) : ''
  return (
    '<div class="work-row">' +
    icon(i) +
    '<div class="text"><h3>' +
    name +
    '</h3><span class="muted">' +
    esc(j.rooms.length ? j.rooms.join(', ') : 'весь объект') +
    (m ? ' · ' + esc(m.name) + ' · ' + fmt(j.date) : '') +
    (stage ? ' · ' + stage : '') +
    '</span></div>' +
    btn('Состав', 'data-volumes="' + j.id + '"') +
    btn(
      j.report || stage === 'на приёмке' ? 'Приёмка' : m ? 'Открыть' : 'Подобрать',
      'data-job="' + j.id + '"',
      stage === 'на приёмке' ? 'primary' : '',
    ) +
    '</div>'
  )
}
function portrait(m) {
  return m.photo
    ? '<img class="face" src="' + esc(m.photo.data) + '" alt="Фото профиля — ' + esc(m.name) + '">'
    : '<span class="avatar" style="background:' + m.color + ';color:white">' + esc(initials(m.name)) + '</span>'
}
function gallery(m) {
  const groups = new Map()
  for (const f of m.portfolio || []) {
    const label = trades[f.trade]?.[1] || 'Без категории'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(f)
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b, 'ru'))
    .map(
      ([label, files]) =>
        '<section class="portfolio-group"><h3>' +
        esc(label) +
        '</h3><div>' +
        files
          .map(
            (f) =>
              '<figure><img class="portfolio" loading="lazy" src="' +
              esc(f.data) +
              '" alt="' +
              esc(f.name) +
              '"><figcaption>' +
              esc(f.name) +
              '</figcaption></figure>',
          )
          .join('') +
        '</div></section>',
    )
    .join('')
}
function personRow(m) {
  return (
    '<div class="specialist">' +
    portrait(m) +
    '<div class="text"><h3>' +
    esc(m.name) +
    '</h3><span class="muted">' +
    trades[m.skills[0]][1] +
    ' · ' +
    info(m) +
    '</span></div>' +
    btn('Портфолио · ' + (m.portfolio || []).length, 'data-person="' + m.id + '"') +
    '</div>'
  )
}
function dashboard(p) {
  const savedPlan = p.apartmentPlan
  const hasRooms = savedPlan && plannerDocument(savedPlan).rooms.some(room => room.closed)
  const example = !savedPlan && p.id === demo.id
  const taken = p.jobs.filter((j) => j.provider).length,
    done = p.jobs.filter((j) => j.accepted).length
  const options = state.projects
    .map(
      (x) => '<option value="' + esc(x.id) + '" ' + (x.id === p.id ? 'selected' : '') + '>' + esc(x.name) + '</option>',
    )
    .join('')
  const switcher =
    state.projects.length > 1 ? '<select id="projects" aria-label="Сменить объект">' + options + '</select>' : ''
  const details = [
    [p.jobs.length, 'Видов работ'],
    [taken, 'Назначений'],
    [done, 'Работ принято'],
  ]
    .map(([value, label]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>')
    .join('')
  const teams = candidates(p).slice(0, 3)
  return (
    '<div class="context"><span>Мои проекты / Обзор объекта</span>' +
    '<div class="actions">' +
    switcher +
    (isCustomer() ? btn('Удалить объект', 'data-modal="delete-project"') : '') +
    '</div>' +
    '</div>' +
    '<section class="project-cover"><div class="cover-info"><div class="project-status"><i></i>' +
    (p.jobs.length && done === p.jobs.length ? 'Работы приняты' : 'Проект ремонта') +
    '</div><h1>' +
    esc(p.name) +
    '</h1><p>' +
    esc(p.city) +
    ' &nbsp; / &nbsp; ' +
    esc(p.type) +
    ' &nbsp; / &nbsp; ' +
    p.area +
    ' м²</p><dl>' +
    details +
    '</dl></div><div class="cover-photo" role="img" aria-label="Иллюстрация жилого интерьера"></div></section>' +
    '<div class="project-desk"><section class="plan-sheet"><div class="sheet-heading"><div class="kicker-small">Планировка</div><h2>План объекта</h2>' +
    btn('План квартиры', 'data-apartment-plan') +
    btn('Копия плана', 'data-plan-backup') +
    (p.apartmentPlan?.rooms?.some(room => room.closed) ? btn('Рабочие листы', 'data-work-sheets') : '') +
    btn('Обмеры помещений', 'data-measure="list"') +
    (hasRooms || example ? '<p>Выберите помещение, чтобы добавить работы.</p>' : '') +
    '</div><div class="drawing">' +
    (hasRooms ? '<svg data-project-drawing aria-label="План объекта по обмерам"></svg><footer>План по обмерам</footer>' :
      example ? iso() : '<p class="empty">Создайте план квартиры и сохраните контуры помещений.</p>') +
    '</div></section>' +
    '<section class="scope-list"><div class="section-head"><div><div class="kicker-small">Состав проекта</div><h2>Работы</h2></div>' +
    btn('＋ Добавить', 'data-modal="trades"') +
    '</div>' +
    (p.jobs.map(workRow).join('') || '<p class="empty">Добавьте первую работу для этого объекта.</p>') +
    '</section></div>' +
    '<section class="local-team"><div class="section-head"><div><div class="kicker-small">' +
    esc(p.city) +
    '</div><h2>Специалисты рядом</h2></div>' +
    btn('Весь каталог', 'data-page="people"') +
    '</div><div class="team-grid">' +
    (teams.map(teamCard).join('') || '<p class="empty">В этом городе пока нет специалистов.</p>') +
    '</div></section>'
  )
}

function renderDashboardDrawing(p) {
  const svg = content.querySelector('[data-project-drawing]')
  if (!svg) return
  const plan = plannerDocument(p.apartmentPlan)
  try {
    drawWorkSheet(svg, plan, plan, 'layout')
    for (const room of plan.rooms.filter(room => room.closed)) {
      const target = plannerSvg(svg, 'g', {
        class: 'plan-room', tabindex: '0', role: 'button',
        'aria-label': room.name, 'data-room': room.name,
      })
      const ring = plannerInsidePoints(room, plan.wallWidths, plan.wallSides)
      plannerSvg(target, 'polygon', {
        points: ring.map(point => point.x + ',' + point.y).join(' '),
        fill: 'transparent', 'vector-effect': 'non-scaling-stroke',
      })
    }
  } catch {
    const message = document.createElement('p')
    message.className = 'empty'
    message.textContent = 'Не удалось показать сохранённый план. Откройте редактор для проверки контура.'
    svg.parentElement.replaceChildren(message)
  }
}
function teamCard(m) {
  const work = (m.portfolio || [])[0]
  return (
    '<button class="team-card" data-person="' +
    esc(m.id) +
    '">' +
    (work ? '<img class="team-work" alt="" loading="lazy" src="' + esc(work.data) + '">' : '') +
    '<span class="team-info">' +
    portrait(m) +
    '<span><strong>' +
    esc(m.name) +
    (m.demo ? ' <em class="demo-mark">Демо</em>' : '') +
    '</strong><small>' +
    esc(trades[m.skills[0]][1]) +
    ' · ' +
    info(m) +
    '</small><span class="portfolio-link">Портфолио · ' +
    (m.portfolio || []).length +
    '</span></span></span></button>'
  )
}
function render() {
  const p = project()
  document.querySelector('#nav').innerHTML = nav
    .map(
      ([key, i, n]) =>
        '<button class="side-link ' +
        (key === page ? 'active' : '') +
        '" data-page="' +
        key +
        '"><span>' +
        i +
        '</span>' +
        n +
        '</button>',
    )
    .join('')
  content.dataset.page = page

  document.querySelector('#initial').textContent = initials(state.user.name)
  document.querySelector('#profile-name').innerHTML =
    esc(state.user.name) + '<small>' + esc(state.user.role) + '</small>'
  if (page === 'inbox') return loadInbox()
  if (page === 'board') return loadBoard()
  if (page === 'schedule') return loadTimeline()
  if (page === 'tariff') {
    const activeTier = cloud.owner ? cloud.subscription?.tier : state.tier
    content.innerHTML =
      title(
        'Подписка',
        cloud.owner
          ? cloud.subscription
            ? 'Оплачено до ' + ruDate(cloud.subscription.until.slice(0, 10))
            : cloud.billing
              ? 'Разовый платёж за 30 дней'
              : 'Приём платежей ещё не подключён. Открытый поиск доступен.'
          : 'Демонстрация тарифов. Для оплаты войдите в аккаунт.',
      ) +
      '<div class="grid">' +
      plan
        .map(
          (label, i) =>
            '<section class="card ' +
            (i === activeTier ? 'chosen' : '') +
            '"><h2>' +
            label +
            '</h2><div class="subs">' +
            prices[i].toLocaleString('ru-RU') +
            ' ₽</div><small>за 30 дней</small><p class="muted">' +
            ['Запрос КП одному специалисту', 'Запрос КП до трёх специалистов', 'Запрос КП до пяти специалистов'][i] +
            ' на каждый вид работ</p>' +
            btn(
              cloud.owner
                ? activeTier === i
                  ? 'Продлить на 30 дней'
                  : 'Оплатить тариф'
                : i === activeTier
                  ? 'Демо-тариф'
                  : 'Выбрать в демо',
              'data-tier="' + i + '"' + (cloud.owner && !cloud.billing ? ' disabled' : ''),
              i === state.tier ? '' : 'primary',
            ) +
            '</section>',
        )
        .join('') +
      '</div>'
    return
  }
  if (!p) {
    content.innerHTML = title('Мои проекты') + btn('Создать объект', 'data-modal="new"', 'primary')
    return
  }
  if (page === 'project') {
    content.innerHTML = dashboard(p)
    renderDashboardDrawing(p)
    return
  }
  if (page === 'work') {
    content.innerHTML =
      title('Виды работ', esc(p.name)) +
      '<section class="card"><div class="actions">' +
      btn('＋ Добавить работы', 'data-modal="trades"', 'primary') +
      btn('Автоматический подбор', 'data-modal="auto"') +
      (isCustomer() ? btn('Открытый поиск', 'data-board="publish"') : '') +
      '</div>' +
      p.jobs.map(workRow).join('') +
      '</section>'
    return
  }
  if (page === 'people') {
    content.innerHTML =
      title('Специалисты', esc(p.city) + ' · город выбранного объекта') +
      '<section class="card"><div class="tabs"><label>Вид работ<select id="tradefilter"><option value="">Все специальности</option>' +
      trades
        .map((t, i) =>
          !allowedTrade(p.type, i)
            ? ''
            : '<option value="' + i + '" ' + (String(i) === tradeFilter ? 'selected' : '') + '>' + t[1] + '</option>',
        )
        .join('') +
      '</select></label><label>Рейтинг от<input id="ratingfilter" type="number" min="0" max="10" step=".1" value="' +
      esc(minRating) +
      '"></label><label>Свободен на дату<input type="date" id="dayfilter" value="' +
      esc(dayFilter) +
      '"></label></div>' +
      '<div class="team-grid">' +
      (candidates(p, tradeFilter, minRating, dayFilter).map(teamCard).join('') ||
        '<p class="empty">Подходящих исполнителей в городе пока нет.</p>') +
      '</div></section>'
    return
  }
  content.innerHTML =
    title('Документы', esc(p.name)) +
    '<div class="columns"><section class="card"><h2>Шаблоны для подписания</h2>' +
    ['Договор подряда', 'Акт приёмки', 'Задание на ремонт']
      .map(
        (l, i) =>
          '<div class="work-row">' +
          icon('▧') +
          '<div class="text"><h3>' +
          l +
          '</h3><span class="muted">Заполняется данными объекта</span></div>' +
          btn('Скачать DOCX', 'data-doc="' + i + '"') +
          '</div>',
      )
      .join('') +
    quotePanel(p) +
    '</section><section class="card"><div class="section-head"><h2>Файлы объекта</h2>' +
    btn('＋ Загрузить', 'data-modal="files"') +
    '</div>' +
    fileLinks(p.files) +
    '<p class="muted">' +
    esc(p.notes) +
    '</p></section></div>'
}
const field = (label, markup) => '<label>' + label + markup + '</label>'
const cityField = () =>
  field(
    'Город<input name="city" list="cities" maxlength="70" required placeholder="Выберите или введите город">',
    '<datalist id="cities">' + cities.map((c) => '<option>' + c + '</option>').join('') + '</datalist>',
  )
const cityName = (val) =>
  cities.find((c) => c.toLowerCase() === val.trim().toLowerCase()) ||
  val
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/(^|[ -])\p{L}/gu, (c) => c.toLocaleUpperCase('ru'))
const input = (name, attr = '') => '<input name="' + name + '" ' + attr + '>'
const options = (items) => items.map((item, i) => '<option value="' + i + '">' + item + '</option>').join('')
// scopes: карта «индекс работы → где выполняется» — подпись у отмеченных работ, снятых с комнат.
function checkboxes(selected = [], type = null, scopes = null) {
  const groups = new Map()
  trades.forEach((t, i) => {
    if (type && !allowedTrade(type, i)) return
    if (!groups.has(t[2])) groups.set(t[2], [])
    groups.get(t[2]).push(i)
  })
  return (
    '<div class="trade-groups">' +
    [...groups]
      .map(([group, ids]) => {
        const items = ids
          .map(
            (i) =>
              '<label class="check"><input type="checkbox" name="trade" value="' +
              i +
              '" ' +
              (selected.includes(i) ? 'checked' : '') +
              '>' +
              esc(trades[i][1]) +
              (scopes?.[i] ? ' <small>' + esc(scopes[i]) + '</small>' : '') +
              '</label>',
          )
          .join('')
        return (
          '<div class="trade-section"><label class="select-section"><input type="checkbox" data-section-toggle aria-label="Выбрать весь раздел «' +
          esc(group) +
          '»"></label><details ' +
          (ids.some((i) => selected.includes(i)) ? 'open' : '') +
          '><summary><span>' +
          esc(group) +
          '</span><small data-section-count></small></summary><div class="checks">' +
          items +
          '</div></details></div>'
        )
      })
      .join('') +
    '</div>'
  )
}
function syncSection(section) {
  const choices = [...section.querySelectorAll('[name=trade]')]
  const count = choices.filter((choice) => choice.checked).length
  const toggle = section.querySelector('[data-section-toggle]')
  toggle.checked = count === choices.length
  toggle.indeterminate = count > 0 && count < choices.length
  section.querySelector('[data-section-count]').textContent = count + ' / ' + choices.length
}
function bindSections() {
  for (const section of dialog.querySelectorAll('.trade-section')) {
    syncSection(section)
    section.onchange = (event) => {
      if (event.target.matches('[data-section-toggle]')) {
        for (const choice of section.querySelectorAll('[name=trade]')) choice.checked = event.target.checked
        if (event.target.checked) section.querySelector('details').open = true
      }
      syncSection(section)
    }
  }
}
function show(heading, html, submit, label = 'Сохранить') {
  dialog.innerHTML =
    '<div class="section-head"><h2 id="dialog-title">' +
    esc(heading) +
    '</h2>' +
    btn('×', 'data-close aria-label="Закрыть"') +
    '</div>' +
    (submit ? '<form>' + html + '<button class="button primary">' + label + '</button></form>' : html)
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  bindSections()
  if (submit)
    dialog.querySelector('form').onsubmit = async (e) => {
      e.preventDefault()
      const button = e.target.querySelector('button:not([type])')
      button.disabled = true
      const snapshot = JSON.stringify(state)
      try {
        await submit(new FormData(e.target))
      } catch (err) {
        state = JSON.parse(snapshot)
        toast(err.message || 'Не удалось выполнить действие.')
      } finally {
        button.disabled = false
      }
    }
  if (!dialog.open) dialog.showModal()
}
async function profileImages(form, key, edge) {
  const files = form.getAll(key).filter((file) => file.size)
  const images = []
  for (const file of files) {
    let bitmap
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      throw Error('Выберите фотографию в формате JPG, PNG или WebP.')
    }
    try {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      images.push({ name: file.name, data: canvas.toDataURL('image/jpeg', 0.8) })
    } finally {
      bitmap.close()
    }
  }
  return images
}
async function uploads(f, key) {
  const files = f.getAll(key).filter((x) => x.size)
  if (files.reduce((n, x) => n + x.size, 0) > 2 * 1024 * 1024)
    throw Error('Для демо загрузите файлы общим размером до 2 МБ.')
  return Promise.all(
    files.map(
      (file) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve({ name: file.name, data: reader.result })
          reader.onerror = reject
          reader.readAsDataURL(file)
        }),
    ),
  )
}
function fileLinks(files = []) {
  return files.length
    ? '<div class="stack">' +
        files
          .map(
            (f) =>
              '<a class="button file" download="' +
              esc(f.name) +
              '" href="' +
              esc(f.data) +
              '">Скачать ' +
              esc(f.name) +
              '</a>',
          )
          .join('') +
        '</div>'
    : '<p class="empty">Файлов пока нет.</p>'
}
function requiredCity(f) {
  const city = cityName(f.get('city'))
  if (!city) throw Error('Укажите город.')
  return city
}
function periodRow(p = { kind: 'busy', start: '', end: '' }) {
  return (
    '<div class="period-row">' +
    field(
      'Статус',
      '<select name="kind"><option value="busy">Занят</option><option value="free" ' +
        (p.kind === 'free' ? 'selected' : '') +
        '>Свободен</option></select>',
    ) +
    field('С', input('start', 'type="date" required value="' + esc(p.start) + '"')) +
    field('По', input('end', 'type="date" required value="' + esc(p.end) + '"')) +
    btn('Убрать', 'data-remove-period') +
    '</div>'
  )
}
function readPeriods(form) {
  return form
    .getAll('kind')
    .map((kind, i) => {
      const start = form.getAll('start')[i],
        end = form.getAll('end')[i]
      if (!start || !end || start > end) throw Error('Проверьте начало и конец каждого периода.')
      return { kind, start, end }
    })
    .sort((a, b) => a.start.localeCompare(b.start))
}
function modal(key) {
  const p = project()
  if (key === 'quote') return quoteForm(p)
  if (key === 'delete-project' && p && isCustomer())
    return show(
      'Удалить объект?',
      '<p>Объект «' + esc(p.name) + '», план и обмеры будут удалены из кабинета на всех ваших устройствах.</p>',
      async () => {
        if (cloud.owner) {
          const { mine } = await boardApi()
          if (mine.some((r) => r.project === p.id && r.status !== 'closed'))
            throw Error(
              'Для этого объекта есть открытая заявка или выбранный исполнитель. Сначала завершите работу с заявкой.',
            )
        }
        state.projects = state.projects.filter((x) => x.id !== p.id)
        state.active = state.projects[0]?.id
        cloud.directory = []
        finish('Объект удалён')
        loadDirectory().catch(() => {})
      },
      'Удалить объект',
    )
  if (key === 'new')
    return show(
      'Новый объект',
      field('Адрес объекта (по желанию)', input('address', 'maxlength="220"')) +
        field('Название', input('name', 'required maxlength="95" placeholder="Например, квартира на Пушкинской"')) +
        cityField() +
        field(
          'Тип объекта',
          '<select name="type"><option>Квартира</option><option>Дом</option><option>Другое помещение</option></select>',
        ) +
        field('Площадь, м²', input('area', 'type="number" min="1" max="100000" required')) +
        field(
          'Высота потолков по умолчанию, м',
          input('defaultHeight', 'type="number" step=".01" min=".01" required value="2.7"'),
        ) +
        field('Описание и пожелания', '<textarea name="notes" rows="3"></textarea>') +
        field('План и материалы', input('files', 'type="file" multiple accept="image/*,.pdf,.dwg,.dxf"')),
      async (f) => {
        const city = requiredCity(f),
          files = await uploads(f, 'files'),
          id = uid()
        state.projects.push({
          id,
          customer: state.user.role === 'Заказчик' ? { id: state.user.id, name: state.user.name } : null,
          address: f.get('address').trim(),
          name: f.get('name').trim(),
          city,
          type: f.get('type'),
          area: Number(f.get('area')),
          defaultHeight: Number(f.get('defaultHeight')),
          notes: f.get('notes'),
          files,
          jobs: [],
        })
        state.active = id
        cloud.directory = []
        loadDirectory().catch(() => {})
        page = 'project'
        finish('Объект создан. Поиск исполнителей настроен на город ' + city + '.')
      },
      'Создать объект',
    )
  if (key === 'profile') {
    const roles = ['Заказчик', 'Мастер', 'Дизайнер']
    show(
      'Профиль участника',
      field(
        'Имя',
        input(
          'name',
          'required maxlength="80" value="' + esc(state.user.name === 'Демо-профиль' ? '' : state.user.name) + '"',
        ),
      ) +
        field(
          'Роль',
          '<select name="role" id="role">' +
            roles.map((r) => '<option ' + (r === state.user.role ? 'selected' : '') + '>' + r + '</option>').join('') +
            '</select>',
        ) +
        passportForm() +
        '<div class="stack" id="provider-fields">' +
        cityField() +
        field('Доступен с (если свободные периоды не заданы)', input('available', 'type="date"')) +
        '<h3>График работы</h3><p class="muted">Укажите свободные интервалы, чтобы принимать заказы только в эти дни. Занятые периоды исключаются из подбора. Обе границы входят в период.</p><div id="periods"></div>' +
        btn('＋ Добавить период', 'id="add-period"') +
        '<strong>Специализации</strong>' +
        checkboxes(state.providers.find((x) => x.id === state.user.id)?.skills) +
        field('Фотография лица', input('photo', 'type="file" accept="image/*"')) +
        field('Раздел портфолио', '<select name="portfolioTrade"></select>') +
        field('Добавить фотографии в этот раздел', input('portfolio', 'type="file" accept="image/*" multiple')) +
        '</div>',
      async (f) => {
        const role = f.get('role'),
          name = f.get('name').trim(),
          id = state.user.id === 'local' ? uid() : state.user.id
        if (!name) throw Error('Укажите имя.')
        if (role !== 'Заказчик') {
          const city = requiredCity(f),
            skills = f.getAll('trade').map(Number)
          if (!skills.length) throw Error('Выберите хотя бы одну специализацию.')
          const previous = state.providers.find((x) => x.id === id),
            files = await profileImages(f, 'portfolio', 1200),
            portraits = await profileImages(f, 'photo', 480)
          const portfolioTrade = Number(f.get('portfolioTrade'))
          if (files.length && !skills.includes(portfolioTrade))
            throw Error('Выберите специализацию для этих фотографий.')
          const savedPhotos = (previous?.portfolio || []).map((photo, i) => ({
            ...photo,
            trade: f.has('category' + i) ? Number(f.get('category' + i)) : photo.trade,
          }))
          const profile = {
            id,
            name,
            city,
            skills,
            periods: readPeriods(f),
            rating: previous?.rating || 0,
            days: 0,
            available: f.get('available') || day(),
            photo: portraits[0] || previous?.photo,
            portfolio: [...savedPhotos, ...files.map((file) => ({ ...file, trade: portfolioTrade }))],
            color: '#4e7164',
          }
          state.providers = state.providers.filter((x) => x.id !== id).concat(profile)
        }
        if (role === 'Заказчик') {
          state.customer = { id, name }
          for (const obj of state.projects)
            if (!obj.customer || obj.customer.id === id || obj.customer.id === 'local') obj.customer = { id, name }
        }
        writePassport(role, id, f)
        state.user = { id, name, role }
        if (cloud.owner && role !== 'Заказчик') {
          const m = state.providers.find((x) => x.id === id)
          await boardApi('/profile', { name, city: m.city, skills: m.skills })
          await cloudRequest('card', {
            periods: m.periods,
            available: m.available,
            photo: m.photo,
            portfolio: m.portfolio,
          })
        }
        finish('Профиль сохранён')
      },
      'Сохранить профиль',
    )
    const role = dialog.querySelector('#role'),
      fields = dialog.querySelector('#provider-fields'),
      previous = state.providers.find((x) => x.id === state.user.id)
    const periods = fields.querySelector('#periods')
    periods.innerHTML = (previous?.periods || []).map(periodRow).join('')
    fields.querySelector('#add-period').onclick = () => periods.insertAdjacentHTML('beforeend', periodRow())
    periods.onclick = (e) => {
      if (e.target.closest('[data-remove-period]')) e.target.closest('.period-row').remove()
    }
    const category = fields.querySelector('[name=portfolioTrade]')
    function refreshCategories() {
      const value = category.value
      category.innerHTML = [...fields.querySelectorAll('[name=trade]:checked')]
        .map((el) => '<option value="' + el.value + '">' + trades[el.value][1] + '</option>')
        .join('')
      if ([...category.options].some((o) => o.value === value)) category.value = value
    }
    fields.addEventListener('change', (e) => {
      if (e.target.matches('[name=trade],[data-section-toggle]')) refreshCategories()
    })
    if (previous) {
      if (previous.photo)
        fields.querySelector('[name=photo]').parentElement.insertAdjacentHTML('beforeend', portrait(previous))
      if (previous.portfolio?.length)
        fields
          .querySelector('[name=portfolio]')
          .parentElement.insertAdjacentHTML(
            'afterend',
            '<div class="saved-gallery">' +
              previous.portfolio
                .map((f, i) =>
                  field(
                    esc(f.name),
                    '<select name="category' +
                      i +
                      '">' +
                      trades
                        .map(
                          (t, n) =>
                            '<option value="' +
                            n +
                            '" ' +
                            (n === (f.trade ?? previous.skills[0]) ? 'selected' : '') +
                            '>' +
                            t[1] +
                            '</option>',
                        )
                        .join('') +
                      '</select>',
                  ),
                )
                .join('') +
              '</div>',
          )
      fields.querySelector('[name=city]').value = previous.city
      fields.querySelector('[name=available]').value = previous.available
    }
    role.onchange = () => {
      fillPassport(role.value, state.user.id)
      for (const el of fields.querySelectorAll('input,select')) el.disabled = role.value === 'Заказчик'
      fields.style.display = role.value === 'Заказчик' ? 'none' : 'grid'
      fields.querySelector('[name=city]').required = role.value !== 'Заказчик'
      if (role.value === 'Дизайнер' && !fields.querySelector('[name=trade]:checked'))
        fields.querySelector('[value="11"]').checked = true
      fields.querySelectorAll('.trade-section').forEach(syncSection)
      refreshCategories()
    }
    role.onchange()
    return
  }
  if (key === 'trades') {
    // Работы видны целиком по объекту, с подписью, где каждая выполняется: иначе привязанные
    // к комнатам работы нельзя снять, а повторная отметка создаёт дубль.
    const selected = [...new Set(p.jobs.map((j) => j.trade))]
    const scopes = {}
    for (const j of p.jobs) scopes[j.trade] = j.rooms.length ? j.rooms.join(', ') : 'весь объект'
    const hint =
      '<p class="muted">Работы отмечаются для всего объекта. Чтобы закрепить работу за комнатой, выберите комнату на плане объекта.</p>'
    return show(
      room || 'Работы по всему объекту',
      hint + checkboxes(selected, p.type, scopes),
      (f) => {
        const chosen = new Set(
          f
            .getAll('trade')
            .map(Number)
            .filter((i) => allowedTrade(p.type, i)),
        )
        const affected = room ? p.jobs.filter((j) => j.rooms.includes(room)) : p.jobs
        const removed = affected.filter((j) => !chosen.has(j.trade))
        const records = removed.filter((j) => j.provider || j.req?.length || j.report || j.review)
        // Подтверждение — в стиле кабинета: системный confirm выбивается из интерфейса.
        const apply = () => {
          // В комнате работа на несколько комнат теряет только эту комнату; снятая по всему
          // объекту работа удаляется целиком.
          p.jobs = p.jobs.filter((j) => !removed.includes(j) || (room && j.rooms.length > 1))
          for (const j of removed) if (p.jobs.includes(j)) j.rooms = j.rooms.filter((r) => r !== room)
          for (const trade of chosen) {
            const existing = p.jobs.find(
              (j) => j.trade === trade && (room ? !j.rooms.length || j.rooms.includes(room) : true),
            )
            if (!existing) p.jobs.push({ id: uid(), trade, rooms: room ? [room] : [], req: [] })
          }
          room = ''
          finish('Виды работ сохранены')
        }
        if (!records.length) return apply()
        show(
          'Удалить работы?',
          '<p>Вместе с работами удалятся связанные запросы, назначения и материалы:</p><p><b>' +
            esc(records.map((j) => trades[j.trade][1]).join(', ')) +
            '</b></p>' +
            btn('Оставить работы', 'data-cancel'),
          apply,
          'Удалить',
        )
        dialog.querySelector('[data-cancel]').onclick = () => {
          dialog.close()
          modal('trades')
        }
      },
      'Сохранить выбор',
    )
  }
  if (key === 'files')
    return show(
      'Файлы объекта',
      field('План и фотографии', input('files', 'type="file" multiple required accept="image/*,.pdf,.dwg,.dxf"')),
      async (f) => {
        p.files.push(...(await uploads(f, 'files')))
        finish('Файлы добавлены')
      },
    )
  if (key === 'auto')
    return show(
      'Автоматический подбор',
      '<p class="muted">Подберём исполнителей в городе ' +
        esc(p.city) +
        ' по рейтингу и назначим ближайшие свободные даты в порядке работ.</p>' +
        field('Начать не раньше', input('date', 'type="date" min="' + day() + '" value="' + day() + '" required')) +
        field('Минимальный рейтинг', input('rating', 'type="number" min="0" max="10" step=".1" value="0"')),
      (f) => {
        let slots = 0,
          cursor = f.get('date')
        for (const j of p.jobs.filter((j) => !j.provider)) {
          const choices = candidates(p, j.trade, f.get('rating'))
            .map((m) => ({ m, date: nextAvailable(m, cursor) }))
            .filter((choice) => choice.date)
            .sort((a, b) => a.date.localeCompare(b.date) || b.m.rating - a.m.rating)
          if (choices.length) {
            j.provider = choices[0].m.id
            j.date = choices[0].date
            cursor = nextDay(j.date)
            slots++
          }
        }
        finish(slots ? 'Назначено работ: ' + slots : 'Свободных исполнителей для подбора нет.')
      },
      'Подобрать и назначить',
    )
}
function nextDay(date) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
// Свои отзывы по заявкам этого исполнителя — из доски, когда каталог недоступен.
function ownBoardReviews(id) {
  return market.mine
    .filter((r) => r.review && r.offers?.some((o) => o.id === r.chosen && 'board-' + o.public_id === id))
    .map((r) => ({
      rating: r.review,
      text: (boardStage(r).review?.note || '').replace(/^Оценка \d+ из 10\.?\s*/, ''),
      title: r.title,
    }))
}
function person(id) {
  const m = who(id),
    p = project()
  if (!m || m.city !== p.city) return
  const recent = state.projects.flatMap((x) => x.jobs).filter((j) => j.provider === id && j.review)
  // Отзывы по заявкам приходят из каталога; свои — с доски, пока каталог не загружен.
  const online = m.reviewsList?.length ? m.reviewsList : ownBoardReviews(id)
  const dates = []
  for (
    let date = nextAvailable(m, day());
    date && dates.length < 5;
    date = date === '9999-12-31' ? '' : nextAvailable(m, nextDay(date))
  )
    dates.push(fmt(date))
  const portfolio = gallery(m)
  show(
    m.name,
    '<div class="stack"><div class="row">' +
      portrait(m) +
      '<span class="tag">' +
      info(m) +
      '</span><span class="muted">' +
      esc(m.city) +
      (m.demo ? ' · Демо-профиль' : '') +
      '</span></div><p>' +
      m.skills.map((t) => trades[t][1]).join(' · ') +
      '</p><h3>Ближайшие свободные даты</h3><div class="row">' +
      (dates.map((x) => '<span class="tag">' + x + '</span>').join('') || 'Нет свободных дат') +
      '</div>' +
      (m.periods || [])
        .map(
          (p) =>
            '<div class="period-summary">' +
            (p.kind === 'free' ? 'Свободен' : 'Занят') +
            ' · ' +
            esc(p.start.split('-').reverse().join('.')) +
            ' — ' +
            esc(p.end.split('-').reverse().join('.')) +
            '</div>',
        )
        .join('') +
      '<h3>Портфолио</h3>' +
      (m.demo ? '<span class="muted">Примеры оформления демо-профиля</span>' : '') +
      (portfolio || '<p class="muted">Фотографии ещё не загружены.</p>') +
      '<h3>Отзывы</h3>' +
      (m.review ? '<p class="muted">' + esc(m.review) + '</p>' : '') +
      recent.map((j) => '<p>★ ' + j.review.rating + ' / 10 · ' + esc(j.review.text) + '</p>').join('') +
      online
        .map(
          (v) =>
            '<p>★ ' +
            v.rating +
            ' / 10 · ' +
            esc(v.text || 'Без текста') +
            ' <span class="muted">' +
            [v.title, v.date && ruDate(v.date)].filter(Boolean).map(esc).join(' · ') +
            '</span></p>',
        )
        .join('') +
      (!recent.length && !online.length && !m.review ? '<p class="muted">Отзывов пока нет.</p>' : '') +
      '</div>',
  )
}
// Работа из заявки: акт и фотографии передаёт настоящий исполнитель в обсуждении,
// поэтому кабинет показывает состояние доски, а не локальную форму акта.
function onlineJob(name, j, m, r) {
  const { done, review } = boardStage(r)
  const head = '<p>' + esc(m?.name || '') + ' · ' + ruDate(j.date) + (j.endDate ? ' — ' + ruDate(j.endDate) : '') + '</p>'
  if (r.status === 'done')
    return show(
      name,
      head +
        '<p>Работа принята.</p>' +
        (review
          ? '<p>★ ' +
            r.review +
            ' / 10 · ' +
            esc(review.note.replace(/^Оценка \d+ из 10\.?\s*/, '') || 'Без текста') +
            '</p>'
          : btn('Оставить отзыв', 'data-review="' + r.id + '"', 'primary')) +
        btn('Обсуждение', 'data-thread="' + r.id + '"'),
    )
  if (done?.state === 'open')
    return show(
      name,
      head +
        '<p>Исполнитель передал работу на приёмку. Акт и фотографии — в обсуждении.</p>' +
        btn('Принять работу', 'data-resolve="' + done.id + '" data-choice="yes" data-r="' + r.id + '"', 'primary') +
        btn('Есть замечания', 'data-resolve="' + done.id + '" data-r="' + r.id + '"') +
        btn('Обсуждение', 'data-thread="' + r.id + '"'),
    )
  // Работа была завершена и опубликована заново (или поиск по ней закрыт) — прежний исполнитель уже не при чём.
  if (r.status !== 'accepted')
    return show(
      name,
      head +
        '<p class="muted">' +
        (r.status === 'open' ? 'Поиск по этой работе открыт заново. Предложения — в заявке.' : 'Поиск по этой работе закрыт.') +
        '</p>' +
        (r.status === 'open' ? btn('К заявке', 'data-board="open"', 'primary') : '') +
        btn('Обсуждение', 'data-thread="' + r.id + '"'),
    )
  return show(
    name,
    head +
      '<p class="muted">' +
      (done?.state === 'declined'
        ? 'Работа возвращена с замечаниями — исполнитель дорабатывает.'
        : 'Работа в исполнении. Акт и фотографии исполнитель передаст в обсуждении заявки.') +
      '</p>' +
      btn('Обсуждение', 'data-thread="' + r.id + '"', 'primary'),
  )
}
function job(id) {
  const p = project(),
    j = p.jobs.find((x) => x.id === id)
  if (!j) return
  const [, name] = trades[j.trade]
  const m = who(j.provider)
  if (j.report) {
    const details =
      '<p class="muted">Акт и фотографии · ' +
      esc(m?.name || '') +
      '</p>' +
      fileLinks(j.report) +
      (j.review ? '<p>★ ' + j.review.rating + ' / 10 · ' + esc(j.review.text) + '</p>' : '')
    if (state.user.role === 'Заказчик' && !j.accepted)
      return show(
        name,
        details +
          field(
            'Оценка',
            '<select name="rating">' +
              Array.from({ length: 10 }, (_, i) => '<option value="' + (10 - i) + '">' + (10 - i) + ' ★</option>').join(
                '',
              ) +
              '</select>',
          ) +
          field('Отзыв', '<textarea name="review" required maxlength="2500"></textarea>'),
        (f) => {
          j.review = { rating: Number(f.get('rating')), text: f.get('review').trim() }
          j.accepted = true
          finish('Работа принята, отзыв опубликован')
        },
        'Принять и оценить',
      )
    return show(name, details)
  }
  const request = boardRequest(j, p)
  if (request) return onlineJob(name, j, m, request)
  if (m) {
    if (state.user.role === 'Заказчик' || (!m.demo && state.user.id !== m.id))
      return show(
        name,
        '<p>' +
          esc(m.name) +
          ' · ' +
          fmt(j.date) +
          '</p><p class="muted">Ожидает акта и фотографий от исполнителя.</p>',
      )
    return show(
      name,
      '<p>' +
        esc(m.name) +
        ' · ' +
        fmt(j.date) +
        '</p>' +
        field('Акт выполненных работ', input('act', 'type="file" accept=".pdf,.doc,.docx,image/*" required')) +
        field('Фотографии результата', input('photos', 'type="file" accept="image/*" multiple required')),
      async (f) => {
        j.report = [...(await uploads(f, 'act')), ...(await uploads(f, 'photos'))]
        finish('Материалы переданы на приёмку')
      },
      'Передать на приёмку',
    )
  }
  const matches = candidates(p, j.trade)
  const entries = matches
    .map(
      (x) =>
        '<div class="specialist"><div class="text"><h3>' +
        esc(x.name) +
        '</h3><span class="muted">' +
        info(x) +
        (nextAvailable(x, day()) ? ' · с ' + fmt(nextAvailable(x, day())) : ' · нет свободных дат') +
        '</span></div>' +
        btn('Отзывы', 'data-person="' + x.id + '"') +
        btn(
          j.req.includes(x.id) ? 'КП запрошено' : x.id.startsWith('board-') ? 'Запросить КП' : 'Демо-запрос КП',
          'data-request="' + j.id + '|' + x.id + '"',
        ) +
        '</div>',
    )
    .join('')
  // Без подписки прямые запросы недоступны: «0 / 0» ничего не объясняет.
  const limit = cloud.owner ? (cloud.subscription ? limits[cloud.subscription.tier] : 0) : limits[state.tier]
  const details =
    (isCustomer() ? btn('Опубликовать для мастеров города', 'data-board="publish" data-for-job="' + j.id + '"') : '') +
    '<p class="muted">' +
    esc(p.city) +
    ' · Запросы КП ' +
    j.req.length +
    (limit ? ' / ' + limit : ' · прямые запросы — по подписке') +
    '</p>' +
    entries
  if (!matches.length)
    return show(name, details + '<p class="empty">В этом городе пока нет специалистов по этим работам.</p>')
  show(
    name,
    details +
      field(
        'Исполнитель',
        '<select name="provider">' +
          matches.map((x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>').join('') +
          '</select>',
      ) +
      field('Первый день', input('date', 'type="date" min="' + day() + '" required')) +
      field('Последний день (для многодневной работы)', input('endDate', 'type="date" min="' + day() + '"')),
    (f) => {
      const provider = who(f.get('provider')),
        date = f.get('date')
      if (
        !provider ||
        provider.city !== p.city ||
        !provider.skills.includes(j.trade) ||
        !rangeAvailable(provider, date, f.get('endDate') || date)
      )
        throw Error('На эту дату исполнитель недоступен. Выберите другую дату.')
      j.provider = provider.id
      j.date = date
      j.endDate = f.get('endDate') || date
      finish('Исполнитель назначен')
    },
    'Назначить',
  )
  const picker = dialog.querySelector('[name=provider]'),
    date = dialog.querySelector('[name=date]')
  picker.onchange = () => {
    const value = nextAvailable(who(picker.value), day())
    date.min = value || day()
    date.value = value
    date.disabled = !value
    dialog.querySelector('button.primary').disabled = !value
  }
  picker.onchange()
}
async function requestOffer(value, scopeId = '') {
  const [jid, mid] = value.split('|'),
    p = project(),
    j = p.jobs.find((x) => x.id === jid)
  if (!j || !candidates(p, j.trade).some((m) => m.id === mid)) return
  if (mid.startsWith('board-')) {
    // Без действующего тарифа сервер откажет — говорим до подтверждения обмеров, а не после.
    if (cloud.owner && !cloud.subscription)
      return show(
        'Требуется подписка',
        '<p>Для прямого запроса необходим действующий тариф.</p>' + btn('Тарифы', 'data-open-tariffs'),
      )
    const existing = market.mine.find(r => r.project === p.id && r.job === j.id && r.status === 'open')
    const published = existing ? { measured: JSON.parse(existing.measured || '[]') } : null
    show(
      'Прямой запрос КП',
      '<p>' + esc(who(mid).name) + ' · ' + esc(existing?.title || trades[j.trade][1]) + '</p>' +
      (existing ? '<p>Приглашение к открытой заявке</p>' + requestRevisionLabel(existing) +
        requestQuantityList(JSON.parse(existing.quantities || '[]')) : requestScopeField) +
      '<div id="request-geometry"></div>',
      async f => {
        const archive = selectedRequestScope(p, j, f.get('scope'))
        try {
          await boardApi('/invite', {
            target: mid.slice(6),
            ...(existing ? { existingRequest: existing.id } : archive || scopePayload(p, j)),
            confirmed: f.has('confirmRooms'),
            project: p.id,
            job: j.id,
            city: existing?.city || p.city,
            trade: existing?.trade ?? j.trade,
            title: existing?.title || jobLabel(archive ? { ...j, rooms: archive.rooms } : j).slice(0, 120),
            description: 'Просим направить предложение по указанным работам.',
            site_label: p.type + ' · ' + p.city,
            quantities: existing || archive ? [] : jobQuantities(p, j),
          })
          if (!j.req.includes(mid)) j.req.push(mid)
          save()
          market = await boardApi()
          job(jid)
          toast('Прямой запрос доставлен исполнителю')
        } catch (e) {
          if (e.status === 402)
            return show('Требуется подписка', '<p>' + esc(e.message) + '</p>' + btn('Тарифы', 'data-open-tariffs'))
          if (e.status === 409) await refreshMarket().catch(() => {})
          throw e
        }
      },
      'Отправить запрос',
    )
    const form = dialog.querySelector('form'), source = form.elements.scope
    const box = form.querySelector('#request-geometry')
    function updateScope() {
      box.innerHTML = scopeReview(p, j, published || selectedRequestScope(p, j, source?.value))
      form.querySelector('button.primary').disabled = !!box.querySelector('[data-request-edit]')
      dialog.returnToRequest = () => requestOffer(value, source?.value)
    }
    if (source) {
      fillRequestScopePicker(source, p, j, scopeId)
      source.onchange = updateScope
    }
    updateScope()
    return
  }
  if (j.req.includes(mid)) return toast('Запрос уже добавлен')
  if (j.req.length >= limits[state.tier]) return toast('Достигнут лимит запросов вашего тарифа')
  j.req.push(mid)
  if (save()) {
    job(jid)
    toast('Запрос КП сохранён в демо')
  }
}
document.addEventListener('click', (event) => {
  const target = event.target.closest(
    '[data-page],[data-modal],[data-job],[data-person],[data-room],[data-close],[data-doc],[data-tier],[data-request]',
  )
  if (!target) return
  event.preventDefault()
  const d = target.dataset
  if (d.close !== undefined) return dialog.close()
  if (d.page) {
    page = d.page
    if (page === 'people') loadDirectory().catch(() => {})
    room = ''
    return render()
  }
  if (d.room) {
    room = d.room
    return modal('trades')
  }
  if (d.modal) {
    if (d.modal === 'trades') room = ''
    return modal(d.modal)
  }
  if (d.job) {
    if (cloud.owner)
      return loadDirectory()
        .catch(() => {})
        .then(() => job(d.job))
    return job(d.job)
  }
  if (d.person) return person(d.person)
  if (d.doc !== undefined) return documentForm(Number(d.doc))
  if (d.request) return requestOffer(d.request)
  if (d.tier !== undefined) {
    if (cloud.owner) return buyPlan(Number(d.tier))
    state.tier = Number(d.tier)
    if (save()) {
      render()
      toast('Демо-тариф обновлён')
    }
  }
})
document.addEventListener('keydown', (e) => {
  if (e.target.dataset.room && [' ', 'Enter'].includes(e.key)) {
    e.preventDefault()
    room = e.target.dataset.room
    modal('trades')
  }
})
document.addEventListener('change', (e) => {
  const { id, value } = e.target
  if (id === 'projects') {
    state.active = value
    cloud.directory = []
    loadDirectory().catch(() => {})
    room = ''
    tradeFilter = ''
    minRating = ''
    dayFilter = ''
    save()
  } else if (id === 'tradefilter') tradeFilter = value
  else if (id === 'ratingfilter') minRating = value
  else if (id === 'dayfilter') dayFilter = value
  else return
  render()
  document.getElementById(id)?.focus()
})
function startInterface() {
  render()

  // Ссылки вида workspace.html?open=schedule открывают раздел напрямую.
  const entry = new URLSearchParams(location.search).get('open')
  if (entry && nav.some(([key]) => key === entry) && entry !== 'project') {
    page = entry
    render()
  }
  if (entry === 'board') {
    page = 'board'
    render()
  }
  if (entry === 'project') modal('new')
  if (entry === 'profile') {
    modal('profile')
    const rolePicker = dialog.querySelector('#role')
    rolePicker.value = 'Мастер'
    rolePicker.onchange()
  }
}
// The cabinet's first render may need planner and working-sheet functions.
// All deferred workspace scripts must be evaluated before sync starts.
document.addEventListener('DOMContentLoaded', startWorkspace, { once: true })
