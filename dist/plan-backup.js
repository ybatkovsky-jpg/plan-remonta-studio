function makePlanBackup(p) {
  return {format:'remont.floorplan',version:1,project:p.name,
    active:{id:p.planVariantId||'base',name:p.planVariantName||'Исходный план',plan:plannerDocument(p.apartmentPlan)},
    alternatives:readPlanVariants(p),survey:p.surveyPlan||null,albums:p.issuedAlbums||[]}
}
function checkPlanBackup(data) {
  const fail=()=>{throw Error('Файл содержит неподдерживаемые или повреждённые данные плана.')}
  const ensure=v=>{if(!v)fail()}
  const text=(v,max=120)=>typeof v==='string' && v.length<=max
  const id=v=>text(v)&&/^[a-zA-Z0-9_-]+$/.test(v)&&!['constructor','prototype','__proto__'].includes(v)
  const num=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max
  const list=(v,max)=>Array.isArray(v)&&v.length<=max
  const point=p=>num(p?.x,-1e5,1e5)&&num(p?.y,-1e5,1e5)
  function check(plan){
    ensure(plan?.version===3&&list(plan.rooms,500)&&list(plan.openings,100))
    const nodes=new Map(),roomIds=new Set()
    for(const r of plan.rooms){
      ensure(id(r.id)&&!roomIds.has(r.id)&&text(r.name,70)&&r.name.trim()&&typeof r.closed==='boolean'&&num(r.height,.001,20)&&list(r.points,100))
      roomIds.add(r.id)
      ensure(r.surveyArea==null || Number.isFinite(r.surveyArea) && r.surveyArea>=.001)
      if(r.finishColors!=null)ensure(typeof r.finishColors==='object' && !Array.isArray(r.finishColors) &&
        Object.entries(r.finishColors).every(([surface,color])=>Object.hasOwn(roomColorDefaults,surface) &&
          typeof color==='string' && /^#[0-9a-f]{6}$/i.test(color)))
      if(r.finishTextures!=null)ensure(typeof r.finishTextures==='object' && !Array.isArray(r.finishTextures) &&
        Object.entries(r.finishTextures).every(([surface,texture])=>Object.hasOwn(roomColorDefaults,surface) &&
          typeof texture==='string' && Object.hasOwn(previewTextures,texture)))
      ensure(r.previewLight==null || typeof r.previewLight==='string' && Object.hasOwn(previewLightModes,r.previewLight))
      ensure(r.surveyNote==null || text(r.surveyNote,250))
      for(const p of r.points){
        ensure(point(p)&&id(p.node));const last=nodes.get(p.node)
        ensure(!last||last.x===p.x&&last.y===p.y);nodes.set(p.node,p)
      }
    }
    for(const [key,v] of Object.entries(plan.wallWidths||{}))ensure(key.split('|').length===2&&key.split('|').every(id)&&Number.isInteger(v)&&num(v,0,2000))
    for(const [key,origin] of Object.entries(plan.wallSides||{}))ensure(plan.wallWidths?.[key]>0 && key.split('|').includes(origin))
    for(const o of plan.openings)ensure(id(o.id)&&id(o.from)&&id(o.to)&&['door','window'].includes(o.kind)&&
      [-1,1].includes(o.inside)&&[-1,1].includes(o.swing)&&(o.hinge==null||['from','to'].includes(o.hinge))&&
      (o.surveyNote==null||text(o.surveyNote,250)))
    plannerCheckOpenings(plan.rooms,plan.openings)
    for(const r of plan.rooms.filter(r=>r.closed))sheetMetrics(plan,r)
    const u=plan.underlay
    if(u){
      ensure(point(u)&&num(u.width,.000001,1e5)&&num(u.ratio,.00001,1e5)&&typeof u.data==='string'&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(u.data))
      if(u.reference)ensure(num(u.reference.length,.000001,1e5)&&list(u.reference.points,2)&&u.reference.points.length===2&&u.reference.points.every(point))
      if(u.sizeCheck!=null){
        ensure(num(u.sizeCheck.expected,.05,100)&&num(u.sizeCheck.measured,0,1e5))
        if(u.sizeCheck.points!=null)ensure(list(u.sizeCheck.points,2)&&u.sizeCheck.points.length===2&&u.sizeCheck.points.every(point))
      }
    }
    if(plan.sourceScale!=null){
      const scale=plan.sourceScale
      ensure(typeof scale==='object' && (scale.reference!=null||scale.expected!=null))
      if(scale.reference!=null)ensure(num(scale.reference,.000001,1e5))
      if(scale.page!=null)ensure(Number.isSafeInteger(scale.page)&&scale.page>0)
      if(scale.expected!=null || scale.measured!=null)ensure(num(scale.expected,.05,100)&&num(scale.measured,0,1e5))
    }
    ensure(list(plan.fixtures||[],10000)&&list(plan.materials||[],10000))
    for(const f of plan.fixtures||[])ensure(id(f.id)&&id(f.room)&&id(f.from)&&Object.hasOwn(sheetCatalog,f.sheet)&&sheetCatalog[f.sheet].some(row=>row[0]===f.name)&&num(f.height,0,20)&&num(f.w,.001,20)&&num(f.d,.001,20)&&num(f.angle,-360,360)&&text(f.group,60)&&(f.to?id(f.to)&&num(f.offset,0,1e5):num(f.dx,-1e5,1e5)&&num(f.dy,-1e5,1e5)))
    const thresholds=new Set()
    for(const m of plan.materials||[])if(m.surface==='threshold'){
      ensure(id(m.opening)&&!thresholds.has(m.opening)&&!m.areaBox&&!m.zone)
      thresholds.add(m.opening)
    }
    for(const m of plan.materials||[])if(m.areaBox){
      const b=m.areaBox
      ensure(id(b.from)&&num(b.dx,-1e5,1e5)&&num(b.dy,-1e5,1e5)&&num(b.w,.000001,1e5)&&num(b.d,.000001,1e5)&&['floor','ceiling'].includes(m.surface))
    }
    for(const m of plan.materials||[])ensure(id(m.id)&&id(m.room)&&text(m.name,80)&&Object.hasOwn(sheetSurfaces,m.surface)&&(m.unit==null||materialUnits.includes(m.unit))&&[m.waste,m.zone,m.price].every(n=>num(n,0,1e12))&&[m.usage,m.pack].every(n=>num(n,Number.MIN_VALUE,1e12)))
  }
  ensure(data?.format==='remont.floorplan'&&data.version===1&&list(data.alternatives,100)&&list(data.albums,500))
  for(const v of [data.active,...data.alternatives]){ensure(id(v?.id)&&text(v.name)&&v.name.trim());check(v.plan);if(v.plan.surveyReference)check(v.plan.surveyReference)}
  if(data.survey)check(data.survey)
  for(const a of data.albums){
    ensure(id(a.id)&&text(a.title,250)&&text(a.date)&&Number.isFinite(Date.parse(a.date)))
    ensure(a.rateVersion==null||Number.isSafeInteger(a.rateVersion)&&a.rateVersion>0)
    if(a.workRows!=null){
      ensure(list(a.workRows,10000))
      for(const row of a.workRows)ensure(list(row,8)&&row.length>=7&&row.every(v=>v==null||text(v,1000)||Number.isFinite(v)))
    }
    if(a.requestScope!=null){
      const {propertyType,measured,jobs}=a.requestScope
      ensure(['Квартира','Дом','Другое помещение'].includes(propertyType)&&list(measured,1000)&&list(jobs,1000))
      const names=new Set()
      for(const room of measured){
        const {name}=measuredRoom(room)
        ensure(!names.has(name))
        names.add(name)
      }
      for(const job of jobs){
        ensure(id(job.id)&&Number.isSafeInteger(job.trade)&&num(job.trade,0,106)&&list(job.rooms,200)&&job.rooms.every(name=>names.has(name)))
        ensure(job.volumeOverrides&&typeof job.volumeOverrides==='object'&&!Array.isArray(job.volumeOverrides)&&
          Object.entries(job.volumeOverrides).every(([key,value])=>/^\d+$/.test(key)&&num(value,.001,1e8)))
      }
    }
    check(a.plan);check(a.base);ensure(a.plan.rooms.some(r=>r.closed))
  }
  return data
}
function openPlanBackup(){
  const p=project()
  show('Резервная копия плана',
    '<p>Файл содержит чертёж, подложку, варианты, рабочие листы и сохранённые ревизии.</p>'+
    (p.apartmentPlan?'<button class="button" type="button" data-download-plan>Скачать копию JSON</button>':'')+
    '<label>Восстановить из файла<input name="backup" type="file" accept=".json,application/json" required></label>'+
    '<p>Импорт добавит варианты к этому объекту. Существующий чертёж останется доступен в списке вариантов.</p>',
    async form=>{
      const file=form.get('backup')
      if(!file?.size||file.size>32*1024*1024)throw Error('Выберите файл копии до 32 МБ.')
      const data=checkPlanBackup(JSON.parse(await file.text()))
      if(project()?.id!==p.id)throw Error('Откройте резервную копию для выбранного объекта заново.')
      const existing=p.apartmentPlan?[{id:p.planVariantId||'base',name:p.planVariantName||'Исходный план',plan:plannerDocument(p.apartmentPlan)},...readPlanVariants(p)]:[]
      const copy=v=>({...v,id:uid(),name:('Из копии · '+v.name).slice(0,110)})
      const survey=data.active.plan.surveyReference||data.survey||data.active.plan
      const active=copy(data.active)
      for(const v of [active,...data.alternatives])v.plan.surveyReference=compactSheetPlan(v.plan.surveyReference||survey)
      savePlanVariants(p,active,[...existing,...data.alternatives.map(copy)])
      if(!existing.length)p.surveyPlan=compactSheetPlan(survey)
      p.issuedAlbums=[...(p.issuedAlbums||[]),...data.albums.map(a=>({...a,id:uid(),title:('Из копии · '+a.title).slice(0,240)}))]
      finish('План восстановлен как отдельный вариант.')
    },'Восстановить как вариант')
  const download=dialog.querySelector('[data-download-plan]')
  if(download)download.onclick=()=>{
    const blob=new Blob([JSON.stringify(makePlanBackup(p))],{type:'application/json'})
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=p.name+' — план.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
}
document.addEventListener('click',e=>{if(e.target.closest('[data-plan-backup]'))openPlanBackup()})
