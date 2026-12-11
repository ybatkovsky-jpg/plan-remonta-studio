function actualMap(r, {data, revisionTitle, revisionKey, hasAlbum, albumName, fixtureLegend}) {
  const markers = eventsFor(r.id).filter((e) => e.kind === 'pin' && e.extra.map === 'actual' && (!e.extra.revisionKey || e.extra.revisionKey === revisionKey))
  show(
    'Фото и замечания · ' + r.title,
    (revisionTitle ? '<p class="shared-plan-file">' + esc(revisionTitle) + '</p>' : '') +
      (hasAlbum ? '<p class="shared-plan-file"><a class="button" href="/api/work/plan-album?request='+encodeURIComponent(r.id)+'">Скачать PDF · '+esc(albumName||'Альбом')+'</a></p>' : '') +
      '<p>Нажмите на место на плане, чтобы оставить замечание.</p><div class="actual-plan" tabindex="0" role="button" aria-label="Добавить отметку в центре плана"><img alt="План объекта" src="' +
      esc(data) +
      '">' +
      markers
        .map(
          (e, i) =>
            '<button data-jump="' +
            e.id +
            '" style="left:' +
            100 * e.extra.x +
            '%;top:' +
            100 * e.extra.y +
            '%">' +
            (i + 1) +
            '</button>',
        )
        .join('') +
      '</div>' +
      (fixtureLegend ? '<details><summary>Обозначения на листе</summary><ul>'+fixtureLegend.split('\n').map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul></details>' : '') +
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
        .join('') +
      btn('Типовая схема и её отметки', 'data-typical="' + r.id + '"'),
  )
  const surface = dialog.querySelector('.actual-plan')
  const pin = (x, y) => eventForm('pin', r, null, null, { room: '', x, y, map: 'actual' })
  surface.onclick = (e) => {
    if (e.target.dataset.jump) return dialog.querySelector('#pin-' + e.target.dataset.jump)?.scrollIntoView()
    const bounds = surface.getBoundingClientRect()
    pin((e.clientX - bounds.left) / bounds.width, (e.clientY - bounds.top) / bounds.height)
  }
  surface.onkeydown = (e) => {
    if (e.target === surface && ['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      pin(0.5, 0.5)
    }
  }
}
function selectSharedPlan(r) {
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
    'План для исполнителя',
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
      if(!file.size && chosen?.album){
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
    'Передать мастеру',
  )
  const existing=dialog.querySelector('[name=existing]'),attachment=dialog.querySelector('[name=attachment]')
  const updateSheet=()=>{
    const issued=existing.value!=='' && options[Number(existing.value)]?.album && !attachment.files.length
    dialog.querySelector('[data-issued-sheet]').hidden=!issued
    dialog.querySelector('[name=sheet]').closest('label').hidden=Boolean(issued)
  }
  existing.onchange=attachment.onchange=updateSheet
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
