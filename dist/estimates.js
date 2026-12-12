function projectMeasurements(p) {
  const manual = p.measures || []
  if (!p.apartmentPlan) return manual
  const plan = plannerDocument(p.apartmentPlan)
  const names = new Set(manual.map((room) => room.name.trim().toLowerCase()))
  const result = [...manual]
  for (const room of plan.rooms) {
    if (!room.closed || names.has(room.name.trim().toLowerCase())) continue
    const openings = plan.openings.filter((item) => plannerSharesWall(room, { node: item.from }, { node: item.to }))
      .map(({ kind, w, h }) => ({ kind, w, h, count: 1 }))
    const measured = repairGeometry.measuredRoom({ ...room, points: plannerInsidePoints(room, plan.wallWidths, plan.wallSides), mode: 'polygon', openings })
    result.push({ ...measured, source: 'apartment-plan' })
  }
  return result
}

function jobQuantities(p, j) {
  const rooms = projectMeasurements(p).filter((r) => !j.rooms.length || j.rooms.includes(r.name))
  const complete = rooms.length && (!j.rooms.length || j.rooms.every((name) => rooms.some((r) => r.name === name)))
  return [
    ...operationSets[j.trade],
    { label: 'Материалы по спецификации', unit: 'компл.', basis: null },
    { label: 'Доставка', unit: 'рейс', basis: null },
  ].map((op, i) => ({
    label: op.label,
    unit: op.unit,
    qty:
      j.volumes?.[i] ??
      (complete && op.basis ? rnd(rooms.reduce((sum, r) => sum + r.metrics[op.basis], 0)) || null : null),
  }))
}
function volumesForm(jid) {
  const p = project(),
    j = p.jobs.find((j) => j.id === jid),
    rows = jobQuantities(p, j)
  show(
    'Состав и объёмы · ' + trades[j.trade][1],
    '<p class="muted">Расчёт по обмеренным комнатам: ' +
      esc(
        projectMeasurements(p)
          .filter((r) => !j.rooms.length || j.rooms.includes(r.name))
          .map((r) => r.name + (r.source === 'apartment-plan' ? ' (план)' : ' (ручной обмер)'))
          .join(', ') || 'ещё нет обмеров',
      ) +
      '. Поля без исходных данных заполните после замера. Чтобы вернуть расчёт по плану, очистите ручное значение.</p>' +
      rows
        .map((r, i) =>
          field(
            esc(r.label) + ' · ' + r.unit,
            input(
              'v' + i,
              'type="number" step=".001" min=".001" placeholder="' +
                (r.qty ?? 'После замера') +
                '" value="' +
                (j.volumes?.[i] ?? '') +
                '"',
            ),
          ),
        )
        .join(''),
    (f) => {
      j.volumes = {}
      rows.forEach((r, i) => {
        if (f.get('v' + i) !== '') j.volumes[i] = Number(f.get('v' + i))
      })
      finish('Объёмы сохранены')
    },
  )
}
function ratesFor(makerId) {
  const serverRates = makerId === state.user.id ? market.rates : null
  // The server returns the whole card. A missing rate on it may have been cleared on another device.
  return serverRates ?? state.rateCards?.[makerId] ?? {}
}
async function ratesForm() {
  const id = state.user.id
  state.rateCards ||= {}
  let rates = { ...ratesFor(id) }
  try {
    const data = await boardApi()
    if (data.rates) {
      market.rates = data.rates
      market.rateVersion = data.rateVersion
      rates = { ...data.rates }
    }
  } catch {}
  const provider = state.providers.find((m) => m.id === id),
    skills = provider?.skills || []
  if (!skills.length)
    return show(
      'Мои расценки',
      '<p>Сначала укажите специализации в профиле мастера.</p>' + btn('Профиль', 'data-modal="profile"'),
    )
  show(
    'Мои расценки',
    '<p class="muted">Цена за единицу, ₽. Эти ставки подставляются в новые предложения.</p>' +
      skills
        .map(
          (t) =>
            '<details class="rate-group"><summary>' +
            esc(trades[t][1]) +
            '</summary>' +
            operationSets[t]
              .map((op, i) =>
                field(
                  esc(op.label) + ' · ₽/' + op.unit,
                  numberField('rate:' + t + ':' + i, rates[t + ':' + i] != null ? rates[t + ':' + i] / 100 : '', '0'),
                ),
              )
              .join('') +
            '</details>',
        )
        .join(''),
    async (f) => {
      for (const [key, value] of f.entries()) {
        if (!key.startsWith('rate:')) continue
        const k = key.slice(5)
        if (value === '') delete rates[k]
        else rates[k] = Math.round(Number(value) * 100)
      }
      let version
      try {
        version = (await boardApi('/rates', { rates })).rateVersion
      } catch (e) {
        if (e.status !== 401) throw e
      }
      market.rates = { ...rates }
      market.rateVersion = version
      state.rateCards[id] = rates
      finish('Расценки сохранены')
    },
  )
}
function estimateFields(rows, trade, old = [], makerId = state.user.id) {
  const rates = ratesFor(makerId)
  return (
    '<div class="estimate"><h3>Смета по операциям</h3>' +
    rows
      .map((r, i) => {
        const prior = old[i] || {},
          rate = prior.rate ?? rates[r.rateKey || trade + ':' + i]
        const optional = ['Материалы по спецификации', 'Доставка'].some((label) => r.label.endsWith(label))
        return (
          '<fieldset class="estimate-row"><legend>' +
          esc(r.label) +
          '</legend><label class="check">' +
          input(
            'use' + i,
            'type="checkbox" ' + (prior.status === 'excluded' || (!prior.status && optional) ? '' : 'checked'),
          ) +
          'Включено</label><label class="check">' +
          input('measure' + i, 'type="checkbox" ' + (prior.status === 'measure' ? 'checked' : '')) +
          'Цена после замера</label>' +
          field(
            'Объём, ' + esc(r.unit),
            input(
              'qty' + i,
              'type="number" step=".001" min=".001" ' +
                (r.qty != null ? 'readonly ' : '') +
                'value="' +
                (r.qty ?? prior.qty ?? '') +
                '"',
            ),
          ) +
          field('Ставка, ₽', numberField('rate' + i, rate != null ? rate / 100 : '', '0')) +
          '</fieldset>'
        )
      })
      .join('') +
    '<output class="estimate-total"></output></div>'
  )
}
function readEstimate(rows, form) {
  return rows.map((r, i) => {
    if (form.has('measure' + i)) return { ...r, rate: 0, sum: 0, status: 'measure' }
    if (!form.has('use' + i)) return { ...r, rate: 0, sum: 0, status: 'excluded' }
    const qty = Number(form.get('qty' + i)),
      rate = Math.round(Number(form.get('rate' + i)) * 100)
    if (!qty || form.get('rate' + i) === '' || !Number.isSafeInteger(rate) || rate < 0)
      throw Error('Для включённых операций укажите объём и ставку. Если нужен замер, предложите его отдельно.')
    return { ...r, qty, rate, sum: Math.round(qty * rate), status: 'included' }
  })
}
function bindEstimate(rows, priceName) {
  const form = dialog.querySelector('form'),
    price = form.elements[priceName]
  if (!rows.length) return
  price.readOnly = true
  function update() {
    try {
      const lines = readEstimate(rows, new FormData(form)),
        sum = lines.reduce((n, x) => n + x.sum, 0)
      price.value = (sum / 100).toFixed(2)
      form.querySelector('.estimate-total').textContent =
        (lines.some((x) => x.status === 'measure') ? 'Известная часть: ' : 'Итого: ') + money(sum)
    } catch {
      price.value = ''
      form.querySelector('.estimate-total').textContent = 'Заполните объёмы и ставки включённых операций.'
    }
  }
  form.addEventListener('change', (e) => {
    const m = /^(measure|use)(\d+)$/.exec(e.target.name)
    if (m && e.target.checked && m[1] === 'use') form.elements['measure' + m[2]].checked = false
    update()
  })
  form.addEventListener('input', update)
  update()
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-volumes],[data-rates]')
  if (!el) return
  if (el.hasAttribute('data-rates')) ratesForm()
  else volumesForm(el.dataset.volumes)
})
