const passportLabels = {
  fullName: 'ФИО полностью',
  series: 'Серия паспорта',
  number: 'Номер паспорта',
  issuedBy: 'Кем выдан',
  issueDate: 'Дата выдачи',
  unit: 'Код подразделения',
  residence: 'Адрес регистрации',
  phone: 'Телефон',
  email: 'Электронная почта',
  inn: 'ИНН',
}
const passportKey = (role, id) => 'remont-passport:' + (role === 'Заказчик' ? 'customer' : 'provider') + ':' + id
function readPassport(role, id) {
  try {
    return JSON.parse(sessionStorage.getItem(passportKey(role, id))) || {}
  } catch {
    return {}
  }
}
function passportForm() {
  const fields = Object.entries(passportLabels)
    .map(([key, title]) =>
      field(title, input('pp_' + key, key === 'issueDate' ? 'type="date"' : 'maxlength="220" autocomplete="off"')),
    )
    .join('')
  return (
    '<details class="passport"><summary>Реквизиты для договора · по желанию</summary><p class="muted">Сведения используются в документах и хранятся в этой вкладке до её закрытия. Другие посетители их не видят.</p><div class="stack">' +
    fields +
    '</div></details>'
  )
}
function fillPassport(role, id) {
  const data = readPassport(role, id)
  for (const key of Object.keys(passportLabels)) dialog.querySelector('[name=pp_' + key + ']').value = data[key] || ''
}
function writePassport(role, id, form) {
  const data = Object.fromEntries(
    Object.keys(passportLabels)
      .map((key) => [key, String(form.get('pp_' + key) || '').trim()])
      .filter((entry) => entry[1]),
  )
  if (Object.keys(data).length) sessionStorage.setItem(passportKey(role, id), JSON.stringify(data))
  else sessionStorage.removeItem(passportKey(role, id))
}
const money = (cents) =>
  (cents / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽'
const jobLabel = (j) => trades[j.trade][1] + (j.rooms.length ? ' (' + j.rooms.join(', ') + ')' : '')
function projectParties(p) {
  const ids = new Set(p.jobs.flatMap((j) => [j.provider, ...(j.req || [])].filter(Boolean)))
  return all().filter((m) => ids.has(m.id))
}
function offeredJobs(p, id) {
  return p.jobs.filter((j) => j.provider === id || j.req?.includes(id))
}
function quotePanel(p) {
  const quotes = p.quotes || []
  return (
    '<section class="quote-panel"><h2>Коммерческие предложения</h2><p class="muted">Запишите полученное КП или укажите свою цену в роли исполнителя. Сумма переносится в договор по выбранным работам.</p>' +
    quotes
      .map(
        (q) =>
          '<p><strong>' +
          esc(who(q.provider)?.name || 'Исполнитель') +
          '</strong> · ' +
          money(q.cents) +
          '<br><small>' +
          esc(q.scope === 'all' ? 'Все работы на дату КП' : q.title) +
          '</small></p>',
      )
      .join('') +
    btn(state.user.role === 'Заказчик' ? 'Внести полученное КП' : 'Оформить КП', 'data-modal="quote"') +
    '</section>'
  )
}
async function quoteForm(p) {
  if (cloud.owner && !isCustomer()) {
    try {
      const data = await boardApi()
      market.rates = data.rates || {}
      market.rateVersion = data.rateVersion
    } catch {}
  }
  const parties = projectParties(p).filter((m) => state.user.role === 'Заказчик' || m.id === state.user.id)
  if (!parties.length)
    return show(
      'Коммерческое предложение',
      '<p>Для оформления КП сначала запросите предложение у специалиста или назначьте его на работу.</p>',
    )
  let directRows = []
  show(
    'Коммерческое предложение',
    field(
      'Исполнитель',
      '<select name="maker">' +
        parties.map((m) => '<option value="' + m.id + '">' + esc(m.name) + '</option>').join('') +
        '</select>',
    ) +
      field('Объём работ', '<select name="scope"></select>') +
      '<label class="check"><input type="checkbox" id="by-rows" ' +
      (!isCustomer() ? 'checked' : '') +
      '>Рассчитать по операциям</label><div id="direct-estimate"></div>' +
      field(
        'Сумма предложения, ₽',
        input('amount', 'type="number" step="0.01" min="0.01" max="99999999999" required'),
      ) +
      field('Номер или обозначение КП (по желанию)', input('ref', 'maxlength="90"')) +
      field('Дата КП', input('quoteDate', 'type="date" required value="' + day() + '"')) +
      '<details><summary>Сроки, оплата и материалы по КП</summary><div class="stack">' +
      field('Начало работ', input('qStart', 'type="date"')) +
      field('Окончание работ', input('qEnd', 'type="date"')) +
      field('Порядок оплаты', input('payment', 'maxlength="500"')) +
      field('Кто закупает материалы и что включено', input('materials', 'maxlength="500"')) +
      '</div></details>',
    (f) => {
      const id = f.get('maker'),
        scope = f.get('scope'),
        eligible = offeredJobs(p, id)
      const jobs = scope === 'all' ? eligible : eligible.filter((j) => j.id === scope)
      if (!jobs.length || (scope === 'all' && jobs.length !== p.jobs.length))
        throw Error('Выберите работы этого исполнителя.')
      const estimate = dialog.querySelector('#by-rows').checked ? readEstimate(directRows, f) : []
      const cents = estimate.length
        ? estimate.reduce((a, x) => a + x.sum, 0)
        : Math.round(Number(f.get('amount')) * 100)
      if (!Number.isSafeInteger(cents) || cents <= 0) throw Error('Укажите положительную сумму.')
      const start = f.get('qStart') || '',
        end = f.get('qEnd') || ''
      if (start && end && end < start) throw Error('Проверьте сроки в КП.')
      const quote = {
        estimate,
        start,
        end,
        payment: f.get('payment')?.trim(),
        materials: f.get('materials')?.trim(),
        provider: id,
        scope,
        jobs: jobs.map((j) => j.id),
        cents,
        ref: f.get('ref').trim(),
        date: f.get('quoteDate') || day(),
        title: scope === 'all' ? 'Все работы' : jobLabel(jobs[0]),
      }
      p.quotes = [...(p.quotes || []).filter((q) => !(q.provider === id && q.scope === scope)), quote]
      finish('КП сохранено')
    },
    'Сохранить КП',
  )
  const maker = dialog.querySelector('[name=maker]'),
    scope = dialog.querySelector('[name=scope]')
  const byRows = dialog.querySelector('#by-rows'),
    panel = dialog.querySelector('#direct-estimate'),
    form = dialog.querySelector('form')
  function updateSum() {
    if (!byRows.checked) return
    try {
      const sum = readEstimate(directRows, new FormData(form)).reduce((a, x) => a + x.sum, 0)
      form.elements.amount.value = (sum / 100).toFixed(2)
      panel.querySelector('output').textContent = 'Итого: ' + money(sum)
    } catch {
      form.elements.amount.value = ''
    }
  }
  function compose() {
    panel.innerHTML = ''
    form.elements.amount.readOnly = byRows.checked
    if (!byRows.checked) return
    const jobs = offeredJobs(p, maker.value).filter((j) => scope.value === 'all' || j.id === scope.value)
    directRows = jobs.flatMap((j) =>
      jobQuantities(p, j).map((op, i) => ({
        ...op,
        label: jobs.length > 1 ? jobLabel(j) + ' · ' + op.label : op.label,
        rateKey: j.trade + ':' + i,
      })),
    )
    panel.innerHTML = estimateFields(directRows, null, [], maker.value)
    updateSum()
  }
  byRows.onchange = compose
  scope.onchange = compose
  panel.oninput = updateSum
  maker.onchange = () => {
    const jobs = offeredJobs(p, maker.value)
    scope.innerHTML =
      (jobs.length === p.jobs.length ? '<option value="all">Все работы объекта</option>' : '') +
      jobs.map((j) => '<option value="' + esc(j.id) + '">' + esc(jobLabel(j)) + '</option>').join('')
    compose()
  }
  maker.onchange()
}
function contractJobs(p, id) {
  if (!id) return p.jobs
  return p.jobs.filter((j) => j.provider === id || (!j.provider && j.req?.includes(id)))
}
function priceFromOffers(p, id, jobs) {
  if (!id || !jobs.length) return null
  const quotes = (p.quotes || []).filter((q) => q.provider === id)
  const whole = quotes.find(
    (q) => q.scope === 'all' && q.jobs.length === jobs.length && jobs.every((j) => q.jobs.includes(j.id)),
  )
  if (whole) return { cents: whole.cents, refs: [quoteReference(whole)], offers: [whole] }
  const parts = jobs.map((j) => quotes.find((q) => q.scope === j.id))
  if (parts.some((q) => !q)) return null
  return {
    cents: parts.reduce((sum, q) => sum + q.cents, 0),
    refs: [...new Set(parts.map(quoteReference))],
    offers: parts,
  }
}
function ruDate(iso) {
  return iso ? iso.split('-').reverse().join('.') : ''
}
function quoteReference(quote) {
  return [quote.ref, quote.date ? 'от ' + ruDate(quote.date) : ''].filter(Boolean).join(' ')
}
const docTitles = ['Договор подряда', 'Акт приёмки', 'Задание на ремонт']
function documentForm(index) {
  const p = project(),
    parties = projectParties(p).filter((m) => contractJobs(p, m.id).length)
  const assigned = [...new Set(p.jobs.map((j) => j.provider).filter(Boolean))]
  const priced = parties.filter((m) => priceFromOffers(p, m.id, contractJobs(p, m.id)))
  const defaultId =
    assigned.length === 1
      ? assigned[0]
      : parties.length === 1
        ? parties[0].id
        : !assigned.length && priced.length === 1
          ? priced[0].id
          : ''
  const picker =
    '<select name="contractor" ' +
    (parties.length ? 'required' : '') +
    '><option value="">' +
    (parties.length ? 'Выберите исполнителя' : 'Заполнить при подписании') +
    '</option>' +
    parties
      .map(
        (m) =>
          '<option value="' + m.id + '" ' + (m.id === defaultId ? 'selected' : '') + '>' + esc(m.name) + '</option>',
      )
      .join('') +
    '</select>'
  show(
    docTitles[index],
    field(
      index === 0 ? 'Дата подписания' : 'Дата документа',
      input('documentDate', 'type="date" required value="' + day() + '"'),
    ) +
      field('Исполнитель', picker) +
      field(
        'Адрес объекта',
        input('address', 'maxlength="220" value="' + esc(p.address || '') + '" placeholder="Улица, дом, квартира"'),
      ) +
      (index === 0
        ? '<div class="checks">' +
          field('Начало работ', input('workStart', 'type="date"')) +
          field('Окончание работ', input('workEnd', 'type="date"')) +
          '</div>'
        : '') +
      '<p class="muted" id="doc-total"></p>' +
      (index === 0
        ? '<details><summary>Образцы, использованные для договора</summary><p><a target="_blank" rel="noopener" href="https://documentspro.ru/blog/dogovor-podryada-na-remont-kvartiry-obrazec">Документы Про · договор с частным мастером</a></p><p><a target="_blank" rel="noopener" href="https://stuff.dogovor.io/templates/ДОГОВОР_ПОДРЯДА_на_ремонт_квартиры_.pdf">Dogovor.io · договор на ремонт квартиры</a></p></details>'
        : ''),
    async (f) => {
      const id = f.get('contractor'),
        jobs = contractJobs(p, id)
      const dates = { document: f.get('documentDate'), start: f.get('workStart'), end: f.get('workEnd') }
      if (dates.start && dates.end && dates.end < dates.start)
        throw Error('Окончание работ должно быть не раньше начала.')
      const blob = await makeWordDocument(index, p, id, jobs, f.get('address').trim(), dates)
      p.address = f.get('address').trim()
      const link = document.createElement('a')
      link.download = docTitles[index] + '.docx'
      link.href = URL.createObjectURL(blob)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
      finish('Документ Word сформирован')
    },
    'Скачать DOCX',
  )
  const pickerEl = dialog.querySelector('[name=contractor]')
  pickerEl.onchange = () => {
    const jobs = contractJobs(p, pickerEl.value),
      total = priceFromOffers(p, pickerEl.value, jobs)
    if (index === 0) {
      const planned = jobs
        .map((j) => j.date)
        .filter(Boolean)
        .sort()
      const offers = total?.offers || []
      const starts = offers
        .map((q) => q.start)
        .filter(Boolean)
        .sort()
      dialog.querySelector('[name=workStart]').value =
        starts.length === offers.length && starts.length ? starts[0] : planned[0] || ''
      // An assigned day establishes a start. Only an explicit completion date establishes an end.
      dialog.querySelector('[name=workEnd]').value =
        offers.length && offers.every((q) => q.end)
          ? offers
              .map((q) => q.end)
              .sort()
              .pop()
          : jobs.length && jobs.every((j) => j.endDate)
            ? jobs
                .map((j) => j.endDate)
                .sort()
                .pop()
            : ''
    }
    dialog.querySelector('#doc-total').textContent = total
      ? 'По КП: ' + money(total.cents) + ' · работ: ' + jobs.length
      : 'При отсутствии КП на весь выбранный объём сумму можно заполнить в Word.'
  }
  pickerEl.onchange()
}
async function makeWordDocument(index, p, id, jobs, address, dates = { document: day() }) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('./vendor/word.js')
  const blank = '________________________',
    maker = id ? who(id) : null
  const client = p.customer || state.customer || (state.user.role === 'Заказчик' ? state.user : null)
  const cl = client ? readPassport('Заказчик', client.id) : {},
    sp = maker ? readPassport('Мастер', maker.id) : {}
  const cname = cl.fullName || (client?.name === 'Демо-профиль' ? '' : client?.name) || blank,
    sname = sp.fullName || maker?.name || blank
  const head = (text) =>
    new Paragraph({ text, heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 150, after: 55 } })
  const para = (text) => new Paragraph({ children: [new TextRun(text)], spacing: { after: 65 } })
  const total = priceFromOffers(p, id, jobs)
  const fields = [
    new Paragraph({
      text: index === 0 ? 'Договор подряда на выполнение работ' : docTitles[index],
      heading: HeadingLevel.TITLE,
    }),
    para('г. ' + p.city + '     ' + ruDate(dates.document)),
    para('Заказчик — ' + cname + '. Исполнитель — ' + sname + '.'),
  ]
  if (index === 0)
    fields.push(
      para(
        'Исполнитель обязуется выполнить перечисленные ниже работы на объекте, а заказчик — принять результат и оплатить работы на согласованных условиях.',
      ),
    )
  fields.push(
    head('Объект и состав работ'),
    para(p.name + '. ' + p.type + ', ' + p.area + ' м². Адрес: ' + p.city + ', ' + (address || blank) + '.'),
  )
  for (const j of jobs) {
    const stage = (total?.offers || []).find((q) => q.scope === j.id)
    const scheduled = stage?.start || j.date
    const withinTerm = scheduled && (!dates.start || scheduled >= dates.start) && (!dates.end || scheduled <= dates.end)
    fields.push(para('• ' + jobLabel(j) + (withinTerm ? ' — ' + ruDate(scheduled) : '') + '.'))
  }
  for (const offer of total?.offers || []) {
    if (offer.estimate?.length) {
      fields.push(head('Смета · ' + offer.title))
      for (const item of offer.estimate)
        fields.push(
          para(
            item.label +
              ' — ' +
              (item.status === 'excluded'
                ? 'не включено'
                : item.qty + ' ' + item.unit + ' × ' + money(item.rate) + ' = ' + money(item.sum)) +
              '.',
          ),
        )
    }
    for (const addition of offer.additions || [])
      fields.push(para('Согласовано дополнительно: ' + addition.note + ' — ' + money(addition.extra.delta) + '.'))
  }
  if (p.notes) fields.push(para('Сведения об объекте: ' + p.notes))
  if (index === 0) {
    const conditions = (key) =>
      (total?.offers || [])
        .filter((q) => q[key])
        .map((q) => (total.offers.length > 1 ? q.title + ' — ' : '') + q[key])
        .join('; ')
    const payment = conditions('payment'),
      materials = conditions('materials')
    fields.push(
      head('Цена и расчёты'),
      para(
        'Цена договора: ' +
          (total ? money(total.cents) : blank + ' руб.') +
          '.' +
          (total ? ' Основание: КП ' + total.refs.join(', ') + '.' : ''),
      ),
      para(
        payment
          ? 'Порядок оплаты по КП: ' + payment
          : 'Заказчик оплачивает результат после сдачи работ, если стороны письменно не согласовали аванс или оплату отдельных этапов. Стороны указывают назначение платежа при каждом расчёте.',
      ),
      head('Сроки и организация работ'),
      para('Начало работ: ' + (ruDate(dates.start) || blank) + '. Окончание: ' + (ruDate(dates.end) || blank) + '.'),
      para(
        'Заказчик предоставляет доступ к объекту в согласованные дни. Подрядчик выполняет работы по заданию и соблюдает согласованную последовательность этапов.',
      ),
      para(
        materials
          ? 'Условия предоставления материалов по КП: ' + materials
          : 'До закупки стороны определяют перечень, количество, стоимость и поставщика материалов. Передачу материалов заказчика фиксируют с указанием количества и состояния.',
      ),
      para(
        'Если состояние объекта или материалов препятствует выполнению задания, подрядчик сообщает об этом заказчику. Дополнительные работы, их стоимость и изменение сроков стороны согласуют письменно.',
      ),
      head('Сдача и приёмка'),
      para(
        'Подрядчик уведомляет заказчика о готовности результата. Стороны осматривают выполненные работы, сверяют их с заданием и оформляют акт. Замечания и согласованный срок устранения записывают в акт.',
      ),
      para(
        'Скрытые работы стороны осматривают до их закрытия и фиксируют результат актом или фотографиями. Заказчик сообщает подрядчику о выявленных впоследствии недостатках.',
      ),
      head('Заключительные условия'),
      para(
        'Согласованные сторонами задание, смета и изменения к ним входят в состав договора. Ответственность сторон и порядок разрешения споров определяются законодательством Российской Федерации. Каждая сторона получает подписанный экземпляр договора.',
      ),
    )
  }
  if (index === 1)
    fields.push(
      para('Стоимость предъявленных к приёмке работ: ' + (total ? money(total.cents) : blank + ' руб.') + '.'),
      para('Замечания заказчика и сроки их устранения: ' + blank + '.'),
    )
  if (index === 2) fields.push(para('Требования к материалам и результату работ: ' + blank + '.'))
  fields.push(head('Реквизиты и подписи сторон'))
  for (const [role, name, details] of [
    ['Заказчик', cname, cl],
    ['Исполнитель', sname, sp],
  ]) {
    const issued = details.issueDate?.split('-').reverse().join('.')
    fields.push(
      new Paragraph({
        keepLines: true,
        children: [
          new TextRun({ text: role + ' — ' + name, bold: true }),
          new TextRun({
            break: 1,
            text:
              'Паспорт: ' +
              (details.series || '____') +
              ' ' +
              (details.number || '______') +
              ', выдан ' +
              (details.issuedBy || blank) +
              ', ' +
              (issued || '__.__.____') +
              ', код ' +
              (details.unit || '___-___') +
              '.',
          }),
          new TextRun({ break: 1, text: 'Адрес регистрации: ' + (details.residence || blank) + '.' }),
          ...[
            details.phone ? 'Телефон: ' + details.phone : '',
            details.email ? 'Электронная почта: ' + details.email : '',
            details.inn ? 'ИНН: ' + details.inn : '',
          ]
            .filter(Boolean)
            .map((text) => new TextRun({ break: 1, text })),
          new TextRun({ break: 1, text: 'Подпись ____________________  / ' + name + ' /' }),
        ],
        spacing: { after: 120 },
      }),
    )
  }
  const doc = new Document({
    creator: 'План ремонта',
    title: docTitles[index],
    styles: {
      default: {
        document: { run: { font: 'Times New Roman', size: 24 }, paragraph: { spacing: { line: 260 } } },
        title: { run: { font: 'Times New Roman', size: 36, bold: true, color: '202020' } },
        heading2: { run: { font: 'Times New Roman', size: 28, bold: true, color: '202020' } },
      },
    },
    sections: [
      {
        properties: {
          page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1180, right: 1000 } },
        },
        children: fields,
      },
    ],
  })
  return Packer.toBlob(doc)
}
