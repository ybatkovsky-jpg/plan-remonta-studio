let searchWindow = null
const windowNotice = () =>
  !isCustomer() && searchWindow
    ? '<p class="muted">Свободное окно: ' +
      ruDate(searchWindow.start) +
      ' — ' +
      ruDate(searchWindow.end) +
      '. Сначала точные совпадения, затем соседние даты и заявки без даты. ' +
      btn('Сбросить', 'data-reset-window') +
      '</p>'
    : ''
const eventNames = {
  question: 'Вопрос',
  visit: 'Предложение замера',
  range: 'Предварительная цена',
  reply: 'Сообщение',
  pin: 'Метка на плане',
  fix: 'Ответ по замечанию',
  change: 'Дополнительные работы',
  done: 'Работа выполнена',
  review: 'Отзыв заказчика',
}
const requestRecord = (id) =>
  [...market.mine, ...market.available, ...market.sent, ...(market.discussed || [])].find((r) => r.id === id)
function requestOwner(r) {
  return market.mine.some((x) => x.id === r.id)
}
const eventsFor = (id) => (market.events || []).filter((e) => e.request_id === id)
function discussionActions(r, owner) {
  // После приёмки заявку не меняют: допработы и замечания на плане остаются для работ в исполнении.
  const selected = owner
    ? r.status === 'accepted'
    : market.sent.some((x) => x.id === r.id && x.selected && x.status === 'accepted')
  return (
    '<div class="actions thread-actions">' +
    btn('Обсуждение', 'data-thread="' + r.id + '"') +
    (owner && r.offers?.length ? btn('Сравнить КП', 'data-compare="' + r.id + '"') : '') +
    (!owner && r.status === 'open' ? btn('Предложить замер', 'data-event="visit" data-r="' + r.id + '"') : '') +
    (selected ? btn('Фото и замечания', 'data-map="' + r.id + '"') :
      owner && r.status === 'done' ? btn('Доступ к плану', 'data-map="' + r.id + '"') : '') +
    (!owner && selected ? btn('Согласовать допработы', 'data-event="change" data-r="' + r.id + '"') : '') +
    '</div>'
  )
}
async function refreshMarket() {
  market = await boardApi()
  applyMatches()
}
// Страница под диалогом не отстаёт от только что изменённого состояния.
async function refreshBehind() {
  if (page === 'board') await loadBoard(true, true)
  else if (page === 'inbox') await loadInbox(true, true)
  else render()
}
function compareBids(r) {
  const bids = r.offers
  if (!bids?.length) return
  const items = JSON.parse(r.quantities || '[]')
  const header = bids.map((b) => '<th>' + esc(b.name) + '</th>').join('')
  const rows = items
    .map(
      (op, i) =>
        '<tr><th>' +
        esc(op.label) +
        '<small>' +
        esc(op.unit) +
        '</small></th>' +
        bids
          .map((b) => {
            const l = JSON.parse(b.estimate || '[]')[i]
            return (
              '<td>' +
              (!l
                ? 'Без разбивки'
                : l.status === 'measure'
                  ? 'После замера'
                  : l.status === 'excluded'
                    ? 'Не включено'
                    : money(l.sum) + '<small>' + l.qty + ' × ' + money(l.rate) + '</small>') +
              '</td>'
            )
          })
          .join('') +
        '</tr>',
    )
    .join('')
  show(
    'Сравнение предложений',
    '<div class="matrix"><table><thead><tr><th>Операция</th>' +
      header +
      '</tr></thead><tbody>' +
      rows +
      '<tr><th>Стоимость известных позиций</th>' +
      bids.map((b) => '<td>' + money(b.cents) + '</td>').join('') +
      '</tr><tr><th>Сроки</th>' +
      bids
        .map(
          (b) =>
            '<td>' +
            ruDate(b.start) +
            ' — ' +
            ruDate(b.end) +
            (offerDateLabel(r, b) ? '<small>' + offerDateLabel(r, b) + '</small>' : '') +
            '</td>',
        )
        .join('') +
      '</tr><tr><th>Условия</th>' +
      bids.map((b) => '<td>' + esc(b.note) + '</td>').join('') +
      '</tr></tbody></table></div>' +
      // Заказчик выбирает исполнителя прямо здесь: иначе из сравнения некуда перейти к решению.
      (requestOwner(r) && r.status === 'open'
        ? '<div class="actions">' +
          bids
            .filter((b) => !preliminary(b))
            .map(
              (b) =>
                btn(
                  'Выбрать предложение · ' + esc(b.name),
                  'data-accept="' + b.id + '" data-rid="' + r.id + '"',
                ),
            )
            .join('') +
          btn('Обсуждение', 'data-thread="' + r.id + '"') +
          '</div>'
        : ''),
  )
  boardApi('/seen', { request: r.id }).catch(() => {})
}
// Ответил ли исполнитель на замечание: событие fix ссылается на метку.
const answered = (pin) => (market.events || []).some((x) => x.kind === 'fix' && x.extra?.pin === pin.id)
function detailText(e) {
  const x = e.extra
  if (e.kind === 'visit')
    return (
      ruDate(x.date) +
      ' · ' +
      money(x.fee) +
      ' · ' +
      { open: 'предложено', approved: 'дата подтверждена', declined: 'отклонено' }[e.state]
    )
  if (e.kind === 'range') return money(x.low) + ' — ' + money(x.high)
  if (e.kind === 'change')
    return (
      money(x.base) +
      ' + ' +
      money(x.delta) +
      ' = ' +
      money(x.base + x.delta) +
      ' · завершение ' +
      ruDate(x.end) +
      ' · ' +
      { open: 'ожидает решения', approved: 'согласовано', declined: 'отклонено' }[e.state]
    )
  if (e.kind === 'pin')
    return (
      x.room +
      ' · ' +
      (e.state === 'approved'
        ? 'устранение подтверждено'
        : e.state === 'declined'
          ? 'исправление не принято'
          : answered(e)
            ? 'исправление на проверке'
            : 'ждёт ответа исполнителя')
    )
  if (e.kind === 'done')
    return { open: 'ожидает приёмки заказчиком', approved: 'работа принята', declined: 'возвращена с замечаниями' }[
      e.state
    ]
  return ''
}
function eventHtml(e, r, owner, onPlan = false) {
  const attr = ' data-r="' + r.id + '" data-peer="' + esc(e.public_id) + '"'
  return (
    '<article class="bid"><strong>' +
    eventNames[e.kind] +
    ' · ' +
    esc(e.from_owner ? 'Заказчик' : e.name) +
    '</strong><p>' +
    esc(e.note) +
    '</p><small>' +
    esc(detailText(e)) +
    '</small>' +
    (!onPlan && e.kind === 'pin' && e.extra.map === 'actual' && e.extra.revisionKey
      ? btn('Показать отметку · план №' + esc(e.extra.planNumber || 1),
        'data-map="' + esc(r.id) + '" data-map-version="' + esc(e.extra.revisionKey) + '" data-map-pin="' + esc(e.id) + '"')
      : '') +
    (e.has_photo
      ? '<img loading="lazy" class="discussion-photo" alt="Фото к записи" src="/api/board/photo?id=' +
        encodeURIComponent(e.id) +
        '">'
      : '') +
    (e.extra.files || [])
      .map((f) => {
        const url = '/api/work/attachment?id=' + encodeURIComponent(f.id)
        const image = ['image/jpeg', 'image/png'].includes(f.mime)
        return (
          '<figure class="discussion-attachment">' +
          (image
            ? '<img loading="lazy" class="discussion-photo" alt="' + esc(f.name) + '" src="' + url + '&preview=1">'
            : '') +
          '<figcaption><a download href="' +
          url +
          '">' +
          esc(f.name) +
          '</a></figcaption></figure>'
        )
      })
      .join('') +
    '<div class="actions">' +
    (owner && e.from_owner && e.kind === 'reply' && r.status === 'open'
      ? btn('Добавить текст в заявку', 'data-clarify="' + e.id + '"' + attr)
      : '') +
    (owner && e.kind === 'done' && e.state === 'open'
      ? btn('Принять работу', 'data-resolve="' + e.id + '" data-choice="yes"' + attr, 'primary') +
        btn('Есть замечания', 'data-resolve="' + e.id + '"' + attr)
      : '') +
    (owner && e.state === 'open' && (e.kind === 'visit' || (e.kind === 'pin' && answered(e)))
      ? btn(
          e.kind === 'visit' ? 'Подтвердить дату' : 'Подтвердить устранение',
          'data-resolve="' + e.id + '" data-choice="yes"' + attr,
        ) + (e.kind === 'visit' ? btn('Отклонить дату', 'data-resolve="' + e.id + '"' + attr) : '')
      : '') +
    (owner && e.kind === 'change' && e.state === 'open'
      ? btn('Согласовать', 'data-resolve="' + e.id + '" data-choice="yes"' + attr, 'primary') +
        btn('Отклонить', 'data-resolve="' + e.id + '"' + attr)
      : '') +
    // Отвечать по замечанию — работа исполнителя; заказчик подтверждает устранение кнопкой выше.
    (!owner && e.kind === 'pin' && e.state === 'open'
      ? btn('Ответить по замечанию', 'data-event="fix" data-pin="' + e.id + '"' + attr)
      : '') +
    '</div></article>'
  )
}
function peersFor(r) {
  const map = new Map()
  for (const x of [...(r.offers || []), ...eventsFor(r.id)]) map.set(x.public_id, x.name)
  return [...map]
}
// КП исполнителя в переписке заказчика: цена видна рядом с сообщениями, выбрать можно отсюда же.
function ownerOffer(bid, r) {
  const period = money(bid.cents) + ' · ' + ruDate(bid.start) + ' — ' + ruDate(bid.end)
  if (r.chosen === bid.id) return '<p class="muted">Выбрано · ' + period + '</p>'
  if (r.status !== 'open') return ''
  return preliminary(bid)
    ? '<p class="muted">Предварительное КП · ' + period + ' · ожидает замера</p>'
    : '<p>' +
        period +
        (bid.note ? '<br><small>' + esc(bid.note) + '</small>' : '') +
        '</p>' +
        btn('Выбрать предложение', 'data-accept="' + bid.id + '" data-rid="' + r.id + '"', 'primary')
}
function thread(r) {
  const owner = requestOwner(r),
    events = eventsFor(r.id)
  // Переписка открыта, пока идёт поиск, и с выбранным исполнителем — после: по остальным заявкам сервер сообщений не принимает.
  const chosen = r.offers?.find((o) => o.id === r.chosen)?.public_id || ''
  const canTalk = (peer) => r.status === 'open' || (Boolean(peer) && peer === chosen)
  const options = owner
    ? peersFor(r)
        // Участника без сообщений показываем, только если ему можно ответить.
        .filter(([id]) => canTalk(id) || events.some((e) => e.public_id === id))
      .map(([id, name]) => {
        const bid = r.offers?.find((o) => o.public_id === id)
        return (
          '<section><h3>' +
          esc(name) +
          '</h3>' +
          (bid ? ownerOffer(bid, r) : '') +
          events
            .filter((e) => e.public_id === id)
            .map((e) => eventHtml(e, r, true))
            .join('') +
          (canTalk(id) ? btn('Ответить', 'data-event="reply" data-r="' + r.id + '" data-peer="' + esc(id) + '"') : '') +
          '</section>'
        )
      })
        .join('')
    : events.map((e) => eventHtml(e, r, false)).join('')
  show(
    'Обсуждение · ' + r.title,
    '<div class="stack">' +
      (options || '<p class="muted">Сообщений пока нет.</p>') +
      (!owner && r.status === 'open'
        ? '<div class="actions">' +
          ['question', 'visit', 'range']
            .map((kind) => btn(eventNames[kind], 'data-event="' + kind + '" data-r="' + r.id + '"'))
            .join('') +
          '</div>'
        : '') +
      (r.status === 'closed'
        ? '<p class="muted">' +
          (owner
            ? 'Поиск закрыт. Предложения сохранены для истории, переписка недоступна.'
            : 'Заказчик закрыл поиск — переписка недоступна.') +
          '</p>'
        : '') +
      (!owner && r.selected && r.status === 'accepted' && !events.some((e) => e.kind === 'done' && e.state === 'open')
        ? btn('Работа выполнена', 'data-event="done" data-r="' + r.id + '"', 'primary')
        : '') +
      (owner && r.status === 'done' && !r.review
        ? btn('Оставить отзыв', 'data-review="' + r.id + '"', 'primary')
        : '') +
      (!owner && (r.status === 'open' || r.selected) && (events.length || r.selected || r.offer_id)
        ? btn('Ответить', 'data-event="reply" data-r="' + r.id + '"')
        : '') +
      '</div>',
  )
  boardApi('/seen', { request: r.id }).catch(() => {})
}
async function photoData(f) {
  if (!f.get('photo')?.size) return null
  const images = await profileImages(f, 'photo', 850)
  const data = images[0].data.split(',')[1]
  if (data.length > 650000) throw Error('Выберите фото меньшего размера.')
  return data
}
// После отказа заказчик сразу может пояснить, чем не подошло предложение; по завершённой работе пояснение обязательно.
const declinePrompts = {
  done: { heading: 'Замечания по работе', label: 'Что нужно исправить', toast: 'Замечания отправлены мастеру', required: true },
  visit: { heading: 'Дата не подошла', label: 'Какая дата удобнее (по желанию)', toast: 'Ответ отправлен мастеру' },
  change: { heading: 'Допработа не согласована', label: 'Почему (по желанию)', toast: 'Ответ отправлен мастеру' },
}
function eventForm(kind, r, peer, pin, location, prompt = false) {
  const operation = kind === 'pin' && location?.map === 'actual'
    ? Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('')
    : null
  let pinUploads = []
  let needsPinLocation = false
  const owner = requestOwner(r),
    chosen = r.offers?.find((x) => x.id === r.chosen),
    my = market.sent.find((x) => x.id === r.id)
  peer = peer || chosen?.public_id || ''
  const fee = (name, label, min) => field(label, input(name, 'type="number" step=".01" min="' + min + '" required'))
  let extras = ''
  if (kind === 'visit')
    extras =
      field('Предлагаемая дата', input('date', 'type="date" min="' + day() + '" value="' + day() + '" required')) +
      fee('fee', 'Цена замера, ₽ (0 — бесплатно)', 0)
  if (kind === 'range') extras = fee('low', 'Ориентировочная цена от, ₽', '.01') + fee('high', 'До, ₽', '.01')
  if (kind === 'change')
    extras =
      '<p class="muted">Текущая стоимость: ' +
      money(my.cents) +
      '</p>' +
      fee('delta', 'Доплата, ₽', '.01') +
      field('Новая дата завершения', input('end', 'type="date" required value="' + my.end + '"'))
  if (kind === 'pin')
    extras = field('Помещение', input('room', 'maxlength="70" required value="' + esc(location.room) + '"'))
  show(
    prompt ? prompt.heading : eventNames[kind],
    extras +
      field(
        prompt ? prompt.label : kind === 'change' ? 'Что изменилось и почему' : 'Текст',
        '<textarea name="note"' + (prompt && !prompt.required ? '' : ' required') + ' maxlength="1400" rows="3"></textarea>',
      ) +
      field('Фото для просмотра', input('photo', 'type="file" accept="image/*"')) +
      field(
        'Вложения · PDF, PNG, JPEG, до 6 файлов по 5 МБ',
        input('attachments', 'type="file" multiple accept="application/pdf,image/jpeg,image/png"'),
      ) + (operation ? '<div data-pin-relocate hidden><p>План изменился. Выберите место замечания на новой версии.</p>' +
        '<button type="button" class="button" data-new-pin-location>Выбрать точку на новом плане</button></div>' : ''),
    async (f) => {
      if (needsPinLocation) return
      const photo = await photoData(f)
      // Необязательное пояснение к отказу можно пропустить: сам отказ уже доставлен.
      if (
        prompt &&
        !prompt.required &&
        !f.get('note').trim() &&
        !photo &&
        ![...f.getAll('attachments')].some((file) => file.size)
      )
        return thread(requestRecord(r.id))
      const b = { kind, request: r.id, peer, pin, note: f.get('note'), photo }
      for (const key of ['date', 'end', 'room']) if (f.has(key)) b[key] = f.get(key)
      for (const key of ['delta', 'low', 'high', 'fee']) if (f.has(key)) b[key] = Math.round(Number(f.get(key)) * 100)
      if (location) Object.assign(b, { x: location.x, y: location.y })
      if (location) b.map = location.map || 'typical'
      if (location?.revisionKey) b.revisionKey = location.revisionKey
      if (operation) b.operation = operation
      const attachments = f.getAll('attachments').filter((file) => file.size)
      if (attachments.length + (b.photo ? 1 : 0) > 6 || attachments.some((file) => file.size > 5242880))
        throw Error('До шести файлов по 5 МБ.')
      const uploads = operation ? pinUploads : []
      for (const [index, file] of attachments.entries()) {
        if (uploads[index]) continue
        const query = new URLSearchParams({ request: r.id, peer: peer || '', name: file.name })
        if (operation) query.set('uploadKey', operation + '-' + index)
        const uploaded = await cloudRequest(
          'upload?' + query,
          null,
          { method: 'POST', body: file },
        )
        uploads[index] = uploaded.id
      }
      b.files = uploads.slice(0, attachments.length)
      let receipt
      try {
        receipt = await boardApi('/event', b)
      } catch (error) {
        if (!operation || error.code !== 'plan_revision_changed' || !form.isConnected) throw error
        needsPinLocation = true
        form.querySelector('[data-pin-relocate]').hidden = false
        form.querySelector('button.primary').style.display = 'none'
        form.querySelector('[data-new-pin-location]').focus()
        return
      }
      await refreshMarket()
      await refreshBehind()
      thread(requestRecord(r.id))
      toast(receipt.replayed ? 'Это замечание уже отправлено.' :
        prompt ? prompt.toast : owner ? 'Ответ передан мастеру' : 'Запись передана заказчику')
    },
    'Отправить',
  )
  const form = dialog.querySelector('form')
  if (operation) {
    form.querySelector('[name=attachments]').onchange = () => { pinUploads = [] }
    const relocate = form.querySelector('[data-new-pin-location]')
    relocate.onclick = async () => {
      relocate.disabled = true
      try {
        const shared = await cloudRequest('plan?request=' + encodeURIComponent(r.id))
        if (!form.isConnected || !dialog.open) return
        if (!shared.available || shared.planAccess?.shared === false) throw Error('Текущий план недоступен.')
        // Keep the original form nodes so text, selected files and uploaded IDs survive.
        const editor = [...dialog.childNodes]
        const restore = () => dialog.replaceChildren(...editor)
        actualMap(r, shared, '', {
          choose(x, y) {
            location = { ...location, x, y, revisionKey: shared.revisionKey }
            needsPinLocation = false
            restore()
            form.querySelector('[data-pin-relocate]').hidden = true
            form.querySelector('button.primary').style.removeProperty('display')
            form.querySelector('[name=note]').focus()
          },
          cancel() { restore(); relocate.focus() },
        })
      } catch (error) {
        toast(error.message)
      } finally {
        relocate.disabled = false
      }
    }
  }
}
async function pinMap(r, typical = false, revision = '', pinId = '') {
  const shared = await cloudRequest('plan?request=' + encodeURIComponent(r.id) + (revision ? '&revision=' + encodeURIComponent(revision) : ''))
  if (shared.available && !typical) return actualMap(r, shared, pinId)
  if (!shared.available && r.status === 'done') return toast('По этой заявке план не передавался.')
  const markers = eventsFor(r.id).filter((e) => e.kind === 'pin' && e.extra.map !== 'actual')
  show(
    'Фото и замечания · ' + r.title,
    (shared.available
      ? btn('План объекта', 'data-map="' + r.id + '"')
      : requestOwner(r)
        ? btn('Передать план назначенному мастеру', 'data-share-plan="' + r.id + '"')
        : '') +
      '<p class="muted">Нажмите на комнату типовой схемы, чтобы прикрепить фото или замечание. Название комнаты можно уточнить.</p><div class="pin-surface">' +
      iso().replaceAll('data-room=', 'data-pin-room=').replace('<footer>Типовая планировка</footer>', '') +
      markers
        .map(
          (e, i) =>
            '<button class="map-pin" style="left:' +
            100 * e.extra.x +
            '%;top:' +
            100 * e.extra.y +
            '%" data-jump="' +
            e.id +
            '">' +
            (i + 1) +
            '</button>',
        )
        .join('') +
      '</div>' +
      markers
        .map(
          (e) =>
            '<section id="pin-' +
            e.id +
            '">' +
            eventHtml(e, r, requestOwner(r)) +
            eventsFor(r.id)
              .filter((x) => x.extra.pin === e.id)
              .map((x) => eventHtml(x, r, requestOwner(r)))
              .join('') +
            '</section>',
        )
        .join(''),
  )
  const surface = dialog.querySelector('.pin-surface')
  surface.onclick = (e) => {
    const jump = e.target.closest('[data-jump]')
    if (jump) return dialog.querySelector('#pin-' + jump.dataset.jump)?.scrollIntoView()
    const target = e.target.closest('[data-pin-room]')
    if (!target) return
    const rect = surface.getBoundingClientRect()
    eventForm('pin', r, null, null, {
      room: target.dataset.pinRoom,
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    })
  }
  surface.onkeydown = (e) => {
    if (['Enter', ' '].includes(e.key) && e.target.dataset.pinRoom) {
      e.preventDefault()
      const node = e.target.getBoundingClientRect(),
        box = surface.getBoundingClientRect()
      eventForm('pin', r, null, null, {
        room: e.target.dataset.pinRoom,
        x: (node.left + node.width / 2 - box.left) / box.width,
        y: (node.top + node.height / 2 - box.top) / box.height,
      })
    }
  }
}
// Итоги предложений мастера по заявке: даты замеров, допработы, замечания на плане, приёмка, отзыв.
function proposalOutcomes(r) {
  const events = eventsFor(r.id),
    visit = events.filter((e) => e.kind === 'visit').at(-1),
    change = events.filter((e) => e.kind === 'change').at(-1),
    done = events.filter((e) => e.kind === 'done').at(-1),
    review = events.filter((e) => e.kind === 'review').at(-1)
  const unanswered = events.filter((e) => e.kind === 'pin' && e.state === 'open' && !answered(e)).length
  return {
    unanswered,
    returned: done?.state === 'declined',
    html:
      (visit?.state === 'approved'
        ? '<p class="muted">Дата замера подтверждена · ' + ruDate(visit.extra.date) + '</p>'
        : '') +
      (visit?.state === 'declined' ? '<p>Дата замера отклонена заказчиком</p>' : '') +
      (change
        ? '<p' +
          (change.state === 'declined' ? '' : ' class="muted"') +
          '>' +
          (change.state === 'open'
            ? 'Допработа ждёт решения заказчика'
            : change.state === 'approved'
              ? 'Допработа согласована'
              : 'Допработа отклонена заказчиком') +
          ' · +' +
          money(change.extra.delta) +
          '</p>'
        : '') +
      (done?.state === 'open' ? '<p class="muted">Работа передана на приёмку — ждём решения заказчика</p>' : '') +
      (done?.state === 'declined' ? '<p><b>Заказчик вернул работу — нужны исправления</b></p>' : '') +
      (unanswered ? '<p><b>Замечаний на плане ждут ответа: ' + unanswered + '</b></p>' : '') +
      (review ? '<p>Отзыв заказчика: ' + esc(review.note) + '</p>' : ''),
  }
}
async function loadInbox(quiet = false, behind = false) {
  if (!quiet) content.innerHTML = title('Требует ответа') + '<section class="stack" id="inbox">Загрузка…</section>'
  const box = content.querySelector('#inbox')
  try {
    await refreshMarket()
    if (!box.isConnected || (quiet && !behind && !canRefreshBoard(box))) return
    const list = []
    const records = isCustomer()
      ? market.mine
      : [...new Map([...(market.discussed || []), ...market.available, ...market.sent].map((r) => [r.id, r])).values()]
    for (const r of records) {
      const own = requestOwner(r),
        notes = eventsFor(r.id).filter((e) => !e.seen && Boolean(e.from_owner) !== own),
        // Всё, что ждёт решения заказчика: даты замеров, допработы, приёмка, проверка исправлений.
        pending = eventsFor(r.id).filter(
          (e) => own && ['visit', 'change', 'done', 'pin'].includes(e.kind) && e.state === 'open',
        ),
        changes = pending.filter((e) => e.kind === 'change'),
        acceptances = pending.filter((e) => e.kind === 'done'),
        done = eventsFor(r.id).filter((e) => e.kind === 'done').at(-1)
      const outcomes = proposalOutcomes(r)
      if (
        !own &&
        r.status === 'open' &&
        (market.invitations || []).some((i) => i.request_id === r.id && !i.outgoing) &&
        !market.sent.some((s) => s.id === r.id)
      ) {
        list.push(
          '<article class="card"><h3>' +
            esc(r.title) +
            '</h3><p>Заказчик пригласил вас направить КП.</p>' +
            btn('Ответить на прямой запрос', 'data-bid="' + r.id + '"', 'primary') +
            '</article>',
        )
      }
      // КП по открытой заявке — тоже ждущее решение, и после просмотра: выбрать исполнителя можно прямо в сравнении.
      const bids = own && r.status === 'open' && r.offers.length,
        fresh = bids && r.offers.some((b) => !b.viewed)
      // Ждущие решения заказчика считаются и после того, как обсуждение открыли.
      // Мастеру без отклика по заявке показываем итоги его предложений здесь.
      if ((notes.length || pending.length || bids) && !r.offer_id) {
        const visits = pending.filter((e) => e.kind === 'visit').length
        const checks = pending.filter((e) => e.kind === 'pin' && answered(e)).length
        const parts = [
          notes.length ? 'Новых сообщений: ' + notes.length : '',
          visits ? 'дат замера на подтверждении: ' + visits : '',
          changes.length ? 'допработ на согласовании: ' + changes.length : '',
          acceptances.length ? 'работ на приёмке: ' + acceptances.length : '',
          checks ? 'исправлений на проверке: ' + checks : '',
        ].filter(Boolean)
        if (bids) {
          const note = fresh ? 'есть новое КП' : 'КП ждёт вашего решения'
          parts.push(parts.length ? note : note[0].toUpperCase() + note.slice(1))
        }
        const urgent = pending.length || outcomes.unanswered
        list.push(
          '<article class="card"><h3>' +
            esc(r.title) +
            '</h3><p>' +
            parts.join(' · ') +
            '</p>' +
            (own ? '' : outcomes.html) +
            (bids
              ? btn(fresh ? 'Посмотреть предложения' : 'Сравнить предложения', 'data-compare="' + r.id + '"', urgent ? '' : 'primary')
              : '') +
            btn(
              acceptances.length ? 'Принять работу' : 'Открыть обсуждение',
              'data-thread="' + r.id + '"',
              urgent ? 'primary' : '',
            ) +
            '</article>',
        )
      }
      // Принятая работа без отзыва: напоминание держим месяц, чтобы список не стал вечным «должен».
      if (own && r.status === 'done' && !r.review && done?.state === 'approved' && daysSince(done.created) < 30)
        list.push(
          '<article class="card"><h3>' +
            esc(r.title) +
            '</h3><p>Работа принята. Оставьте отзыв мастеру — он попадёт в карточку исполнителя в каталоге.</p>' +
            btn('Оставить отзыв', 'data-review="' + r.id + '"', 'primary') +
            '</article>',
        )
      if (!own && r.offer_id) {
        r.staleDays = staleDays(r)
        const needsAnswer = outcomes.returned || outcomes.unanswered > 0
        list.push(
          '<article class="card"><h3>' +
            esc(r.title) +
            '</h3><p>' +
            esc(offerStateText(r)) +
            '</p>' +
            outcomes.html +
            (notes.length ? '<p>Новых сообщений: ' + notes.length + '</p>' : '') +
            (r.staleDays
              ? '<p class="muted">Заказчик не отвечает ' + r.staleDays + ' ' + pluralDays(r.staleDays) + '.</p>'
              : '') +
            (needsAnswer || notes.length
              ? btn('Открыть обсуждение', 'data-thread="' + r.id + '"', needsAnswer ? 'primary' : '')
              : '') +
            '</article>',
        )
      }
    }
    const html = list.join('') || '<p class="empty">Сейчас нет новых сообщений и предложений.</p>'
    if (!quiet || box.dataset.lastHtml !== html) {
      box.innerHTML = html
      box.dataset.lastHtml = html
    }
  } catch (e) {
    if (box.isConnected && !quiet) box.innerHTML = boardError(e)
  }
}
// Статус отклика для мастера: итоговое событие переписки и срок тишины заказчика.
function offerStateText(r) {
  if (r.selected) return r.status === 'done' ? 'Работа завершена' : 'Вы выбраны'
  if (r.status === 'accepted' || r.status === 'done') return 'Выбран другой исполнитель'
  if (r.status === 'closed') return 'Поиск закрыт'
  const evs = eventsFor(r.id)
  const end = evs.at(-1)
  if (end && end.from_owner && end.created >= r.offer_updated && ['question', 'reply'].includes(end.kind))
    return 'Нужно уточнение: вопрос заказчика ждёт ответа'
  return r.viewed ? 'КП просмотрено заказчиком' : 'КП отправлено, заказчик ещё не смотрел'
}
const daysSince = (created) => (Date.now() - Date.parse(created.replace(' ', 'T') + 'Z')) / 86400000
function staleDays(r) {
  if (r.selected || r.status !== 'open') return 0
  const latest = eventsFor(r.id).at(-1)
  if (latest?.from_owner && latest.created >= r.offer_updated) return 0
  const base = [r.seen_at, r.offer_updated, r.created, latest?.created].filter(Boolean).sort().at(-1)
  if (!base) return 0
  const days = Math.floor((Date.now() - Date.parse(base.replace(' ', 'T') + 'Z')) / 86400000)
  return days >= 14 ? days : 0
}
const pluralDays = (n) =>
  n % 10 === 1 && n % 100 !== 11
    ? 'день'
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
      ? 'дня'
      : 'дней'
// Отзыв заказчика: оценка и текст — после приёмки завершённой работы.
function reviewForm(requestId) {
  const r = requestRecord(requestId)
  if (!r) return toast('Заявка не найдена. Обновите страницу.')
  show(
    'Отзыв о работе · ' + esc(r.title),
    field(
      'Оценка',
      '<select name="rating">' +
        [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => '<option value="' + n + '">' + n + ' / 10</option>').join('') +
        '</select>',
    ) + field('Отзыв', '<textarea name="text" maxlength="2000" rows="4" placeholder="Как прошла работа?"></textarea>'),
    async (f) => {
      await boardApi('/review', { request: r.id, rating: Number(f.get('rating')), text: f.get('text') || '' })
      dialog.close()
      render()
      toast('Спасибо! Отзыв опубликован в карточке мастера')
    },
    'Опубликовать отзыв',
  )
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest(
    '[data-thread],[data-map],[data-event],[data-resolve],[data-clarify],[data-compare],[data-window-start],[data-reset-window],[data-review]',
  )
  if (!el) return
  const d = el.dataset,
    r = requestRecord(d.r || d.thread || d.map || d.compare || d.review)
  try {
    if (d.review) return reviewForm(d.review)
    if (d.windowStart || el.hasAttribute('data-reset-window')) {
      searchWindow = d.windowStart ? { start: d.windowStart, end: d.windowEnd } : null
      page = 'board'
      return render()
    }
    if (d.compare) return compareBids(r)
    if (d.thread) return thread(r)
    if (d.map) return await pinMap(r, false, d.mapVersion, d.mapPin)
    if (d.event) return eventForm(d.event, r, d.peer, d.pin)
    el.disabled = true
    let declined = null
    if (d.resolve) {
      await boardApi('/resolve', { request: r.id, event: d.resolve, approve: d.choice === 'yes' })
      // Отказ по дате, допработе или завершённой работе: сразу предлагаем пояснить, чем не подошло.
      if (d.choice !== 'yes') declined = eventsFor(r.id).find((e) => e.id === d.resolve)
    }
    if (d.clarify) await boardApi('/clarify', { request: r.id, event: d.clarify })
    await refreshMarket()
    await refreshBehind()
    if (declined && declinePrompts[declined.kind])
      return eventForm('reply', requestRecord(r.id), declined.public_id, null, null, declinePrompts[declined.kind])
    if (dialog.open) thread(requestRecord(r.id))
    toast('Сохранено')
  } catch (err) {
    toast(err.message)
  } finally {
    el.disabled = false
  }
})
