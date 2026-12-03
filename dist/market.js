let market = { mine: [], available: [], sent: [], threads: [], profile: null, inbox: null, chat: false },
  marketRevision = 0,
  marketFilter = '',
  marketTimer = 0,
  stripBusy = false
const isCustomer = () => state.user.role === 'Заказчик'
async function boardApi(action = '', body) {
  const response = await fetch(
    '/api/board' + action,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  )
  const data = await response.json()
  if (!response.ok) {
    const err = new Error(data.error || 'Не удалось загрузить заявки.')
    err.status = response.status
    throw err
  }
  return data
}
async function boardUpload(request, file) {
  const form = new FormData()
  form.append('request', request)
  form.append('file', file, file.name)
  const response = await fetch('/api/board/upload', { method: 'POST', body: form })
  const data = await response.json()
  if (!response.ok) {
    const err = new Error(data.error || 'Не удалось загрузить файл.')
    err.status = response.status
    throw err
  }
  return data.file
}
const signin =
  '<a class="button primary" target="_top" href="/signin-with-chatgpt?return_to=%2Fworkspace%3Fopen%3Dboard">Войти для работы с заявками</a>'
const boardStatus = (s) => ({ open: 'Идёт поиск', closed: 'Поиск закрыт', accepted: 'Исполнитель выбран' })[s] || ''
const offerStates = {
  sent: 'Отправлено, заказчик ещё не смотрел',
  viewed: 'Предложение просмотрено',
  clarify: 'Нужно уточнение',
  chosen: 'Вас выбрали',
  lost: 'Выбран другой исполнитель',
  closed: 'Заказчик закрыл поиск',
}
const askLabels = { question: 'вопрос', range: 'диапазон цены', measure: 'замер' }
function boardError(err) {
  return err.status === 401
    ? signin
    : '<p class="muted">' + esc(err.message || 'Ошибка соединения') + '</p>' + btn('Повторить', 'data-board="refresh"')
}
const marketJob = (r) => state.projects.find((p) => p.id === r.project)?.jobs.find((j) => j.id === r.job)
const findRequest = (id) =>
  [...market.mine, ...market.available, ...market.sent, ...market.threads].find((r) => r.id === id)
const plural = (n, one, few, many) =>
  n +
  ' ' +
  (n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many)
const time = (iso) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) +
  ', ' +
  new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
const pair = (value) => String(value).split('|')
function applyMatches() {
  let changed = false
  for (const r of market.mine) {
    const bid = r.offers.find((o) => o.id === r.chosen),
      p = state.projects.find((x) => x.id === r.project),
      j = marketJob(r)
    if (!j || !bid || j.boardAccepted === bid.id) continue
    const id = 'board-' + bid.public_id
    if (!state.providers.some((m) => m.id === id))
      state.providers.push({
        id,
        name: bid.name,
        city: r.city,
        skills: [r.trade],
        rating: 0,
        days: 0,
        color: '#52694f',
        portfolio: [],
      })
    else {
      const master = state.providers.find((m) => m.id === id)
      if (!master.skills.includes(r.trade)) master.skills.push(r.trade)
    }
    j.provider = id
    j.date = bid.start
    j.endDate = bid.end
    j.boardAccepted = bid.id
    p.quotes = [
      ...(p.quotes || []).filter((q) => !(q.scope === j.id && q.provider === id)),
      {
        provider: id,
        scope: j.id,
        jobs: [j.id],
        cents: bid.cents,
        ref: 'Отклик ' + bid.id.slice(0, 8),
        date: r.created.slice(0, 10),
        title: jobLabel(j),
        start: bid.start,
        end: bid.end,
      },
    ]
    changed = true
  }
  if (changed) save()
  return changed
}

// Messages

function fileView(f) {
  const url = '/api/board/file/' + f.id,
    name = esc(f.name)
  return f.type === 'application/pdf'
    ? '<a class="msg-file" href="' + url + '" target="_blank" rel="noopener">' + name + ' · PDF</a>'
    : '<a class="msg-photo" href="' +
        url +
        '" target="_blank" rel="noopener"><img src="' +
        url +
        '" alt="' +
        name +
        '" loading="lazy"></a>'
}
function messageView(m, name) {
  const who = m.mine ? 'Вы' : m.author === 'owner' ? 'Заказчик' : name
  let body = ''
  if (m.kind === 'range')
    body =
      '<div class="ask"><b>Ориентировочно ' +
      money(m.price_cents) +
      ' — ' +
      money(m.price_max_cents) +
      '</b>' +
      (m.text ? '<p>' + esc(m.text) + '</p>' : '') +
      '</div>'
  else if (m.kind === 'measure')
    body =
      '<div class="ask"><b>Замер' +
      (m.price_cents ? ' за ' + money(m.price_cents) : ' бесплатно') +
      '</b>' +
      (m.text ? '<p>' + esc(m.text) + '</p>' : '') +
      (m.status
        ? '<p class="muted">' +
          (m.status === 'agreed' ? 'Согласовано на ' + ruDate(m.date) : 'Отклонено заказчиком') +
          '</p>'
        : '') +
      '</div>'
  else if (m.text) body = '<p>' + esc(m.text) + '</p>'
  return (
    '<div class="msg ' +
    (m.mine ? 'own' : '') +
    '"><small>' +
    esc(who) +
    ' · ' +
    time(m.created) +
    '</small>' +
    body +
    (m.files?.length ? '<div class="msg-files">' + m.files.map(fileView).join('') + '</div>' : '') +
    '</div>'
  )
}
const notesView = (r) =>
  r.notes?.length
    ? '<div class="notes"><h4>Уточнения заказчика для всех участников</h4>' +
      r.notes.map((m) => messageView(m, '')).join('') +
      '</div>'
    : ''

function requestCard(r, owner) {
  const own = market.sent.find((o) => o.id === r.id)
  const canWrite =
    market.chat && (owner ? r.status !== 'closed' : r.status === 'open' || (r.status === 'accepted' && own?.selected))
  const write = (to, label, cls = '') => (canWrite ? btn(label, 'data-write="' + r.id + '|' + to + '"', cls) : '')
  const tags = (list) =>
    '<span class="tags">' +
    list
      .filter(([, label]) => label)
      .map(([cls, label]) => '<span class="' + cls + '">' + label + '</span>')
      .join('') +
    '</span>'
  let head, body
  if (owner) {
    const pending = []
    if (r.newOffers) pending.push(plural(r.newOffers, 'новое предложение', 'новых предложения', 'новых предложений'))
    if (r.asks.questions) pending.push(plural(r.asks.questions, 'вопрос', 'вопроса', 'вопросов'))
    if (r.asks.measures) pending.push(plural(r.asks.measures, 'замер', 'замера', 'замеров'))
    head = tags([
      ['tag', boardStatus(r.status)],
      ['tag wait', pending.join(', ')],
    ])
    const offers = r.offers
      .map(
        (o) =>
          '<div class="bid"><strong>' +
          esc(o.name) +
          ' · ' +
          money(o.cents) +
          '</strong><p>' +
          esc(o.note) +
          '</p><small>' +
          ruDate(o.start) +
          ' — ' +
          ruDate(o.end) +
          '</small> ' +
          (r.status === 'open'
            ? btn(
                'Выбрать предложение',
                'data-accept="' + o.id + '" data-rid="' + r.id + '"',
                r.newOffers ? 'primary' : '',
              )
            : r.chosen === o.id
              ? '<b>Выбрано</b>'
              : '') +
          write(o.public_id, 'Ответить') +
          '</div>',
      )
      .join('')
    const dialogs = (r.dialogs || [])
      .map((d) => {
        const ask = d.waiting ? d.messages.at(-1) : null
        const measure =
          ask?.kind === 'measure'
            ? '<div class="measure">' +
              input('date', 'type="date" min="' + day() + '" value="' + day(1) + '" aria-label="Дата замера"') +
              btn('Согласовать замер', 'data-measure="agreed|' + r.id + '|' + ask.id + '"', 'primary') +
              btn('Отклонить', 'data-measure="declined|' + r.id + '|' + ask.id + '"') +
              '</div>'
            : ''
        return (
          '<details class="thread" data-thread="' +
          r.id +
          '|' +
          d.with +
          '" ' +
          (d.unread || ask ? 'open' : '') +
          '><summary>Переписка с ' +
          esc(d.name) +
          (ask ? '<span class="tag wait">Ждёт ответа: ' + askLabels[ask.kind] + '</span>' : '') +
          '</summary><div class="msgs">' +
          d.messages
            .map(
              (m) =>
                messageView(m, d.name) +
                (m.mine
                  ? '<div class="msg-tools">' + btn('Для всех', 'data-share="' + r.id + '|' + m.id + '"') + '</div>'
                  : ''),
            )
            .join('') +
          '</div>' +
          measure +
          '<div class="thread-actions">' +
          write(d.with, 'Написать', ask ? 'primary' : '') +
          '</div></details>'
        )
      })
      .join('')
    body =
      offers +
      dialogs +
      '<div class="thread-actions">' +
      (r.status === 'open' ? btn('Закрыть поиск', 'data-shut="' + r.id + '"') : '') +
      write('all', 'Уточнение для всех') +
      '</div>'
  } else {
    const state = own?.state || ''
    head = tags([
      ['tag', boardStatus(r.status)],
      ['tag state-' + state, offerStates[state]],
      ['tag stale', own?.stale ? 'Заказчик не отвечает 14 дней' : ''],
    ])
    const d = r.dialog
    const thread = d
      ? '<details class="thread" data-thread="' +
        r.id +
        '|own" ' +
        (d.unread || d.waiting ? 'open' : '') +
        '><summary>Переписка с заказчиком' +
        (d.unread ? '<span class="tag">Новых ответов: ' + d.unread + '</span>' : '') +
        (d.waiting ? '<span class="tag wait">Ждёт ответа заказчика</span>' : '') +
        '</summary><div class="msgs">' +
        d.messages.map((m) => messageView(m, '')).join('') +
        '</div><div class="thread-actions">' +
        write('', 'Написать') +
        '</div></details>'
      : ''
    const offer = own
      ? '<div class="bid"><strong>Ваш вариант · ' +
        money(own.cents) +
        '</strong>' +
        (own.selected ? ' <span class="tag state-chosen">Вы выбраны</span>' : '') +
        '<p>' +
        esc(own.note) +
        '</p><small>' +
        ruDate(own.start) +
        ' — ' +
        ruDate(own.end) +
        '</small></div>'
      : ''
    body =
      offer +
      thread +
      (canWrite
        ? '<div class="thread-actions">' +
          (r.status === 'open'
            ? btn('Уточнить', 'data-ask="question|' + r.id + '"') +
              btn('Предварительный диапазон', 'data-ask="range|' + r.id + '"') +
              btn('Предложить замер', 'data-ask="measure|' + r.id + '"') +
              btn(own ? 'Изменить отклик' : 'Предложить свой вариант', 'data-bid="' + r.id + '"', 'primary')
            : write('', 'Написать заказчику')) +
          '</div>'
        : '')
  }
  return (
    '<article class="card tender" id="req-' +
    r.id +
    '"><div class="section-head"><h3>' +
    esc(r.title) +
    '</h3>' +
    head +
    '</div><p class="muted">' +
    esc(r.site_label) +
    ' · ' +
    esc(trades[r.trade]?.[1]) +
    (r.preferred ? ' · желательно с ' + ruDate(r.preferred) : '') +
    '</p><p>' +
    esc(r.description) +
    '</p>' +
    notesView(r) +
    body +
    '</article>'
  )
}

// "Требует ответа": for the customer what waits in their requests, for the master what happened to their offers.
function inboxView() {
  if (!market.chat || !market.inbox) return ''
  if (isCustomer()) {
    const lines = market.mine
      .filter((r) => r.status === 'open' && (r.newOffers || r.asks.questions || r.asks.measures))
      .map((r) => {
        const parts = []
        if (r.newOffers) parts.push(plural(r.newOffers, 'новое предложение', 'новых предложения', 'новых предложений'))
        if (r.asks.questions) parts.push(plural(r.asks.questions, 'вопрос', 'вопроса', 'вопросов'))
        if (r.asks.measures) parts.push(plural(r.asks.measures, 'замер', 'замера', 'замеров'))
        return (
          '<li>' +
          btn(esc(r.title) + ': ' + parts.join(', '), 'data-board="open" data-target="req-' + r.id + '"', 'link') +
          '</li>'
        )
      })
    return lines.length
      ? '<section class="card inbox"><h2>Требует ответа</h2><ul>' + lines.join('') + '</ul></section>'
      : ''
  }
  const s = market.inbox.states
  const chips = [
    ['replies', 'Новые ответы', market.inbox.replies],
    ['clarify', 'Нужно уточнение', s.clarify],
    ['viewed', 'Просмотрено', s.viewed],
    ['sent', 'Отправлено', s.sent],
    ['chosen', 'Вас выбрали', s.chosen],
    ['lost', 'Выбран другой', s.lost],
    ['closed', 'Поиск закрыт', s.closed],
  ]
  return (
    '<div class="chips">' +
    chips
      .map(
        ([key, label, n]) =>
          '<button type="button" class="chip' +
          (marketFilter === key ? ' on' : '') +
          (n ? '' : ' zero') +
          '" data-filter="' +
          key +
          '">' +
          label +
          (n ? ' · ' + n : '') +
          '</button>',
      )
      .join('') +
    '</div>'
  )
}
const stateOf = (r) => market.sent.find((o) => o.id === r.id)?.state
function markRead() {
  if (!market.chat) return
  const mine = isCustomer()
  const targets = mine
    ? market.mine.filter((r) => r.newOffers || r.dialogs.some((d) => d.unread))
    : [...market.available, ...market.threads, ...market.sent].filter((r) => r.dialog?.unread)
  for (const r of targets) {
    boardApi('/read', { request: r.id }).catch(() => {})
    r.newOffers = 0
    r.dialogs?.forEach((d) => (d.unread = 0))
    if (r.dialog) r.dialog.unread = 0
  }
}
async function loadBoard(silent = false) {
  const revision = ++marketRevision
  clearInterval(marketTimer)
  const view = silent ? document.querySelector('#market-view') : null
  const opened = new Set(view ? [...view.querySelectorAll('details.thread[open]')].map((d) => d.dataset.thread) : [])
  if (!silent)
    content.innerHTML =
      title(
        'Заявки на ремонт',
        isCustomer()
          ? 'Открытый поиск исполнителя по городу и виду работ'
          : 'Подходящие заказы, ваши предложения и переписка',
      ) + '<section id="market-view" aria-live="polite">Загрузка…</section>'
  const target = document.querySelector('#market-view')
  if (!target) return
  try {
    const local = state.providers.find((m) => m.id === state.user.id)
    if (!isCustomer() && local) await boardApi('/profile', { name: local.name, city: local.city, skills: local.skills })
    const data = await boardApi()
    if (revision !== marketRevision || !target.isConnected) return
    market = data
    applyMatches()
    const items = isCustomer()
      ? market.mine
      : [
          ...market.available,
          ...market.threads,
          ...market.sent.filter(
            (r) => !market.available.some((x) => x.id === r.id) && !market.threads.some((x) => x.id === r.id),
          ),
        ]
    const shown = items.filter(
      (r) => !marketFilter || (marketFilter === 'replies' ? r.dialog?.unread : stateOf(r) === marketFilter),
    )
    target.innerHTML =
      inboxView() +
      '<div class="actions">' +
      (isCustomer() ? btn('Опубликовать заявку', 'data-board="publish"', 'primary') : '') +
      btn('Обновить', 'data-board="refresh"') +
      '</div><div class="stack">' +
      (shown.map((r) => requestCard(r, isCustomer())).join('') ||
        '<p class="empty">' +
          (items.length
            ? 'В этом разделе пока пусто.'
            : isCustomer()
              ? 'У вас пока нет опубликованных заявок.'
              : market.profile
                ? 'В вашем городе пока нет заявок по вашим специализациям.'
                : 'Заполните город и специализации в профиле исполнителя.') +
          '</p>') +
      '</div>'
    for (const d of target.querySelectorAll('details.thread')) if (opened.has(d.dataset.thread)) d.open = true
    markRead()
    // The page stays current while it is open: statuses change without a manual refresh.
    marketTimer = setInterval(() => {
      if (page === 'board' && !document.hidden && !dialog.open && !document.activeElement?.closest('#market-view'))
        loadBoard(true)
    }, 60000)
  } catch (e) {
    if (target.isConnected) target.innerHTML = boardError(e)
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && page === 'board' && !dialog.open && !document.activeElement?.closest('#market-view'))
    loadBoard(true)
})

// The dashboard shows what waits for the customer's answer right at the entrance.
async function inboxStrip() {
  if (stripBusy) return
  stripBusy = true
  try {
    market = await boardApi()
    if (applyMatches() && page === 'project') content.innerHTML = dashboard(project())
    if (page !== 'project') return
    const html = inboxView()
    if (html) content.insertAdjacentHTML('afterbegin', html)
  } catch {
  } finally {
    stripBusy = false
  }
}

// Composers

// Photos are resized in the browser so that a phone picture does not exceed the limit.
async function shrink(file, edge = 1600) {
  if (!file.type.startsWith('image/')) return file
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}
const rubles = (name, label, extra = '') =>
  field(label, input(name, 'type="number" step=".01" min="0" max="99999999999" ' + extra))
function messageForm(kind, requestId, to, text = '') {
  const r = findRequest(requestId)
  if (!r) return toast('Заявка не найдена. Обновите страницу.')
  const owner = isCustomer()
  const dialog_ =
    owner && to !== 'all' ? market.mine.find((x) => x.id === r.id)?.dialogs.find((d) => d.with === to) : null
  const heading = {
    question: 'Уточнить у заказчика',
    range: 'Предварительный диапазон',
    measure: 'Предложить замер',
    message: owner ? 'Ответить мастеру' : 'Написать заказчику',
    note: 'Уточнение для всех участников',
  }[kind]
  const prices =
    kind === 'range'
      ? '<div class="checks">' + rubles('min', 'От, ₽', 'required') + rubles('max', 'До, ₽', 'required') + '</div>'
      : kind === 'measure'
        ? rubles('price', 'Стоимость замера, ₽ (0 — бесплатно)', 'required value="0"')
        : ''
  show(
    (heading || '') + (dialog_ ? ': ' + esc(dialog_.name) : ''),
    '<p class="muted">' +
      esc(r.title) +
      ' · ' +
      esc(r.site_label) +
      '</p>' +
      field(
        kind === 'question' ? 'Вопрос' : 'Сообщение',
        '<textarea name="text" maxlength="1800" rows="4" ' +
          (kind === 'message' || kind === 'question' ? 'required' : '') +
          '>' +
          esc(text) +
          '</textarea>',
      ) +
      prices +
      field('Фотографии или PDF', input('files', 'type="file" accept="image/*,.pdf,application/pdf" multiple')) +
      '<p class="muted">До 6 файлов, каждый до 5 МБ. Фотографии сжимаются перед отправкой.</p>',
    async (f) => {
      const files = []
      for (const file of f.getAll('files').filter((x) => x.size))
        files.push((await boardUpload(r.id, await shrink(file))).id)
      const body = { request: r.id, kind: kind === 'note' ? 'message' : kind, text: f.get('text') || '', files }
      if (kind === 'range') {
        body.price_cents = Math.round(Number(f.get('min')) * 100)
        body.price_max_cents = Math.round(Number(f.get('max')) * 100)
      }
      if (kind === 'measure') body.price_cents = Math.round(Number(f.get('price')) * 100)
      if (owner && kind === 'message') body.to = to
      if (owner && kind === 'note') body.to_all = true
      await boardApi('/message', body)
      dialog.close()
      await loadBoard()
      toast(
        kind === 'question'
          ? 'Вопрос отправлен заказчику'
          : kind === 'measure'
            ? 'Замер предложен'
            : kind === 'range'
              ? 'Диапазон отправлен'
              : 'Сообщение отправлено',
      )
    },
    kind === 'question'
      ? 'Спросить'
      : kind === 'measure'
        ? 'Предложить замер'
        : kind === 'range'
          ? 'Отправить диапазон'
          : 'Отправить',
  )
}
function publishForm(jobId) {
  const p = project()
  const jobs = (p?.jobs || []).filter(
    (j) => !j.provider && !market.mine.some((r) => r.project === p.id && r.job === j.id && r.status === 'open'),
  )
  if (!jobs.length)
    return show(
      'Открытый поиск',
      '<p>Для публикации нужна свободная работа в текущем проекте. Уже открытые заявки доступны в разделе «Заявки».</p>' +
        btn('Мои заявки', 'data-board="open"'),
    )
  show(
    'Открытый поиск',
    field(
      'Работа',
      '<select name="job">' +
        jobs
          .map(
            (j) =>
              '<option value="' +
              esc(j.id) +
              '" ' +
              (j.id === jobId ? 'selected' : '') +
              '>' +
              esc(jobLabel(j)) +
              '</option>',
          )
          .join('') +
        '</select>',
    ) +
      '<p class="muted">Заявку увидят исполнители в городе ' +
      esc(p.city) +
      '. Укажите объём работ и условия. Точный адрес и документы проекта остаются в кабинете.</p>' +
      field(
        'Название объекта для мастеров',
        input('label', 'required maxlength="100" value="' + esc(p.type + ' · ' + p.city) + '"'),
      ) +
      field(
        'Описание для исполнителей',
        '<textarea name="note" required maxlength="1800" rows="3" placeholder="Например, уложить линолеум на кухне, 18 м². Нужен замер."></textarea>',
      ) +
      field('Желаемая дата начала', input('preferred', 'type="date" min="' + day() + '"')),
    async (f) => {
      const j = jobs.find((x) => x.id === f.get('job'))
      try {
        await boardApi('/publish', {
          project: p.id,
          job: j.id,
          city: p.city,
          trade: j.trade,
          title: jobLabel(j).slice(0, 120),
          description: f.get('note'),
          site_label: f.get('label'),
          preferred: f.get('preferred'),
        })
      } catch (e) {
        if (e.status === 401) {
          show('Вход для публикации', signin)
          return
        }
        throw e
      }
      dialog.close()
      page = 'board'
      await loadBoard()
      toast('Заявка опубликована')
    },
    'Запустить поиск',
  )
}
function bidForm(id) {
  const r = market.available.find((x) => x.id === id)
  if (!r) return
  const existing = market.sent.find((x) => x.id === id),
    start = existing?.start || [day(), r.preferred || ''].sort().pop()
  show(
    'Предложить свой вариант',
    field(
      'Стоимость, ₽',
      input(
        'price',
        'type="number" step=".01" min=".01" max="99999999999" required value="' +
          (existing ? existing.cents / 100 : '') +
          '"',
      ),
    ) +
      '<div class="checks">' +
      field('Начало', input('start', 'type="date" required min="' + day() + '" value="' + start + '"')) +
      field(
        'Окончание',
        input('end', 'type="date" required min="' + day() + '" value="' + (existing?.end || start) + '"'),
      ) +
      '</div>' +
      field(
        'Что входит в предложение',
        '<textarea required name="note" maxlength="1800" rows="3">' + esc(existing?.note || '') + '</textarea>',
      ),
    async (f) => {
      const s = f.get('start'),
        e = f.get('end')
      if (e < s) throw Error('Проверьте даты предложения.')
      const local = state.providers.find((m) => m.id === state.user.id)
      if (local && !rangeAvailable(local, s, e))
        throw Error('Период пересекается с занятостью или выходит за ваш график.')
      await boardApi('/offer', {
        request: id,
        start: s,
        end: e,
        cents: Math.round(Number(f.get('price')) * 100),
        note: f.get('note'),
      })
      dialog.close()
      await loadBoard()
      toast('Предложение отправлено заказчику')
    },
    'Отправить предложение',
  )
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest(
    '[data-board],[data-bid],[data-accept],[data-shut],[data-write],[data-ask],[data-share],[data-measure],[data-filter]',
  )
  if (!el) return
  const d = el.dataset
  try {
    if (d.filter !== undefined) {
      marketFilter = marketFilter === d.filter ? '' : d.filter
      return await loadBoard(true)
    }
    if (d.write) {
      const [request, to] = pair(d.write)
      return messageForm(to === 'all' ? 'note' : 'message', request, to)
    }
    if (d.ask) {
      const [kind, request] = pair(d.ask)
      return messageForm(kind, request, '')
    }
    if (d.share) {
      const [request, id] = pair(d.share)
      const m = market.mine
        .find((x) => x.id === request)
        ?.dialogs.flatMap((x) => x.messages)
        .find((x) => x.id === id)
      if (m) return messageForm('note', request, 'all', m.text)
    }
    if (el.dataset.bid) return bidForm(el.dataset.bid)
    if (d.board === 'publish') return publishForm(d.forJob)
    if (d.board === 'open') {
      dialog.close()
      page = 'board'
      await loadBoard()
      if (d.target) document.getElementById(d.target)?.scrollIntoView({ block: 'start' })
      return
    }
    if (d.board === 'refresh') return page === 'schedule' ? loadTimeline() : loadBoard()
    el.disabled = true
    if (d.measure) {
      const [status, request, message] = pair(d.measure)
      const when = el.closest('.measure').querySelector('input').value
      await boardApi('/measure', { request, message, status, date: status === 'agreed' ? when : '' })
      await loadBoard()
      toast(status === 'agreed' ? 'Замер согласован на ' + ruDate(when) : 'Замер отклонён')
      return
    }
    if (d.accept) await boardApi('/accept', { request: d.rid, offer: d.accept })
    if (d.shut) await boardApi('/close', { request: d.shut })
    await loadBoard()
  } catch (err) {
    toast(err.message)
  } finally {
    el.disabled = false
  }
})
