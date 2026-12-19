const roomMeasureKey = name => name.trim().replace(/\s+/g, ' ').toLowerCase()

function projectMeasurements(p) {
  const manual = p.measures || []
  if (!p.apartmentPlan) return manual
  const plan = plannerDocument(p.apartmentPlan)
  const names = new Set(manual.map((room) => roomMeasureKey(room.name)))
  const result = [...manual]
  for (const room of plan.rooms) {
    if (!room.closed || names.has(roomMeasureKey(room.name))) continue
    const openings = plan.openings.filter((item) => plannerSharesWall(room, { node: item.from }, { node: item.to }))
      .map(({ kind, w, h }) => ({ kind, w, h, count: 1 }))
    const measured = repairGeometry.measuredRoom({ ...room, points: plannerInsidePoints(room, plan.wallWidths, plan.wallSides), mode: 'polygon', openings })
    result.push({ ...measured, source: 'apartment-plan' })
  }
  return result
}

function matchMeasuredRooms(available, names = []) {
  if (!names.length) return { rooms: available, missing: [] }
  const selected = new Set(), missing = []
  for (const name of names) {
    const exact = available.filter(room => room.name === name)
    if (exact.length) {
      for (const room of exact) selected.add(room)
      continue
    }
    const key = roomMeasureKey(name)
    const matches = available.filter(room => roomMeasureKey(room.name) === key)
    if (matches.length === 1) selected.add(matches[0])
    else missing.push(name)
  }
  return { rooms: available.filter(room => selected.has(room)), missing }
}

function jobQuantities(p, j) {
  const { rooms, missing } = matchMeasuredRooms(projectMeasurements(p), j.rooms)
  const complete = rooms.length && !missing.length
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
    rows = jobQuantities(p, { ...j, volumes: {} })
  show(
    'Состав и объёмы · ' + trades[j.trade][1],
    '<p class="muted">Расчёт по обмеренным комнатам: ' +
      esc(
        matchMeasuredRooms(projectMeasurements(p), j.rooms).rooms
          .map((r) => r.name + (r.source === 'apartment-plan' ? ' (план)' : ' (ручной обмер)'))
          .join(', ') || 'ещё нет обмеров',
      ) +
      '. Поля без исходных данных заполните после замера. Чтобы вернуть расчёт по плану, очистите ручное значение.</p>' +
      rows
        .map((r, i) =>
          '<div>' + field(
            esc(r.label) + ' · ' + r.unit,
            input(
              'v' + i,
              'type="number" step=".001" min=".001" placeholder="' +
                (r.qty ?? 'После замера') +
                '" aria-describedby="volume-source-' + i + '" value="' +
                (j.volumes?.[i] ?? '') +
                '"',
            ),
          ) + '<small class="muted" id="volume-source-' + i + '" hidden></small></div>',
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
  const form = dialog.querySelector('form')
  for (const [i, row] of rows.entries()) {
    const volume = form.elements.namedItem('v' + i)
    const source = form.querySelector('#volume-source-' + i)
    function updateSource() {
      const automatic = row.qty == null ? '' : 'По обмерам'
      source.textContent = volume.value === '' ? automatic : 'Введено вручную' +
        (automatic ? ' · ' + automatic + ' ' + row.qty.toLocaleString('ru-RU') + ' ' + row.unit : '')
      source.hidden = !source.textContent
    }
    volume.addEventListener('input', updateSource)
    updateSource()
  }
}
function ratesFor(makerId) {
  const serverRates = makerId === state.user.id ? market.rates : null
  // The server returns the whole card. A missing rate on it may have been cleared on another device.
  return serverRates ?? state.rateCards?.[makerId] ?? {}
}
async function ratesForm() {
  const id = state.user.id
  state.rateCards ||= {}
  let baseRates = { ...ratesFor(id) }, baseVersion = market.rateVersion ?? null, needsReview = false
  const cents = value => value === '' ? undefined : Math.round(Number(value) * 100)
  try {
    const data = await boardApi()
    if (data.rates) {
      market.rates = data.rates
      market.rateVersion = data.rateVersion
      baseRates = { ...data.rates }
      baseVersion = data.rateVersion ?? null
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
                  numberField('rate:' + t + ':' + i, baseRates[t + ':' + i] != null ? baseRates[t + ':' + i] / 100 : '', '0'),
                ),
              )
              .join('') +
            '</details>',
        )
        .join('') +
      '<div data-rate-review hidden><p role="status" data-rate-message></p><ul data-rate-differences hidden></ul>' +
      '<div data-rate-refresh><button type="button" class="button">Сверить с текущим прайсом</button></div></div>',
    async (f) => {
      if (needsReview) return
      const rates = { ...baseRates }
      for (const [key, value] of f.entries()) {
        if (!key.startsWith('rate:')) continue
        const k = key.slice(5)
        if (value === '') delete rates[k]
        else rates[k] = cents(value)
      }
      let version
      try {
        version = (await boardApi('/rates', { rates, expectedVersion: baseVersion })).rateVersion
      } catch (e) {
        if (e.code === 'rate_version_conflict' && form.isConnected) {
          needsReview = true
          review.hidden = false
          refresh.hidden = false
          details.hidden = true
          message.textContent = e.message
          submit.style.display = 'none'
          reviewButton.focus()
          return
        }
        if (e.status !== 401) throw e
      }
      market.rates = { ...rates }
      market.rateVersion = version
      state.rateCards[id] = rates
      finish('Расценки сохранены')
    },
  )
  const form = dialog.querySelector('form'), review = form.querySelector('[data-rate-review]')
  const message = review.querySelector('[data-rate-message]'), details = review.querySelector('[data-rate-differences]')
  const refresh = review.querySelector('[data-rate-refresh]'), reviewButton = refresh.querySelector('button')
  const submit = form.querySelector('button.primary')
  reviewButton.onclick = async () => {
    reviewButton.disabled = true
    try {
      const { rates, rateVersion } = await boardApi()
      if (!form.isConnected || !dialog.open) return
      details.replaceChildren()
      for (const input of form.querySelectorAll('input[name^="rate:"]')) {
        const key = input.name.slice(5), before = baseRates[key], latest = rates[key], entered = cents(input.value)
        if (entered === before) input.value = latest == null ? '' : latest / 100
        else if (latest !== before && entered !== latest) {
          const item = document.createElement('li')
          item.textContent = input.closest('label').textContent.trim() + ' · в текущем прайсе ' +
            (latest == null ? 'ставка удалена' : latest / 100 + ' ₽')
          details.append(item)
        }
      }
      baseRates = { ...rates }
      baseVersion = rateVersion
      market.rates = rates
      market.rateVersion = rateVersion
      details.hidden = !details.childElementCount
      message.textContent = details.hidden ? 'Прайс обновлён. Ваши правки сохранены в форме.' :
        'Эти ставки изменились на обоих устройствах. В полях остались ваши значения. Проверьте их перед сохранением.'
      needsReview = false
      refresh.hidden = true
      submit.style.removeProperty('display')
      message.tabIndex = -1
      message.focus()
    } catch (error) {
      toast(error.message)
    } finally {
      reviewButton.disabled = false
    }
  }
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
