let market = { mine: [], available: [], sent: [], profile: null },
  marketRevision = 0
const isCustomer = () => state.user.role === 'Заказчик'
async function boardApi(action = '', body) {
  return requestJson(
    '/api/board' + action,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  )
}
const signin =
  '<a class="button primary" target="_top" href="/signin-with-chatgpt?return_to=%2Fworkspace%3Fopen%3Dboard">Войти для работы с заявками</a>'
const boardStatus = (s) =>
  ({ open: 'Идёт поиск', closed: 'Закрыта', accepted: 'Исполнитель выбран', done: 'Работа завершена' })[s] || ''
function boardError(err) {
  return err.status === 401
    ? signin
    : '<p class="muted">' + esc(err.message || 'Ошибка соединения') + '</p>' + btn('Повторить', 'data-board="refresh"')
}
const marketJob = (r) => state.projects.find((p) => p.id === r.project)?.jobs.find((j) => j.id === r.job)
// КП с позициями «после замера» выбрать нельзя: исполнитель пришлёт точную цену после замера.
const preliminary = (o) => JSON.parse(o.estimate || '[]').some((line) => line.status === 'measure')
function applyMatches() {
  let changed = false
  for (const r of market.mine) {
    const bid = r.offers.find((o) => o.id === r.chosen),
      p = state.projects.find((x) => x.id === r.project),
      j = marketJob(r)
    if (!j || !bid || (j.boardAccepted === bid.id && j.boardTotal === bid.cents && j.endDate === bid.end)) continue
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
    j.boardTotal = bid.cents
    p.quotes = [
      ...(p.quotes || []).filter((q) => !(q.scope === j.id && q.provider === id)),
      {
        provider: id,
        scope: j.id,
        jobs: [j.id],
        cents: bid.cents,
        estimate: JSON.parse(bid.estimate || '[]'),
        additions: (market.events || []).filter(
          (e) => e.request_id === r.id && e.kind === 'change' && e.state === 'approved',
        ),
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
}
function requestCard(r, owner, match) {
  const own = market.sent.find((o) => o.id === r.id)
  const offerView = (o) =>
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
    (offerDateLabel(r, o) ? '<p class="muted">' + offerDateLabel(r, o) + '</p>' : '') +
    (r.status === 'open' && preliminary(o)
      ? '<b>Предварительное КП · ожидает замера</b>'
      : r.status === 'open'
        ? btn('Выбрать предложение', 'data-accept="' + o.id + '" data-rid="' + r.id + '"')
        : r.chosen === o.id
          ? '<b>Выбрано</b>'
          : '') +
    '</div>'
  return (
    '<article class="card tender"><div class="section-head"><h3>' +
    esc(r.title) +
    '</h3><span class="tag">' +
    ((market.invitations || []).some((i) => i.request_id === r.id) ? 'Прямой запрос · ' : '') +
    boardStatus(r.status) +
    '</span></div><p class="muted">' +
    esc(r.site_label) +
    (r.district ? ' · ' + esc(r.district) : '') +
    (r.duration ? ' · ' + r.duration + ' дн.' : '') +
    ' · ' +
    esc(trades[r.trade]?.[1]) +
    (r.preferred ? ' · желательно с ' + ruDate(r.preferred) : '') +
    '</p><p>' +
    esc(r.description) +
    '</p>' +
    roomSchedule(JSON.parse(r.measured || '[]')) +
    (r.plan_revision ? '<p class="muted">Источник объёмов · ' + esc(JSON.parse(r.plan_revision).title) + '</p>' : '') +
    (match
      ? '<p class="muted">' +
        ['Подходит по датам', 'Соседние даты', 'Дата гибкая'][match.rank] +
        ' · можно предложить ' +
        ruDate(match.start) +
        ' — ' +
        ruDate(match.end) +
        '</p>'
      : '') +
    (owner
      ? r.offers.map(offerView).join('') +
        (r.status === 'open'
          ? btn('Закрыть поиск', 'data-shut="' + r.id + '"')
          : r.status === 'done'
            ? r.review
              ? '<p class="muted">Ваш отзыв: ' + r.review + ' / 10</p>'
              : btn('Оставить отзыв', 'data-review="' + r.id + '"', 'primary')
            : r.status === 'closed'
              ? '<p class="muted">Поиск закрыт. Чтобы снова искать исполнителя, опубликуйте заявку по этой работе.</p>'
              : '')
      : (own
          ? '<p class="muted">Ваш вариант · ' +
            money(own.cents) +
            ' · ' +
            ruDate(own.start) +
            ' — ' +
            ruDate(own.end) +
            (own.selected ? ' · Вы выбраны' : '') +
            '</p>'
          : '') +
        (r.status === 'open'
          ? btn(own ? 'Изменить отклик' : 'Предложить свой вариант', 'data-bid="' + r.id + '"', 'primary')
          : '')) +
    discussionActions(r, owner) +
    '</article>'
  )
}
// The board is reloaded on every visit and on every refresh. The profile is posted only when it
// differs from what was last sent, so opening the page does not spend the daily write limit.
async function syncProfile(local) {
  const signature = [local.name, local.city, [...local.skills].sort((a, b) => a - b).join(',')].join('|')
  if (state.profileSignature === signature) return
  await boardApi('/profile', { name: local.name, city: local.city, skills: local.skills })
  state.profileSignature = signature
  save()
}
// behind: обновить страницу под открытым диалогом — после действия в обсуждении она не должна отставать.
async function loadBoard(quiet = false, behind = false) {
  const revision = ++marketRevision
  if (!quiet)
    content.innerHTML =
      title(
        'Заявки на ремонт',
        isCustomer() ? 'Открытый поиск исполнителя по городу и виду работ' : 'Подходящие заказы и ваши предложения',
      ) + '<section id="market-view" aria-live="polite">Загрузка…</section>'
  const view = document.querySelector('#market-view')
  try {
    const local = state.providers.find((m) => m.id === state.user.id)
    if (!quiet && !isCustomer() && local) await syncProfile(local)
    const data = await boardApi()
    if (revision !== marketRevision || !view?.isConnected || (quiet && !behind && !canRefreshBoard(view))) return
    market = data
    applyMatches()
    let items = isCustomer()
      ? market.mine
      : [...market.available, ...market.sent.filter((r) => !market.available.some((x) => x.id === r.id))]
    if (!isCustomer()) for (const r of market.discussed || []) if (!items.some((x) => x.id === r.id)) items.push(r)
    const visible =
      !isCustomer() && searchWindow
        ? openRequestsForWindow(items, searchWindow, day())
        : items.map((request) => ({ request }))
    const html =
      '<div class="actions">' +
      (isCustomer()
        ? btn('Опубликовать заявку', 'data-board="publish"', 'primary')
        : btn('Мои расценки', 'data-rates')) +
      btn('Обновить', 'data-board="refresh"') +
      '</div>' +
      windowNotice() +
      '<div class="stack">' +
      (visible.map(({ request, match }) => requestCard(request, isCustomer(), match)).join('') ||
        '<p class="empty">' +
          (isCustomer()
            ? 'У вас пока нет опубликованных заявок.'
            : searchWindow && market.profile
              ? 'В это окно подходящих заявок пока нет. Сбросьте фильтр, чтобы посмотреть остальные.'
              : market.profile
                ? 'В вашем городе пока нет заявок по вашим специализациям.'
                : 'Заполните город и специализации в профиле исполнителя.') +
          '</p>') +
      '</div>'
    if (!quiet || view.dataset.lastHtml !== html) {
      view.innerHTML = html
      view.dataset.lastHtml = html
    }
  } catch (e) {
    if (view?.isConnected && !quiet) view.innerHTML = boardError(e)
  }
}
function publishForm(jobId, draft = {}) {
  const p = project()
  // Работа, завершённая по заявке, снова свободна для публикации — исполнителя можно выбрать заново.
  const jobs = (p?.jobs || []).filter(
    (j) =>
      (!j.provider || market.mine.some((r) => r.project === p.id && r.job === j.id && r.status === 'done')) &&
      !market.mine.some((r) => r.project === p.id && r.job === j.id && r.status === 'open'),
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
      '<div data-scope-version hidden><label>Источник объёмов<select name="scope"></select></label></div><div id="request-geometry"></div>' +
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
      field('Район (по желанию)', input('district', 'maxlength="100"')) +
      field('Примерная длительность, дней', input('duration', 'type="number" min="1" max="365"')) +
      field('Желаемая дата начала', input('preferred', 'type="date" min="' + day() + '"')),
    async (f) => {
      const j = jobs.find((x) => x.id === f.get('job'))
      const archive = archivedScope(j, f.get('scope'))
      try {
        await boardApi('/publish', {
          project: p.id,
          job: j.id,
          city: p.city,
          trade: j.trade,
          ...(archive || scopePayload(p, j)),
          confirmed: f.has('confirmRooms'),
          quantities: archive ? [] : jobQuantities(p, j),
          title: jobLabel(archive ? { ...j, rooms: archive.rooms } : j).slice(0, 120),
          duration: Number(f.get('duration')) || null,
          district: f.get('district'),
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
      render()
      toast('Заявка опубликована')
    },
    'Запустить поиск',
  )
  const form = dialog.querySelector('form'),
    select = form.elements.job,
    source = form.elements.scope,
    albums = p.issuedAlbums || []
  function archivedScope(job, id) {
    return requestScopeFromAlbum(albums.find(album => album.id === id), job)
  }
  for (const name of ['label', 'note', 'district', 'duration', 'preferred'])
    if (draft[name] != null) form.elements[name].value = draft[name]
  function updateScope() {
    const j = jobs.find((x) => x.id === select.value),
      box = form.querySelector('#request-geometry')
    box.innerHTML = scopeReview(p, j, archivedScope(j, source.value))
    form.querySelector('form > button:last-child').disabled = !!box.querySelector('[data-request-edit]')
    dialog.returnToRequest = () => publishForm(select.value, Object.fromEntries(new FormData(form)))
  }
  function updateVersions(value) {
    const job = jobs.find(j => j.id === select.value)
    const choices = albums.filter(album => requestScopeFromAlbum(album, job))
    source.replaceChildren(new Option('Текущие обмеры', ''), ...choices.map(album => new Option(album.title, album.id)))
    source.value = choices.some(album => album.id === value) ? value : ''
    source.closest('[data-scope-version]').hidden = !choices.length
    updateScope()
  }
  select.onchange = () => updateVersions('')
  source.onchange = updateScope
  updateVersions(draft.scope)
}
function bidForm(id) {
  const r = market.available.find((x) => x.id === id)
  if (!r) return
  const rows = JSON.parse(r.quantities || '[]')
  const existing = market.sent.find((x) => x.id === id)
  const { start, end } = bidDateSuggestion(r, existing, searchWindow, day())
  show(
    'Предложить свой вариант',
    (rows.length ? estimateFields(rows, r.trade, JSON.parse(existing?.estimate || '[]')) : '') +
      field(
        'Стоимость, ₽',
        input(
          'price',
          'type="number" step=".01" min="0" max="99999999999" required value="' +
            (existing ? existing.cents / 100 : '') +
            '"',
        ),
      ) +
      '<div class="checks">' +
      field('Начало', input('start', 'type="date" required min="' + day() + '" value="' + start + '"')) +
      field('Окончание', input('end', 'type="date" required min="' + day() + '" value="' + end + '"')) +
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
        estimate: readEstimate(rows, f),
        cents: Math.round(Number(f.get('price')) * 100),
        note: f.get('note'),
      })
      dialog.close()
      render()
      toast('Предложение отправлено заказчику')
    },
    'Отправить предложение',
  )
  bindEstimate(rows, 'price')
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-board],[data-bid],[data-accept],[data-shut]')
  if (!el) return
  try {
    if (el.dataset.bid) return bidForm(el.dataset.bid)
    if (el.dataset.board === 'publish') return publishForm(el.dataset.forJob)
    if (el.dataset.board === 'open') {
      dialog.close()
      page = 'board'
      return render()
    }
    if (el.dataset.board === 'refresh') return page === 'schedule' ? loadTimeline() : loadBoard()
    if (el.dataset.shut) return closeSearch(el.dataset.shut)
    el.disabled = true
    if (el.dataset.accept) {
      await boardApi('/accept', { request: el.dataset.rid, offer: el.dataset.accept })
      // Выбрать можно и из диалога — сравнения КП или обсуждения со страницы «Требует ответа».
      if (dialog.open) dialog.close()
      await refreshMarket()
      toast('Исполнитель выбран')
      return render()
    }
    await loadBoard()
  } catch (err) {
    toast(err.message)
  } finally {
    el.disabled = false
  }
})
// Отменить закрытие поиска нельзя: если по заявке уже есть предложения, спрашиваем подтверждение.
function closeSearch(id) {
  const r = market.mine.find((x) => x.id === id)
  if (!r) return
  if (!r.offers.length) return shutSearch(id)
  show(
    'Закрыть поиск?',
    '<p>Предложения останутся в обсуждении, но выбрать исполнителя будет нельзя. Отменить закрытие не получится — если работа ещё нужна, заявку придётся опубликовать заново.</p>' +
      btn('Оставить поиск', 'data-cancel'),
    () => shutSearch(id),
    'Закрыть поиск',
  )
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close()
}
async function shutSearch(id) {
  try {
    await boardApi('/close', { request: id })
  } catch (err) {
    if (dialog.open) dialog.close()
    await loadBoard()
    throw err
  }
  if (dialog.open) dialog.close()
  await loadBoard()
  toast('Поиск закрыт')
}

// Доска обновляется сама: статусы предложений и «Требует ответа» меняются, пока страница открыта.
// Обновление не рвёт работу: ждём, пока никто не печатает в форме и диалог закрыт.
function canRefreshBoard(view) {
  return view && !document.hidden && !dialog.open && !view.contains(document.activeElement)
}
// Состояние работ, оформленных через заявку, кабинет берёт с доски и на остальных страницах:
// данные обновляются тихо, а страница перерисовывается, только если что-то изменилось.
const boardSignature = () => JSON.stringify([market.mine, market.events])
async function refreshCabinet() {
  if (!cloud.owner || ['board', 'inbox'].includes(page) || !canRefreshBoard(content)) return
  const before = boardSignature()
  try {
    await refreshMarket()
  } catch {
    return
  }
  if (boardSignature() !== before && canRefreshBoard(content)) render()
}
function autoBoard() {
  if (page === 'board' && canRefreshBoard(document.getElementById('market-view'))) loadBoard(true)
  if (page === 'inbox' && canRefreshBoard(document.getElementById('inbox'))) loadInbox(true)
  refreshCabinet()
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) autoBoard()
})
setInterval(autoBoard, 60000)
