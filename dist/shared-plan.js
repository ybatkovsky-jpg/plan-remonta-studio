// Only the selected revision's geometry belongs in the handoff. Never serialize the project or survey notes.
function sharedMeasurementLines(album, sheet) {
  if (!['layout','survey'].includes(sheet)) return []
  const plan = sheet === 'survey' ? album.base : album.plan
  const walls = new Map([...wallInventory(plan)].map(([key,wall],i) => [key,{...wall,number:i+1}]))
  const openings = new Map(plan.openings.map((o,i) => [o.id,i+1]))
  const mm = value => Math.round(value * 1000) + ' мм'
  const scale=plannerScaleText(plannerSourceScale(plan))
  const summary='Размеры по внутренним граням. Для стен без толщины принято 0 мм.'
  const lines = ['Обмеры по помещениям',summary+(scale?' Масштаб подложки. '+scale:'')]
  for (const room of plan.rooms.filter(r => r.closed)) {
    const m = sheetMetrics(plan,room)
    lines.push('Помещение · ' + room.name.replace(/[\r\n]+/g,' ') + ' · пол ' + m.floor + ' м² · высота ' + mm(room.height) +
      ' · периметр ' + m.perimeter + ' м · стены без проёмов ' + m.walls + ' м² · плинтус ' + m.baseboard + ' м')
    for (const face of plannerRoomFaces(room,plan.wallWidths,plan.wallSides)) {
      const wall = walls.get(face.key)
      lines.push('С' + wall.number + ' · длина ' + mm(face.length) + ' · толщина ' +
        (wall.width ? mm(wall.width) : 'не задана') + (face.cornerReturn ? ' · уступ ' + mm(face.cornerReturn) : ''))
      for (const cut of roomOpeningOffsets(plan,room,face,wall.a,wall.b).cuts) {
        const vertical = wall.a.x === wall.b.x
        const offsets = cut.fits ? (vertical ? 'сверху ' : 'слева ') + mm(cut.before) +
          (vertical ? ', снизу ' : ', справа ') + mm(cut.after) : 'Проверьте проём у внутреннего угла'
        const sill = cut.kind === 'door' ? '' : ' · подоконник ' + (cut.estimated ? 'не измерен' : mm(cut.sill))
        lines.push('П' + openings.get(cut.id) + ' на С' + wall.number + ' · ' + (cut.kind === 'door' ? 'дверь' : 'окно') +
          ' · ширина ' + mm(cut.end-cut.start) + ' · высота ' + mm(cut.head-cut.sill) + ' · ' + offsets + sill)
      }
    }
  }
  return lines
}

function sharedLegendHtml(text) {
  if (!text) return ''
  const lines = text.split('\n')
  if (lines[0] !== 'Обмеры по помещениям') return '<details class="shared-plan-file"><summary>Обозначения на листе</summary><ul>' +
    lines.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul></details>'
  let html = '<div class="shared-plan-file"><h3>Обмеры по помещениям</h3><p>' + esc(lines[1] || '') + '</p>'
  let opened = false
  for (const line of lines.slice(2)) {
    if (line.startsWith('Помещение · ')) {
      if (opened) html += '</ul></details>'
      const fields = line.slice('Помещение · '.length).split(' · ')
      html += '<details><summary>' + esc(fields.slice(0,-4).join(' · ')) + '</summary><p>' + esc(fields.slice(-4).join(' · ')) + '</p><ul>'
      opened = true
    } else if (opened) html += '<li>' + esc(line) + '</li>'
  }
  return html + (opened ? '</ul></details>' : '') + '</div>'
}

function bindSharedViewport(viewport,surface,controls) {
  const levels = [1, 1.5, 2, 3, 4, 6]
  let scale = 1, drag = null, moved = false, pinch = null, usedPinch = false
  const plus = controls.querySelector('[data-zoom-in]')
  const minus = controls.querySelector('[data-zoom-out]')
  const scaleLabel = controls.querySelector('output')
  function planPoint({x,y}) {
    return { x:(viewport.scrollLeft + x) / surface.offsetWidth,
      y:(viewport.scrollTop + y) / (surface.offsetHeight || 1) }
  }
  const center = () => ({ x:viewport.clientWidth / 2, y:viewport.clientHeight / 2 })
  function zoom(next, point = center(), anchor = planPoint(point)) {
    scale = Math.max(levels[0], Math.min(next, levels.at(-1)))
    surface.style.width = scale * 100 + '%'
    viewport.scrollLeft = scale > 1 ? anchor.x * surface.offsetWidth - point.x : 0
    viewport.scrollTop = scale > 1 ? anchor.y * surface.offsetHeight - point.y : 0
    plus.disabled = scale === levels.at(-1)
    minus.disabled = scale === levels[0]
    scaleLabel.textContent = Math.round(scale * 100) + '%'
  }
  plus.onclick = () => zoom(levels.find(value => value > scale) ?? scale)
  minus.onclick = () => zoom(levels.findLast(value => value < scale) ?? scale)
  controls.querySelector('[data-zoom-reset]').onclick = () => zoom(1)
  function touchPair(event) {
    const [a,b] = Array.from(event.touches).filter(touch => viewport.contains(touch.target))
    if (!b) return null
    const bounds = viewport.getBoundingClientRect()
    return { point:{ x:(a.clientX + b.clientX) / 2 - bounds.left, y:(a.clientY + b.clientY) / 2 - bounds.top },
      distance:Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
  }
  viewport.addEventListener('touchstart', event => {
    if (event.touches.length === 1) usedPinch = false
    const pair = touchPair(event)
    if (!pair?.distance) return
    event.preventDefault()
    usedPinch = true
    if (!pinch) pinch = { scale, anchor:planPoint(pair.point), distance:pair.distance }
  }, { passive:false })
  viewport.addEventListener('touchmove', event => {
    const pair = pinch && touchPair(event)
    if (!pair) return
    event.preventDefault()
    zoom(pinch.scale * pair.distance / pinch.distance, pair.point, pinch.anchor)
  }, { passive:false })
  viewport.addEventListener('touchend', event => {
    if (usedPinch) event.preventDefault()
    pinch = null
  }, { passive:false })
  viewport.addEventListener('touchcancel', () => { pinch = null })
  surface.onpointerdown = e => {
    moved = false
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button')) return
    drag = { x:e.clientX, y:e.clientY, left:viewport.scrollLeft, top:viewport.scrollTop }
  }
  surface.onpointermove = e => {
    if (!drag || !(e.buttons & 1)) return
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (!moved && Math.hypot(dx,dy) < 5) return
    moved = true
    surface.setPointerCapture(e.pointerId)
    viewport.scrollLeft = drag.left - dx
    viewport.scrollTop = drag.top - dy
  }
  surface.onpointerup = surface.onpointercancel = () => { drag = null }
  return {reset:()=>zoom(1),didMove:e=>Boolean((moved || usedPinch && e.pointerType==='touch') && e.detail)}
}

function bindSharedPdfPreview(preview, albumUrl) {
  const pages=preview.querySelector('select')
  const canvas=preview.querySelector('canvas')
  const status=preview.querySelector('[role=status]')
  const viewer=preview.querySelector('[data-pdf-page]')
  const navigation=bindSharedViewport(canvas.parentElement,canvas,viewer.querySelector('.shared-zoom'))
  let release=()=>{}
  preview.ontoggle=async()=>{
    release()
    if(!preview.open)return
    const loading=new AbortController()
    const active=()=>preview.open && preview.isConnected && dialog.open && !loading.signal.aborted
    let task
    const removed=new MutationObserver(()=>{if(!preview.isConnected)release()})
    removed.observe(dialog,{childList:true})
    dialog.addEventListener('close',()=>release(),{once:true,signal:loading.signal})
    release=()=>{
      loading.abort()
      removed.disconnect()
      if(task)task.destroy().catch(()=>{})
    }
    pages.parentElement.hidden=true
    viewer.hidden=true
    canvas.hidden=true
    status.textContent='Открываем PDF…'
    try{
      const response=await fetch(albumUrl,{signal:loading.signal})
      if(!response.ok){
        if(active())status.textContent='Альбом недоступен. Обновите план и попробуйте снова.'
        return
      }
      const data=await response.arrayBuffer()
      const lib=await import('./vendor/pdf.js')
      if(!active())return
      lib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf-worker.js',location.href).href
      task=lib.getDocument({data,isEvalSupported:false,useSystemFonts:true})
      const pdf=await task.promise
      if(!active())return
      pages.replaceChildren(...Array.from({length:pdf.numPages},(_,i)=>new Option(String(i+1),String(i+1))))
      pages.parentElement.hidden=false
      pages.onchange=renderPage
      await renderPage()
      async function renderPage(){
        const pageNumber=Number(pages.value)
        pages.disabled=true
        canvas.hidden=true
        viewer.hidden=true
        status.textContent='Загружаем страницу '+pageNumber+'…'
        try{
          const page=await pdf.getPage(pageNumber)
          if(!active())return
          const size=page.getViewport({scale:1})
          const viewport=page.getViewport({scale:1800/Math.max(size.width,size.height)})
          canvas.width=Math.ceil(viewport.width)
          canvas.height=Math.ceil(viewport.height)
          await page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:lib.AnnotationMode.DISABLE}).promise
          if(!active())return
          canvas.hidden=false
          viewer.hidden=false
          navigation.reset()
          canvas.setAttribute('aria-label','Страница '+pageNumber+' из '+pdf.numPages)
          status.textContent='Страница '+pageNumber+' из '+pdf.numPages
        }catch{
          if(active())status.textContent='Страница не открылась. Выберите другую страницу или скачайте PDF.'
        }finally{
          if(active())pages.disabled=false
        }
      }
    }catch{
      if(active())status.textContent='Не удалось открыть PDF. Попробуйте скачать альбом.'
    }
  }
}

function actualMap(r, {data, revisionTitle, revisionKey, hasAlbum, albumName, fixtureLegend, history = [], canUpdate, planAccess}, pinId, relocate) {
  const closed = planAccess?.shared === false
  const accessControls = planAccess ? '<details class="shared-plan-file"><summary>' +
    (closed ? 'Доступ мастера закрыт' : 'Доступ мастера открыт') + '</summary><p>' +
    (closed ? 'Назначенный мастер снова получит доступ ко всем версиям, обмерам и PDF.' :
      'Мастер потеряет доступ ко всем версиям, обмерам и PDF. Переписка и ранее скачанные файлы останутся у мастера.') +
    '</p><button type="button" class="button" data-plan-access>' +
    (closed ? 'Вернуть доступ мастеру' : 'Закрыть доступ мастеру') + '</button></details>' : ''
  const archived = history.length > 0 && history[0].key !== revisionKey
  const first = !history.length || history.at(-1).key === revisionKey
  const versions = history.length > 1 ? '<label>Версия плана<select data-plan-history>' +
    history.map((v,i) => '<option value="' + esc(v.key) + '"' + (v.key === revisionKey ? ' selected' : '') + '>' +
      (i ? 'Архив' : 'Текущая') + ' №' + v.number + (v.title ? ' · ' + esc(v.title) : '') + '</option>').join('') + '</select></label>' : ''
  const markers = eventsFor(r.id).filter((e) => e.kind === 'pin' && e.extra.map === 'actual' && (e.extra.revisionKey ? e.extra.revisionKey === revisionKey : first))
  const albumUrl='/api/work/plan-album?'+new URLSearchParams({request:r.id,revision:revisionKey})
  show(
    'Фото и замечания · ' + r.title,
    (relocate ? '<button type="button" class="button" data-pin-cancel>К тексту замечания</button>' :
      versions + accessControls + (canUpdate ? '<button type="button" class="button" data-next-plan>Передать новую версию</button>' : '')) +
    (revisionTitle ? '<p class="shared-plan-file">' + esc(revisionTitle) + '</p>' : '') +
      (hasAlbum ? '<p class="shared-plan-file"><a class="button" href="'+esc(albumUrl)+'">Скачать PDF · '+esc(albumName||'Альбом')+'</a></p>' +
        '<details class="shared-plan-file shared-pdf-preview" data-album-preview><summary>Посмотреть PDF</summary>' +
        '<label hidden>Страница PDF <select></select></label><p role="status"></p>' +
        '<div data-pdf-page hidden><div class="shared-zoom">' +
        '<button type="button" data-zoom-out aria-label="Уменьшить страницу PDF" disabled>−</button>' +
        '<output aria-live="polite">100%</output><button type="button" data-zoom-in aria-label="Увеличить страницу PDF">+</button>' +
        '<button type="button" data-zoom-reset>Вся страница</button></div>' +
        '<div class="shared-viewport" tabindex="0" aria-label="Страница PDF"><canvas hidden role="img"></canvas></div></div></details>' : '') +
      (closed ? '<p>План доступен только вам. Чтобы передать новую версию или поставить отметку, верните доступ мастеру.</p>' : archived ? '<p><strong>Архивная версия.</strong> Здесь сохранены прежние замечания. Для новой отметки выберите текущую версию.</p>' :
        '<p>' + (relocate ? 'Выберите новое место для замечания.' : 'Нажмите на план, чтобы оставить замечание.') +
        ' Разведите два пальца для увеличения. Увеличенный лист можно перемещать пальцем или мышью.</p>') +
      '<div class="shared-zoom" data-plan-zoom><button type="button" data-zoom-out aria-label="Уменьшить план" disabled>−</button>' +
      '<output aria-live="polite">100%</output><button type="button" data-zoom-in aria-label="Увеличить план">+</button>' +
      '<button type="button" data-zoom-reset>Весь лист</button></div>' +
      '<div class="shared-viewport"><div class="actual-plan" tabindex="0" role="button" aria-label="Добавить отметку в центре плана"><img draggable="false" alt="План объекта" src="' +
      esc(data) +
      '">' +
      markers
        .map(
          (e, i) =>
            '<button type="button" aria-label="Замечание ' + (i + 1) + '" data-jump="' +
            esc(e.id) +
            '"' + (e.id === pinId ? ' aria-current="location"' : '') + ' style="left:' +
            100 * e.extra.x +
            '%;top:' +
            100 * e.extra.y +
            '%">' +
            (i + 1) +
            '</button>',
        )
        .join('') +
      '</div></div>' +
      sharedLegendHtml(fixtureLegend) +
      markers
        .map(
          (e) =>
            '<section id="pin-' +
            e.id +
            '">' +
            eventHtml(e, r, requestOwner(r), true) +
            eventsFor(r.id)
              .filter((x) => x.extra.pin === e.id)
              .map((x) => eventHtml(x, r, requestOwner(r)))
              .join('') +
            '</section>',
        )
        .join('') +
      (relocate ? '' : btn('Типовая схема и её отметки', 'data-typical="' + r.id + '"')),
  )
  if(hasAlbum)bindSharedPdfPreview(dialog.querySelector('[data-album-preview]'),albumUrl)
  if (relocate) dialog.querySelector('[data-pin-cancel]').onclick = relocate.cancel
  const accessButton = dialog.querySelector('[data-plan-access]')
  if (accessButton) accessButton.onclick = async () => {
    accessButton.disabled = true
    try {
      await cloudRequest('plan-access',{request:r.id, revisionKey:history[0].key, version:planAccess.version, shared:closed})
      await pinMap(r,false,revisionKey)
      toast(closed ? 'Мастер снова видит план и архив.' : 'Доступ к плану и архиву закрыт.')
    } catch (error) { toast(error.message) }
    finally { accessButton.disabled = false }
  }
  const picker = dialog.querySelector('[data-plan-history]')
  if (picker) picker.onchange = async () => {
    picker.disabled = true
    try { await pinMap(r, false, picker.value) }
    catch (error) { picker.value = revisionKey; picker.disabled = false; toast(error.message) }
  }
  if (canUpdate && !relocate) dialog.querySelector('[data-next-plan]').onclick = () => selectSharedPlan(r, revisionKey)
  const surface = dialog.querySelector('.actual-plan')
  if (archived || closed) {
    surface.removeAttribute('role')
    surface.removeAttribute('tabindex')
    surface.removeAttribute('aria-label')
    surface.style.cursor = 'default'
  }
  const viewport = surface.parentElement
  const navigation=bindSharedViewport(viewport,surface,dialog.querySelector('[data-plan-zoom]'))
  const pin = relocate ? relocate.choose : (x, y) =>
    eventForm('pin', r, null, null, { room: '', x, y, map: 'actual', revisionKey })
  surface.onclick = (e) => {
    if (navigation.didMove(e)) return
    if (e.target.dataset.jump) return dialog.querySelector('#pin-' + e.target.dataset.jump)?.scrollIntoView()
    if (archived || closed) return
    const bounds = surface.getBoundingClientRect()
    pin((e.clientX - bounds.left) / bounds.width, (e.clientY - bounds.top) / bounds.height)
  }
  surface.onkeydown = (e) => {
    if (!archived && !closed && e.target === surface && ['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      pin(0.5, 0.5)
    }
  }
  const activeMarker = surface.querySelector('[aria-current="location"]')
  if (activeMarker) {
    const image = surface.querySelector('img')
    const locate = () => {
      if (!activeMarker.isConnected || !dialog.open) return
      activeMarker.focus({ preventScroll: true })
      activeMarker.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    if (image.complete) locate()
    else image.addEventListener('load', locate, { once: true })
  }
}
function selectSharedPlan(r, previousRevision = '') {
  const p = state.projects.find((x) => x.id === r.project)
  const options = [
    ...(p?.issuedAlbums || []).map(album => ({ name: album.title, album })),
    ...(p?.files || []).filter((f) => /^data:(image\/(?:png|jpeg|webp)|application\/pdf);/.test(f.data)),
    ...Object.entries(p?.planImages || {}).map(([id, data]) => ({
      data,
      name: 'Обмер · ' + ((p.measures || []).find((m) => m.planId === id)?.name || 'План'),
    })),
  ]
  show(
    previousRevision ? 'Новая версия для исполнителя' : 'План для исполнителя',
    (previousRevision ? '<p>Предыдущий лист, его PDF и замечания останутся в архиве. При необходимости приложите PDF к новой версии.</p>' : '') +
    '<p>Выбранная страница будет доступна назначенному мастеру. На ней обе стороны смогут оставлять отметки.</p>' +
      field(
        'Из проекта',
        '<select name="existing"><option value="">Выберите файл</option>' +
          options.map((f, i) => '<option value="' + i + '">' + esc(f.name) + '</option>').join('') +
          '</select>',
      ) +
      '<label data-issued-sheet hidden>Рабочий лист ревизии<select name="issuedSheet">' +
        ['layout','survey','removal','build','furniture','power','water','finish'].map(key =>
          '<option value="'+key+'">'+esc(sheetNames[key])+'</option>').join('') + '</select></label>' +
      '<div data-measure-share hidden><label class="check"><input type="checkbox" name="shareMeasures" checked>Передать обмеры по комнатам</label>' +
        '<details><summary>Проверить состав обмеров</summary><div data-measure-preview></div></details></div>' +
      field(
        'Или загрузите план',
        input('attachment', 'type="file" accept="image/jpeg,image/png,image/webp,application/pdf"'),
      ) +
      field('Страница для PDF', input('sheet', 'type="number" min="1" value="1"')) +
      field('Полный альбом для скачивания мастером (по желанию, PDF до 32 МиБ)',input('album','type="file" accept="application/pdf,.pdf"')),
    async (f) => {
      let data = options[Number(f.get('existing'))]?.data
      if (f.get('existing') === '') data = null
      const file = f.get('attachment')
      if (file.size) {
        if (file.size > 15e6) throw Error('Загрузите файл до 15 МБ.')
        data = await new Promise((ok, no) => {
          const reader = new FileReader()
          reader.onload = () => ok(reader.result)
          reader.onerror = no
          reader.readAsDataURL(file)
        })
      }
      const chosen = f.get('existing') === '' ? null : options[Number(f.get('existing'))]
      const issuedSheet=f.get('issuedSheet') || 'layout'
      if (!file.size && chosen?.album) data = await sharedAlbumImage(p.name, chosen.album,issuedSheet)
      if (!data) throw Error('Выберите план.')
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d')
      let revisionTitle = !file.size && chosen?.album ? chosen.album.title+' · '+sheetNames[issuedSheet] : ''
      if (data.startsWith('data:application/pdf')) {
        const lib = await import('./vendor/pdf.js')
        lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf-worker.js', location.href).href
        const task = lib.getDocument({
          data: Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0)),
          isEvalSupported: false,
        })
        const doc = await task.promise
        try {
          const n = Number(f.get('sheet'))
          if (n > doc.numPages) throw Error('В файле страниц: ' + doc.numPages)
          const sheet = await doc.getPage(n)
          const sourceName = file.size ? file.name : chosen?.name
          revisionTitle = 'Страница ' + n + ' из ' + doc.numPages + (sourceName ? ' · ' + sourceName : '')
          const size = sheet.getViewport({ scale: 1 }),
            view = sheet.getViewport({ scale: 2000 / Math.max(size.width, size.height) })
          canvas.width = view.width
          canvas.height = view.height
          await sheet.render({ canvasContext: ctx, viewport: view }).promise
        } finally {
          await task.destroy()
        }
      } else {
        const im = new Image()
        im.src = data
        await im.decode()
        const k = Math.min(1, 2000 / Math.max(im.width, im.height))
        canvas.width = Math.max(1, im.width * k)
        canvas.height = Math.max(1, im.height * k)
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(im, 0, 0, canvas.width, canvas.height)
      }
      const payload={request:r.id,data:canvas.toDataURL('image/jpeg',0.84),revisionTitle}
      if(previousRevision)payload.previousRevision=previousRevision
      if(!file.size && chosen?.album){
        if (f.has('shareMeasures') && ['layout','survey'].includes(issuedSheet)) {
          payload.fixtureLegend = sharedMeasurementLines(chosen.album,issuedSheet).join('\n')
        }
        const rows=sheetFixtureRows(chosen.album.plan,issuedSheet)
        if(rows.length)payload.fixtureLegend=rows.map(([n,name,room,height,group,position])=>
          [n+'. '+name,room,'высота '+height+' м',group?'группа '+group:'',position==='На плане'?'':position].filter(Boolean).join(' · ')
        ).join('\n')
      }
      const album=f.get('album')
      if(album?.size){
        if(album.size>32*1024*1024)throw Error('Размер PDF-альбома превышает 32 МиБ.')
        const form=new FormData()
        for(const [key,value] of Object.entries(payload))form.set(key,value)
        form.set('album',album)
        await cloudRequest('plan',null,{method:'POST',body:form})
      }else await cloudRequest('plan',payload)
      await pinMap(r)
    },
    previousRevision ? 'Передать новую версию' : 'Передать мастеру',
  )
  const existing=dialog.querySelector('[name=existing]'),attachment=dialog.querySelector('[name=attachment]')
  const updateSheet=()=>{
    const issued=existing.value!=='' && options[Number(existing.value)]?.album && !attachment.files.length
    const sheet = dialog.querySelector('[name=issuedSheet]').value
    const include = issued && ['layout','survey'].includes(sheet)
    dialog.querySelector('[data-measure-share]').hidden = !include
    dialog.querySelector('[name=shareMeasures]').disabled = !include
    dialog.querySelector('[data-measure-preview]').innerHTML = include
      ? sharedLegendHtml(sharedMeasurementLines(options[Number(existing.value)].album,sheet).join('\n')) : ''
    dialog.querySelector('[data-issued-sheet]').hidden=!issued
    dialog.querySelector('[name=sheet]').closest('label').hidden=Boolean(issued)
  }
  existing.onchange=attachment.onchange=dialog.querySelector('[name=issuedSheet]').onchange=updateSheet
  updateSheet()
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-share-plan],[data-typical],[data-open-tariffs]')
  if (!el) return
  try {
    if (el.hasAttribute('data-open-tariffs')) {
      dialog.close()
      page = 'tariff'
      render()
    } else if (el.dataset.sharePlan) selectSharedPlan(requestRecord(el.dataset.sharePlan))
    else await pinMap(requestRecord(el.dataset.typical), true)
  } catch (err) {
    toast(err.message)
  }
})

async function sharedAlbumImage(name, album, sheet='layout') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  drawWorkSheet(svg, album.plan, album.base, sheet)
  svg.setAttribute('width', '1800')
  svg.setAttribute('height', '1250')
  const im = new Image()
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
  await im.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 1800
  canvas.height = 1350
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#233f36'
  ctx.font = '32px sans-serif'
  ctx.fillText(name + ' · ' + album.title + ' · ' + sheetNames[sheet], 40, 50, 1720)
  ctx.drawImage(im, 0, 80)
  if(sheet==='layout'||sheet==='survey'){
    ctx.font='24px sans-serif'
    ctx.fillText(drawingLegend(svg,sheet==='survey'?album.base:album.plan),40,1335,1720)
  }
  return canvas.toDataURL('image/jpeg', 0.9)
}
