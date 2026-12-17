function sheetTable(headers, rows) {
  const table=document.createElement('table')
  table.className='work-table'
  const head=table.createTHead().insertRow()
  for(const name of headers){const th=document.createElement('th');th.textContent=name;head.append(th)}
  const body=table.createTBody()
  for(const row of rows){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value??'—'}
  return table
}
function workRowsForProject(p) {
  const rates=ratesFor(state.user.id)
  const measured=projectMeasurements(p)
  return p.jobs.flatMap(job=>{
    const sources=matchMeasuredRooms(measured,job.rooms).rooms.map(r=>r.source==='apartment-plan'?'План квартиры':'Ручной обмер')
    const automaticSource=[...new Set(sources)].join(' + ')
    return jobQuantities(p,job).map((row,i)=>{
      const rate=rates[job.trade+':'+i]
      const price=rate==null?null:rate/100
      return [trades[job.trade][1],job.rooms.join(', ')||'Весь объект',row.label,row.unit,row.qty,price,
        price!=null&&row.qty!=null?Math.round(row.qty*price*100)/100:null,
        job.volumes?.[i]!=null?'Введено вручную':row.qty==null?'Требуется обмер или ввод':automaticSource]
    })
  })
}
// Issued estimates can contain identical operations from separate jobs.
function changedEstimateRows(before,after) {
  function unmatched(rows,other) {
    const counts=new Map()
    for(const row of other){
      const key=JSON.stringify(row)
      counts.set(key,(counts.get(key)||0)+1)
    }
    return rows.filter(row=>{
      const key=JSON.stringify(row),count=counts.get(key)||0
      if(!count)return true
      counts.set(key,count-1)
      return false
    })
  }
  return {before:unmatched(before,after),after:unmatched(after,before)}
}
function estimateComparison(before,after){
  const summary=rows=>[rnd(rows.reduce((sum,row)=>sum+(row[6]??0),0)),rows.filter(row=>row[6]==null).length]
  const changes=changedEstimateRows(before,after)
  const groups=new Map()
  for(const [side,rows] of Object.entries(changes))for(const row of rows){
    const key=JSON.stringify(row.slice(0,4))
    if(!groups.has(key))groups.set(key,{before:[],after:[]})
    groups.get(key)[side].push(row)
  }
  const lines=[]
  for(const group of groups.values()){
    const [old]=group.before, [next]=group.after
    const unique=group.before.length===1 && group.after.length===1
    const add=(a,b,status)=>{
      const row=b||a
      lines.push([status,...row.slice(0,4),a?.[4],b?.[4],a?.[5],b?.[5],a?.[6],b?.[6],
        a?.[6]!=null && b?.[6]!=null?rnd(b[6]-a[6]):null])
    }
    if(unique){
      const changed=['Объём','Ставка','Сумма','Источник'].filter((_,i)=>old[i+4]!==next[i+4])
      add(old,next,changed.join(', '))
    }else{
      const ambiguous=group.before.length>0 && group.after.length>0
      for(const row of group.before)add(row,null,ambiguous?'Было · повторяющаяся строка':'Убрано')
      for(const row of group.after)add(null,row,ambiguous?'Стало · повторяющаяся строка':'Добавлено')
    }
  }
  return {before:summary(before),after:summary(after),lines}
}

function estimateComparisonTables(previous,current,previousTitle,currentTitle){
  const comparison=estimateComparison(previous,current)
  const {before,after,lines}=comparison
  const tables=[{name:'Сравнение смет',headers:['Итог по работам',previousTitle,currentTitle,'Разница'],rows:[
    ['Работы с указанной ценой, ₽',before[0],after[0],rnd(after[0]-before[0])],
    ['Строк работ без суммы',before[1],after[1],after[1]-before[1]],
  ]}]
  if(lines.length)tables.push({name:'Изменения в работах',
    headers:['Изменение','Вид работ','Помещение','Операция','Ед.','Объём был','Объём стал','Ставка была, ₽',
      'Ставка стала, ₽','Сумма была, ₽','Сумма стала, ₽','Разница, ₽'],rows:lines})
  return tables
}

function materialComparisonTables(previousPlan,currentPlan,previousTitle,currentTitle){
  const before=materialLines(previousPlan), after=materialLines(currentPlan)
  if(!before.length && !after.length)return []
  const beforeTotal=rnd(before.reduce((sum,row)=>sum+row.sum,0))
  const afterTotal=rnd(after.reduce((sum,row)=>sum+row.sum,0))
  const totals={name:'Сравнение материалов',headers:['Итог закупки',previousTitle,currentTitle,'Разница'],rows:[
    ['Материалы, ₽',beforeTotal,afterTotal,rnd(afterTotal-beforeTotal)],
    ['Позиций без привязки',before.filter(row=>row.issue).length,after.filter(row=>row.issue).length,
      after.filter(row=>row.issue).length-before.filter(row=>row.issue).length],
  ]}
  const repeated=new Set()
  for(const rows of [before,after]){
    const seen=new Set()
    for(const row of rows){
      if(seen.has(row.id))repeated.add(row.id)
      seen.add(row.id)
    }
  }
  const byId=rows=>new Map(rows.map(row=>[repeated.has(row.id)?Symbol(row.id):row.id,row]))
  const prior=byId(before),next=byId(after)
  const lines=[]
  for(const id of new Set([...prior.keys(),...next.keys()])){
    const old=prior.get(id), current=next.get(id), item=current||old
    if(old && current && ['name','label','surface','qty','usage','waste','pack','packs','price','sum','issue','unit']
      .every(key=>old[key]===current[key]))continue
    const unit=materialBasisUnit(item.surface)+' / '+(old && current && materialUnit(old)!==materialUnit(current)?(materialUnit(old)||'не задана')+' → '+(materialUnit(current)||'не задана'):(materialUnit(item)||'не задана'))
    const inputs=[['usage','расход'],['waste','запас'],['pack','размер упаковки'],['unit','единица материала']]
    const changedInputs=old && current?inputs.filter(([key])=>old[key]!==current[key]).map(([,label])=>label):[]
    const status=typeof id==='symbol'?'Повторяющийся ID':!old?'Добавлено':!current?'Убрано':
      current.issue?'Требуется привязка':old.issue?'Привязка восстановлена':
      changedInputs.length?'Изменено · '+changedInputs.join(', '):'Изменено'
    const label=(key)=>old && current && old[key]!==current[key]?old[key]+' → '+current[key]:item[key]
    lines.push([status,label('label'),sheetSurfaces[item.surface],label('name'),unit,
      old?.qty,current?.qty,old?.packs,current?.packs,old?.price,current?.price,old?.sum,current?.sum,
      rnd((current?.sum??0)-(old?.sum??0))])
  }
  if(!lines.length)return [totals]
  return [totals,{name:'Изменения в материалах',
    headers:['Статус','Помещение','Поверхность','Материал','Ед. объёма / материала','Объём был','Объём стал','Упак. было',
      'Упак. стало','Цена была, ₽','Цена стала, ₽','Сумма была, ₽','Сумма стала, ₽','Разница, ₽'],rows:lines}]
}

const surveyCheckTitle='Проверить на объекте'
function surveyCheckTable(plan, walls=[...wallInventory(plan).values()]) {
  const rows=[]
  const locations=new Map()
  for(const [index,wall] of walls.entries()){
    const rooms=plan.rooms.filter(room=>room.closed && plannerSharesWall(room,wall.a,wall.b))
    const location=[rooms.map(room=>room.name).join(' / '),'С'+(index+1)]
    locations.set(wall.key,location)
    if(!wall.width)rows.push([...location,'Измерить толщину стены'])
  }
  for(const [index,opening] of plan.openings.entries()){
    if(opening.kind!=='window' || opening.sill!=null)continue
    const location=locations.get([opening.from,opening.to].sort().join('|'))
    const [rooms,wall]=location||['—','—']
    rows.push([rooms,'П'+(index+1)+' · '+wall,'Измерить высоту от пола до подоконника'])
  }
  return {name:surveyCheckTitle,headers:['Помещение','На плане','Что измерить'],rows}
}
// Keep quantities numeric in exports; round only display noise, never the pack calculation.
function materialPurchaseTable(materials) {
  const display=v=>Number.isFinite(v)?Number(v.toPrecision(12)):null
  return {name:'Закупка по позициям',headers:['Помещение','Материал','Ед. материала','С запасом','В упаковке','Упаковок','К закупке','Сумма, ₽','Статус'],
    rows:materials.map(m=>[m.label,m.name,materialUnit(m)||'Не задана',display(m.required),m.pack,m.packs,
      display(m.purchased),m.sum,m.issue||(!materialUnit(m)?'Уточнить единицу':'')])}
}
// Preserve the existing per-position package rounding: combining demand must not silently reduce the approved purchase.
function procurementGroups(materials) {
  const groups=new Map(), blocked=[]
  for(const m of materials){
    const name=typeof m.name==='string'?m.name.trim():'',unit=materialUnit(m)
    const valid=name && name.length<=80 && unit && Number.isFinite(m.pack) && m.pack>0 && m.pack<=1e8 &&
      Number.isSafeInteger(m.packs) && m.packs>=0 && m.packs<=1e8 &&
      Number.isFinite(m.required) && m.required>=0 && Number.isFinite(m.purchased) && m.purchased<=1e12
    if(m.issue || !valid){blocked.push({name:name||'Без названия',reason:m.issue||'Уточнить единицу или количество'});continue}
    if(!m.packs){
      if(m.required>0)blocked.push({name,reason:'Положительный расход округлён до нуля упаковок'})
      continue
    }
    const key=JSON.stringify([name,unit,m.pack])
    const row=groups.get(key)||{name,unit,pack:m.pack,packs:0,required:0}
    row.packs+=m.packs;row.required+=m.required
    groups.set(key,row)
  }
  const rows=[...groups.values()].map(g=>({...g,purchased:g.packs*g.pack}))
  for(const g of rows)if(g.packs>1e8 || !Number.isFinite(g.required) || g.purchased>1e12)
    blocked.push({name:g.name,reason:'Слишком большой объём закупки'})
  return {rows,blocked}
}
function procurementTable(spec) {
  const display=v=>Number.isFinite(v)?Number(v.toPrecision(12)):null
  return {name:'Сводная закупка',headers:['Материал','Ед. материала','С запасом','В упаковке','Упаковок','К закупке'],
    rows:spec.rows.map(g=>[g.name,g.unit,display(g.required),g.pack,g.packs,display(g.purchased)])}
}
function supplierSpecification(materials) {
  const spec=procurementGroups(materials)
  if(spec.blocked.length)throw Error('Уточните все позиции закупки: '+spec.blocked.length+'.')
  if(!spec.rows.length)throw Error('В ревизии нет материалов к закупке.')
  if(spec.rows.length>100)throw Error('Для одного запроса допускается до 100 разных позиций.')
  // Only these four fields are sent to the supplier. No geometry, address, price, owner, or room names.
  return spec.rows.map(({name,unit,pack,packs})=>({name,unit,pack,packs}))
}
function supplierTable(rows) {
  return {name:'Запрос поставщику',headers:['Материал','Ед. материала','В упаковке','Упаковок','К закупке'],
    rows:rows.map(g=>[g.name,g.unit,g.pack,g.packs,Number((g.pack*g.packs).toPrecision(12))])}
}
function projectEstimateTable(workRows,materials,spec) {
  const sum=values=>{
    let cents=0, missing=0
    for(const value of values){
      const amount=typeof value==='number' && value>=0?Math.round(value*100):NaN
      if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(cents+amount)){missing++;continue}
      cents+=amount
    }
    return {cents,missing}
  }
  const work=sum((workRows||[]).map(r=>r[6]))
  const material=sum(materials.map(m=>m.issue?null:m.sum))
  const combined=work.cents+material.cents
  const complete=workRows!==null && work.missing===0 && material.missing===0 && spec.blocked.length===0 &&
    Number.isSafeInteger(combined)
  return {name:'Сводная смета',headers:['Показатель','Значение'],rows:[
    ['Работы с известной суммой, ₽',workRows===null?null:work.cents/100],
    ['Материалы с известной суммой, ₽',material.cents/100],
    ['Известный подытог, ₽',Number.isSafeInteger(combined)?combined/100:null],
    ['Полная смета, ₽',complete?combined/100:null],
    ['Работ без суммы',workRows===null?null:work.missing],
    ['Материалов без суммы',material.missing],
    ['Позиций закупки требуют уточнения',spec.blocked.length],
    ['Статус',complete?'Расчёт полный по введённым позициям':'Неполная смета — уточните данные'],
  ]}
}
function workDataTables(plan, workRows, rateVersion) {
  const mountingPosition=fixtureMountingPositions(plan)
  const materials=materialLines(plan)
  const procurement=procurementGroups(materials)
  const walls=[...wallInventory(plan).values()]
  const wallNumbers=new Map(walls.map((w,i)=>[w.key,i+1]))
  const openingNumbers=new Map(plan.openings.map((o,i)=>[o.id,i+1]))
  const sourceScale=plannerSourceScale(plan)
  const reviewedRooms=plan.rooms.filter(r=>r.closed && (r.surveyArea!=null || r.surveyNote))
  const surveyChecks=surveyCheckTable(plan,walls)
  return [
    ...(surveyChecks.rows.length?[surveyChecks]:[]),
    ...(Number.isSafeInteger(rateVersion) && rateVersion>0?[{name:'Прайс',headers:['Источник','Версия'],
      rows:[['Облачный прайс работ',rateVersion]]}]:[]),
    {name:'Объёмы', headers:['Помещение','Пол, м²','Потолок, м²','Периметр, м','Стены, м²','Плинтус, м'],
      rows:plan.rooms.filter(r=>r.closed).map(r=>{const m=sheetMetrics(plan,r);return [r.name,m.floor,m.ceiling,m.perimeter,m.walls,m.baseboard]})},
    ...(sourceScale?[{name:'Масштаб подложки',
      headers:['Страница исходного PDF','Опорный отрезок, м','Контроль по подписи, м','Контроль по точкам, м','Разница, мм'],
      rows:[[sourceScale.page??null,sourceScale.reference??null,sourceScale.expected??null,
        sourceScale.measured==null?null:rnd(sourceScale.measured),plannerScaleDifference(sourceScale)]]}]:[]),
    ...(reviewedRooms.length?[{name:'Сверка обмеров',headers:['Помещение','По исходному чертежу, м²','По контуру, м²','Контур минус чертёж, м²','Примечание к обмеру'],
      rows:reviewedRooms.map(room=>{
        const area=sheetMetrics(plan,room).floor
        return [room.name,room.surveyArea??null,area,room.surveyArea==null?null:rnd(area-room.surveyArea),room.surveyNote||'']
      })}]:[]),
    {name:'Стены',headers:['Стена','Помещения','Длина по контуру, м','Толщина, мм'],
      rows:walls.map((wall,i)=>[i+1,plan.rooms.filter(r=>plannerSharesWall(r,wall.a,wall.b)).map(r=>r.name).join(' / '),rnd(length2d(wall.a,wall.b)),wall.width?Math.round(wall.width*1000):'Не задана'])},
    {name:'Грани по комнатам', headers:['Помещение','Стена','По контуру, м','Внутренняя грань, м','Уступ у начального угла комнаты, м','Учёт толщины','Отделка за вычетом проёмов, м²','Плинтус за вычетом дверей, м'],
      rows:plan.rooms.filter(room=>room.closed).flatMap(room=>plannerRoomFaces(room,plan.wallWidths,plan.wallSides).map((face,i,faces)=>{
        const number=wallNumbers.get(face.key), wall=walls[number-1]
        const adjacent=[faces[(i+faces.length-1)%faces.length],face,faces[(i+1)%faces.length]]
        const missing=adjacent.filter(f=>!plan.wallWidths?.[f.key]).map(f=>'С'+wallNumbers.get(f.key))
        const {cuts}=roomOpeningOffsets(plan,room,face,wall.a,wall.b)
        const fits=cuts.every(cut=>cut.fits)
        const metrics=fits ? roomMetrics(0,face.length+face.cornerReturn,room.height,
          cuts.map(cut=>({kind:cut.kind,w:cut.end-cut.start,h:cut.head-cut.sill,count:1}))) : null
        const placement=wallPlacement(room,room.points[i],room.points[(i+1)%room.points.length],plan)
        const placementNote=!wall.width?'':({outside:'Наружу',center:'По центру',inside:'Внутрь'})[placement]
        return [room.name,'С'+number,rnd(length2d(wall.a,wall.b)),rnd(face.length),rnd(face.cornerReturn),
          fits ? [placementNote,missing.length?'Принято 0 мм: '+missing.join(', '):''].filter(Boolean).join(' · ') : 'Проверьте проём у внутреннего угла',
          metrics?.walls??null,metrics?.baseboard??null]
      }))},
    {name:'Проёмы',headers:['Проём','Тип','Стена','Ширина, м','Высота, м','От левого (для вертикальной — верхнего) конца, м','Подоконник, м','Примечание к проёму'],
      rows:plan.openings.map((o,i)=>{
        const index=wallNumbers.get([o.from,o.to].sort().join('|'))-1
        const w=walls[index]
        return [i+1,o.kind==='door'?'Дверь':'Окно',index+1,o.w,o.h,w?rnd(w.a.node===o.from?o.offset:length2d(w.a,w.b)-o.offset-o.w):null,o.kind==='window'?o.sill??'Не измерен':'—',o.surveyNote||'']
      })},
    {name:'Привязки проёмов',headers:['Помещение','Стена','Проём','Тип','От левого угла до проёма, м','Ширина проёма, м','От проёма до правого угла, м','Примечание'],
      rows:plan.rooms.filter(room=>room.closed).flatMap(room=>plannerRoomFaces(room,plan.wallWidths,plan.wallSides).flatMap((face,i,faces)=>{
        const n=wallNumbers.get(face.key),wall=walls[n-1]
        const adjacent=[faces[(i+faces.length-1)%faces.length],face,faces[(i+1)%faces.length]]
        const missing=adjacent.filter(f=>!plan.wallWidths?.[f.key]).map(f=>'С'+wallNumbers.get(f.key))
        const note=missing.length?'Принято 0 мм: '+missing.join(', '):'По внутренней грани'
        return roomOpeningOffsets(plan,room,face,wall.a,wall.b).cuts.map(c=>[room.name,'С'+n,'П'+openingNumbers.get(c.id),
          c.kind==='door'?'Дверь':'Окно',c.before,rnd(c.end-c.start),c.after,c.fits?note:'Проём выходит за внутренний угол'])
      }))},
    {name:'Оснащение',headers:['№','Помещение','Предмет','Стена','От левого (верхнего) конца, м','X, м','Y, м','Высота, м','Ширина × глубина, м','Поворот, °','Группа','Монтажная привязка'],
      rows:(plan.fixtures||[]).map((f,i)=>{
        const placement=sheetFixturePlacement(plan,f),pos=placement.point,number=f.to?wallNumbers.get([f.from,f.to].sort().join('|')):null
        const wall=number?walls[number-1]:null
        return [i+1,plan.rooms.find(r=>r.id===f.room)?.name??'Удалено',f.name,pos?number:'Требуется привязка',pos&&wall?rnd(length2d(wall.a,pos)):null,pos?rnd(pos.x):null,pos?rnd(pos.y):null,f.height,f.w+' × '+f.d,f.angle,f.group,mountingPosition(f,plan.rooms.find(r=>r.id===f.room),placement)]
      })},
    workRows===null
      ? {name:'Работы',headers:['Статус'],rows:[['Для этой ревизии смета работ не была сохранена.']]}
      : {name:'Работы',headers:['Вид работ','Помещение','Операция','Ед.','Объём','Ставка, ₽','Сумма, ₽','Источник объёма'],rows:workRows},
    {name:'Материалы',headers:['Помещение','Поверхность','Материал','Объём','Расход на ед.','Запас, %','В упаковке','Упаковок','Цена упаковки, ₽','Сумма, ₽','Ед. объёма','Ед. материала'],
      rows:materials.map(m=>[m.label,sheetSurfaces[m.surface],m.name,m.qty,m.usage,m.waste,m.pack,m.packs,m.price,m.sum,materialBasisUnit(m.surface),materialUnit(m)||'Не задана'])},
    ...(materials.length?[materialPurchaseTable(materials),procurementTable(procurement)]:[]),
    ...(procurement.blocked.length?[{name:'Уточнить закупку',headers:['Материал','Причина'],rows:procurement.blocked.map(m=>[m.name,m.reason])}]:[]),
    projectEstimateTable(workRows,materials,procurement),
    {name:'Итоги',headers:['Показатель','Значение'],rows:[
      ['Работы с указанной ценой, ₽',workRows===null?null:rnd(workRows.reduce((n,r)=>n+(r[6]||0),0))],
      ['Строк работ без суммы',workRows===null?null:workRows.filter(r=>r[6]==null).length],
      ['Материалы, ₽',rnd(materials.reduce((n,m)=>n+m.sum,0))],
    ]},
  ]
}
function compactSheetPlan(plan) {
  const { underlay, surveyReference, sourceScale:previousScale, ...geometry } = plan
  const sourceScale=underlay?plannerSourceScale(plan):previousScale
  return structuredClone(sourceScale?{...geometry,sourceScale}:geometry)
}
function openWorkSheets() {
  const projectId=project()?.id
  const p=project()
  if(!p?.apartmentPlan?.rooms?.some(r=>r.closed)) return toast('Сначала сохраните в плане квартиры хотя бы одну замкнутую комнату.')
  const variant=p.planVariantId||'base'
  const variantName=p.planVariantName||'Исходный план'
  const plan=plannerDocument(p.apartmentPlan)
  plan.fixtures ||= []
  plan.materials ||= []
  const otherBase=readPlanVariants(p).find(v=>v.id==='base')?.plan
  const base=compactSheetPlan(plan.surveyReference||p.surveyPlan||otherBase||plan)
  const archives=[...(p.issuedAlbums||[])]
  let sheet='layout', roomId=plan.rooms.find(r=>r.closed).id, selected='', placing=false, archive=null
  let comparisonId='', surveyTarget=null
  const source=()=>archive?.plan||plan
  const reference=()=>archive?.base||base
  const workRows=()=>archive?(archive.workRows??null):workRowsForProject({...p,apartmentPlan:plan})
  const rateVersion=()=>archive?archive.rateVersion:market.rateVersion
  const comparisonCandidates=()=>archives.filter(a=>a!==archive &&
    (Array.isArray(a.workRows) || a.plan.materials?.length || source().materials?.length))
  function comparisonTables(current){
    const previous=comparisonCandidates().find(a=>a.id===comparisonId)
    if(!previous)return []
    const currentTitle=archive?.title||'Текущий черновик'
    const work=Array.isArray(previous.workRows) && Array.isArray(current)
      ? estimateComparisonTables(previous.workRows,current,previous.title,currentTitle):[]
    return [...work,...materialComparisonTables(previous.plan,source(),previous.title,currentTitle)]
  }
  const rooms=()=>source().rooms.filter(r=>r.closed)
  const room=()=>rooms().find(r=>r.id===roomId)||rooms()[0]
  const html='<section class="work-sheets"><div class="work-controls">'+
    '<label>Лист<select data-sheet></select></label><label>Помещение<select data-sheet-room></select></label>'+
    '<label>Ревизия<select data-archive></select></label></div>'+
    '<p role="status" data-sheet-message></p><div data-placement-issues></div><div data-work-drawing></div><div data-sheet-tools></div>'+
    '<div class="work-controls"><button type="button" class="button" data-issue>Зафиксировать ревизию</button>'+
    '<button type="button" class="button" data-album>Альбом / PDF</button>'+
    '<button type="button" class="button" data-xlsx>Ведомости XLSX</button></div>'+
    '<div data-album-options hidden></div></section>'
  show('Рабочие листы · '+variantName,html,()=>{
    if(project()?.id!==projectId || (project().planVariantId||'base')!==variant)throw Error('Вариант изменился. Откройте рабочие листы заново.')
    project().apartmentPlan=plan
    project().surveyPlan ||= base
    project().issuedAlbums=archives
    finish('Рабочие листы сохранены')
  },'Сохранить листы')
  // The geometry editor validates its own values. Unapplied inputs here are drafts.
  dialog.querySelector('form').noValidate=true
  const root=dialog.querySelector('.work-sheets'), get=s=>root.querySelector(s)
  const status=get('[data-sheet-message]'), stage=get('[data-work-drawing]'), tools=get('[data-sheet-tools]')
  const report=t=>{status.textContent=t}
  function selectOptions(el,entries,value){
    el.replaceChildren(...entries.map(([key,text])=>new Option(text,key)));el.value=value
  }
  function control(label,type,value,attrs={}){
    const wrapper=document.createElement('label')
    wrapper.textContent=label
    const input=document.createElement('input')
    input.type=type
    input.value=value
    Object.assign(input,attrs)
    wrapper.append(input);tools.append(wrapper)
    return input
  }
  function choice(label,entries,value){
    const wrapper=document.createElement('label');wrapper.textContent=label
    const select=document.createElement('select')
    selectOptions(select,entries,value);wrapper.append(select);tools.append(wrapper);return select
  }
  function action(label,fn,where=tools){
    const b=document.createElement('button');b.type='button';b.className='button';b.textContent=label
    b.onclick=()=>{try{fn()}catch(e){report(e.message)}};where.append(b);return b
  }
  function fields(){
    const item=plan.fixtures.find(v=>v.id===selected)
    const catalog=sheetCatalog[sheet]
    const defaults=item||{name:catalog[0][0],w:catalog[0][1],d:catalog[0][2],height:catalog[0][3],angle:0,group:''}
    const kind=choice('Предмет',catalog.map(r=>[r[0],r[0]]),defaults.name)
    const width=control('Ширина, м','number',defaults.w,{step:'any',min:'0.01'})
    const depth=control('Глубина, м','number',defaults.d,{step:'any',min:'0.01'})
    const heightLabel=()=>sheet==='furniture'||plumbingModels.has(kind.value)?'Высота, м':'Отметка от пола, м'
    const height=control(heightLabel(),'number',defaults.height,{step:'any',min:'0'})
    const angle=control('Поворот, °','number',defaults.angle,{step:'any'})
    const group=control('Группа / обозначение','text',defaults.group,{maxLength:60})
    kind.onchange=()=>{
      const v=catalog.find(r=>r[0]===kind.value)
      width.value=v[1];depth.value=v[2];height.value=v[3]
      height.parentElement.firstChild.textContent=heightLabel()
    }
    function read(){
      const w=width.valueAsNumber,d=depth.valueAsNumber,z=height.valueAsNumber,a=angle.valueAsNumber
      if(!(w>0&&w<=20&&d>0&&d<=20&&z>=0&&z<=room().height&&Number.isFinite(a)))throw Error('Проверьте габариты, поворот и высоту относительно потолка.')
      return {sheet,name:kind.value,w,d,height:z,angle:a%360,group:group.value.trim()}
    }
    const put=(point)=>{
      const data=read()
      const wallBound=sheet!=='furniture'&&data.name!=='Светильник'&&!plumbingModels.has(data.name)
      const anchor=locateSheetItem(room(),point,wallBound)
      const {issue}=sheetFixturePlacement(plan,{...data,...anchor})
      if(issue)throw Error('Выберите другое место · '+issue+'.')
      if(item)Object.assign(item,data,anchor)
      else{const next={id:uid(),...data,...anchor};plan.fixtures.push(next);selected=next.id}
      placing=false;report('Положение сохранено на листе.');render()
    }
    action(item?'Переместить на плане':'Поставить на план',()=>{
      read();placing=true;report('Щёлкните в выбранной комнате. Для настенной точки щёлкните рядом со стеной.')
    })
    if(item){
      let readOffset=()=>({})
      if(item.to){
        const key=[item.from,item.to].sort().join('|'),wall=wallInventory(plan).get(key)
        const face=plannerRoomFaces(room(),plan.wallWidths,plan.wallSides).find(f=>f.key===key)
        if(face&&wall){
          const axis=fixtureWallAxis(wall,face,item)
          const corner=choice('Внутренний угол на плане',[['start',axis.vertical?'Верхний':'Левый'],['end',axis.vertical?'Нижний':'Правый']],'start')
          const distance=control('От угла до центра вдоль стены, мм','number',Math.round(axis.before*1000),{min:'0',step:'any'})
          corner.onchange=()=>{distance.value=Math.round((corner.value==='start'?axis.before:axis.after)*1000)}
          readOffset=()=>{
            const previous=corner.value==='start'?axis.before:axis.after
            if(distance.valueAsNumber===Math.round(previous*1000))return {}
            const metres=distance.valueAsNumber/1000
            if(!Number.isFinite(metres)||metres<0||metres>face.length+1e-8)throw Error('Введите расстояние в пределах внутренней грани стены.')
            return {offset:axis.offsetAt(corner.value==='start'?metres:Math.max(0,face.length-metres))}
          }
        }
      }else{
        const fixtureRoom=room()
        const corner=fixtureRoomCorner(fixtureRoom,plannerRoomFaces(fixtureRoom,plan.wallWidths,plan.wallSides),item)
        if(corner){
          const toAnchorX=corner.point.x-corner.anchor.x,toAnchorY=corner.point.y-corner.anchor.y
          const initialX=Math.round((item.dx-toAnchorX)*1000),initialY=Math.round((item.dy-toAnchorY)*1000)
          const x=control('X от '+corner.code+', мм (+ вправо)','number',initialX,{name:'fixture-offset-x',step:'any'})
          const y=control('Y от '+corner.code+', мм (+ вниз)','number',initialY,{name:'fixture-offset-y',step:'any'})
          readOffset=()=>{
            const dx=x.valueAsNumber,dy=y.valueAsNumber
            if(!Number.isFinite(dx)||!Number.isFinite(dy))throw Error('Введите оба расстояния от внутреннего угла.')
            return {dx:dx===initialX?item.dx:toAnchorX+dx/1000,dy:dy===initialY?item.dy:toAnchorY+dy/1000}
          }
        }
      }
      action('Применить свойства',()=>{
        const next={...item,...read(),...readOffset()}
        const {issue}=sheetFixturePlacement(plan,next)
        if(issue)throw Error('Требуется привязка · '+issue+'.')
        Object.assign(item,next);report('Свойства обновлены.');render()
      })
      action('Удалить предмет',()=>{plan.fixtures=plan.fixtures.filter(v=>v!==item);selected='';render()})
      action('Новый предмет',()=>{selected='';render()})
    }
    return put
  }
  function finishFields(svg){
    const item=plan.materials.find(m=>m.id===selected)
    const moving=item && item.room!==roomId
    let needsZone=Boolean(moving && item.areaBox)
    let areaBox=moving?null:item?.areaBox||null, first=null, drawingZone=false
    if(moving){
      const note=document.createElement('p')
      note.textContent='Материал «'+item.name+'» будет перенесён в помещение «'+room().name+'» после применения изменений.'
      tools.append(note)
    }
    const surface=choice('Поверхность',Object.entries(sheetSurfaces),item?.surface||'floor')
    const doors=plan.openings.filter(o=>o.kind==='door' && plannerSharesWall(room(),{node:o.from},{node:o.to}) &&
      !plan.materials.some(m=>m!==item && m.surface==='threshold' && m.opening===o.id))
    const doorOptions=doors.map(o=>[o.id,'П'+(plan.openings.indexOf(o)+1)+' · '+o.w+' м'])
    const chooseNewDoor=Boolean(item && (moving || (item.opening && !doors.some(o=>o.id===item.opening))))
    if(chooseNewDoor)doorOptions.unshift(['','Выберите дверь'])
    const doorField=choice('Дверной проём',doorOptions,chooseNewDoor?'':item?.opening||doors[0]?.id||'')
    doorField.parentElement.hidden=true
    const name=control('Материал','text',item?.name||'',{maxLength:80})
    const zone=control('Объём зоны (пусто — вся поверхность)','number',needsZone?'':item?.zone||'',{min:'0.001',step:'any'})
    const unit=choice('Единица материала',[['','Не задана'],...materialUnits.map(v=>[v,v])],materialUnit(item))
    const usage=control('Расход материала на м² или м','number',item?.usage??1,{min:'0.001',step:'any'})
    const waste=control('Запас, %','number',item?.waste??0,{min:'0',step:'any'})
    const pack=control('Количество в упаковке','number',item?.pack??1,{min:'0.001',step:'any'})
    const price=control('Цена упаковки, ₽','number',item?.price??0,{min:'0',step:'any'})
    function updateUnitLabels(){
      const basis=materialBasisUnit(surface.value), measure=unit.value
      usage.parentElement.firstChild.textContent=measure?'Расход, '+measure+'/'+basis:'Расход материала на '+basis
      pack.parentElement.firstChild.textContent=measure?'Количество в упаковке, '+measure:'Количество в упаковке'
    }
    unit.onchange=updateUnitLabels
    const resetBox=()=>{areaBox=null;first=null;drawingZone=false;zone.readOnly=false;zone.value='';svg.querySelector('[data-zone-preview]')?.remove()}
    function showBasis(){
      updateUnitLabels()
      const threshold=surface.value==='threshold'
      doorField.parentElement.hidden=!threshold
      zone.parentElement.hidden=threshold
      drawZone.hidden=!['floor','ceiling'].includes(surface.value)
      clearZone.hidden=!(areaBox || needsZone && !drawZone.hidden)
      if(threshold&&!doors.length)report('В этой комнате нет двери без назначенного порога.')
    }
    surface.onchange=()=>{resetBox();showBasis()}
    const drawZone=action('Отметить зону двумя углами',()=>{
      if(!['floor','ceiling'].includes(surface.value))throw Error('На плане можно отметить зону пола или потолка.')
      first=null
      svg.querySelector('[data-zone-preview]')?.remove()
      drawingZone=true;report('Щёлкните по двум противоположным углам прямоугольной зоны внутри выбранной комнаты.')
    })
    const clearZone=action(needsZone?'Задать объём без разметки':'Убрать разметку зоны',()=>{
      needsZone=false
      resetBox();showBasis();zone.focus()
    })
    if(areaBox){
      zone.readOnly=true
      zone.value=rnd(areaBox.w*areaBox.d)
    }
    showBasis()
    svg.onclick=e=>{
      if(!drawingZone)return
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
      if(!first){first=p;plannerSvg(svg,'circle',{cx:p.x,cy:p.y,r:.045,fill:'#407257','data-zone-preview':''});report('Выберите противоположный угол зоны.');return}
      const origin=room().points[0],x=Math.min(first.x,p.x),y=Math.min(first.y,p.y)
      const box={from:origin.node,dx:x-origin.x,dy:y-origin.y,w:Math.abs(first.x-p.x),d:Math.abs(first.y-p.y)}
      if(box.w*box.d<.001 || !sheetAreaBox(room(),box,plan.wallWidths,plan.wallSides)){first=null;drawingZone=false;svg.querySelector('[data-zone-preview]')?.remove();report('Зона должна целиком помещаться внутри чистового контура. Отметьте углы заново.');return}
      resetBox();areaBox=box;needsZone=false;zone.value=rnd(box.w*box.d);zone.readOnly=true
      plannerSvg(svg,'rect',{x,y,width:box.w,height:box.d,fill:'#b7d5c1','fill-opacity':.6,stroke:'#557d64','stroke-width':.025,'data-zone-preview':''})
      clearZone.hidden=false
      report(item?'Зона измерена. Нажмите «Применить изменения».':'Зона измерена. Укажите материал и нажмите «Добавить материал».')
    }
    action(item?'Применить изменения':'Добавить материал',()=>{
      if(drawingZone)throw Error('Закончите разметку зоны двумя углами.')
      const values=[usage,waste,pack,price].map(i=>i.valueAsNumber)
      const area=zone.value?zone.valueAsNumber:0
      const threshold=surface.value==='threshold'
      if(needsZone && ['floor','ceiling'].includes(surface.value))
        throw Error('Разметьте зону в новом помещении или выберите «Задать объём без разметки».')
      if(threshold&&!doors.some(o=>o.id===doorField.value))throw Error('Для порога выберите свободный дверной проём.')
      if(areaBox && !sheetAreaBox(room(),areaBox,plan.wallWidths,plan.wallSides))
        throw Error('Разметьте зону заново. Она должна целиком помещаться внутри чистового контура.')
      if(!name.value.trim()||!values.every(Number.isFinite)||!(values[0]>0&&values[1]>=0&&values[2]>0&&values[3]>=0)||
          (!threshold && !(area>=0&&area<=sheetMetrics(plan,room())[surface.value])))throw Error('Проверьте название, нормы, объём зоны и цену.')
      const updated={id:item?.id||uid(),room:roomId,surface:surface.value,name:name.value.trim(),
        zone:area,areaBox,...(threshold?{opening:doorField.value}:{}),...(unit.value?{unit:unit.value}:{}),usage:values[0],waste:values[1],pack:values[2],price:values[3]}
      if(item)plan.materials=plan.materials.map(m=>m===item?updated:m)
      else plan.materials.push(updated)
      selected=''
      render()
      report(item?'Материал обновлён.':'Материал добавлен.')
    })
    if(item)action('Отмена',()=>{selected='';report('');render()})
    if(moving)action('Удалить · '+item.name,()=>{
      plan.materials=plan.materials.filter(m=>m!==item)
      selected=''
      render()
    })
    for(const m of plan.materials.filter(m=>m.room===roomId)){
      action('Изменить · '+m.name,()=>{selected=m.id;report('');render();tools.querySelector('input[type=text]')?.focus()})
      action('Удалить · '+m.name,()=>{
        plan.materials=plan.materials.filter(v=>v!==m)
        if(selected===m.id)selected=''
        render()
      })
    }
  }
  function renderDiagnostics(diagnostics){
    const region=get('[data-placement-issues]')
    const old=region.querySelector('details')
    renderLayoutDiagnostics(region,source(),diagnostics,Boolean(archive),target=>{
      // Resolve against the currently viewed snapshot, never the editable plan
      // when the user is inspecting an archived revision.
      sheet=target.sheet;roomId=target.room;selected=target.id;surveyTarget=null
      get('[data-sheet]').value=sheet
      render()
      report((archive?'Просмотр: ':'Выбран предмет: ')+target.label)
      const focusTarget=archive?stage:tools
      focusTarget.setAttribute('tabindex','-1')
      focusTarget.focus()
      focusTarget.scrollIntoView({block:'nearest'})
    },old?.open??false)
  }
  // Publication is explicit and always uses a previously saved revision, never the editable draft.
  function renderProcurementActions(){
    const area=document.createElement('section')
    const heading=document.createElement('h3');heading.textContent='Запрос материалов поставщику'
    const note=document.createElement('p');area.append(heading,note);stage.append(area)
    const saved=archive && project()?.id===projectId && (project().issuedAlbums||[]).find(a=>a.id===archive.id)
    if(!saved){note.textContent='Зафиксируйте ревизию, сохраните рабочие листы и снова откройте её для передачи.';return}
    let rows
    try{rows=supplierSpecification(materialLines(saved.plan))}
    catch(error){note.textContent=error.message;return}
    note.textContent='В запрос войдут только названия, единицы и количества. Проверьте названия на отсутствие личных сведений. Внутренние цены и план не передаются.'
    area.append(sheetTable(supplierTable(rows).headers,supplierTable(rows).rows))
    action('Скачать спецификацию для поставщика',()=>downloadSheetWorkbook([supplierTable(rows)],'Запрос материалов'),area)
    const manage=document.createElement('a');manage.href='/procurement.html';manage.target='_blank';manage.rel='noopener';manage.textContent='Управление ссылками'
    area.append(manage)
    if(!cloud.owner){const message=document.createElement('p');message.textContent='Для создания ссылки войдите в аккаунт.';area.append(message);return}
    const explanation=document.createElement('p');explanation.textContent='Отдельная ссылка для каждого поставщика: действует 7 дней, закрепляется за первым вошедшим получателем (кроме владельца). Передайте её лично. Можно отозвать.'
    area.append(explanation)
    const output=document.createElement('div');area.append(output)
    let pending=null
    const create=action('Создать ссылку для поставщика',()=>{},area)
    create.onclick=async()=>{
      if(create.disabled)return
      create.disabled=true
      try{
        if(project()?.id!==projectId || !cloud.owner || !project().issuedAlbums?.some(a=>a.id===saved.id))throw Error('Ревизия или аккаунт изменились. Откройте лист заново.')
        pending ||= Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
        const issued=await cloudRequest('procurement-create',{token:pending,project:projectId,revision:saved.id,
          projectName:project().name,revisionTitle:saved.title,rows})
        const url=new URL('/procurement.html',location.origin);url.hash=pending
        pending=null
        const field=document.createElement('input');field.type='text';field.readOnly=true;field.value=url.href;field.setAttribute('aria-label','Ссылка для поставщика')
        const message=document.createElement('p');message.textContent='Ссылка '+issued.id.slice(0,12)+' создана. Скопируйте и отправьте выбранному поставщику. Новая ссылка предназначена для другого получателя.'
        output.replaceChildren(message,field)
        field.select()
        if(navigator.clipboard)action('Копировать ссылку',()=>{navigator.clipboard.writeText(field.value).catch(()=>field.select())},output)
      }catch(error){report(error.message)}
      finally{create.disabled=false}
    }
  }
  function render(){
    refreshElevationPicker()
    stage.replaceChildren();tools.replaceChildren();placing=false
    roomId=room().id
    selectOptions(get('[data-sheet-room]'),rooms().map(r=>[r.id,r.name]),roomId)
    selectOptions(get('[data-archive]'),[['','Текущий черновик'],...archives.map(a=>[a.id,a.title])],archive?.id||'')
    get('[data-issue]').hidden=Boolean(archive)
    const diagnostics=sheetLayoutDiagnostics(source())
    renderDiagnostics(diagnostics)
    if(sheet==='quantities'){
      const tables=workDataTables(source(),workRows(),rateVersion())
      renderProcurementActions()
      const candidates=comparisonCandidates()
      if(candidates.length){
        const label=document.createElement('label')
        label.textContent='Сравнить смету с ревизией'
        const select=document.createElement('select')
        selectOptions(select,[['','Без сравнения'],...candidates.map(a=>[a.id,a.title])],comparisonId)
        label.append(select);stage.append(label)
        select.onchange=()=>{comparisonId=select.value;render()}
      }
      const comparison=comparisonTables(workRows())
      if(comparison.length){
        const note=document.createElement('p')
        note.textContent='Сравнение входит в XLSX и в PDF, если выбран лист ведомости и сметы.'
        stage.append(note)
      }
      for(const t of [...comparison,...tables]){
        const h=document.createElement('h3'),table=sheetTable(t.headers,t.rows)
        h.textContent=t.name;stage.append(h,table)
        if(t.name===surveyCheckTitle){
          t.rows.forEach(([rooms,element,instruction],i)=>{
            if(element.endsWith(' · —'))return
            const cell=table.tBodies[0].rows[i].cells[1]
            const link=action(element,()=>{
              surveyTarget={element,instruction}
              sheet='layout';get('[data-sheet]').value=sheet
              render()
              report(element+' · '+instruction)
              stage.querySelector('svg').focus()
            },cell)
            link.setAttribute('aria-label','Показать на плане '+element+' · '+rooms)
            cell.replaceChildren(link)
          })
        }
      }
      return
    }
    if(sheet==='3d'){ drawSheet3D(stage,source(),roomId,!archive,id=>{roomId=id;selected='';get('[data-sheet-room]').value=id},diagnostics);return }
    if(sheet==='elevation'){ drawElevations(stage,source(),room());return }
    const svg=plannerSvg(stage,'svg',{class:'work-board','aria-label':sheetNames[sheet]})
    const showConflicts=['layout','furniture','water'].includes(sheet)
    drawWorkSheet(svg,source(),reference(),sheet,{room:roomId,selected,surveyMark:surveyTarget?.element.split(' · ')[0],showConflicts,collisionPairs:diagnostics.collisions,boundaryIssues:diagnostics.boundary})
    if(sheet==='layout' && surveyTarget){
      svg.setAttribute('tabindex','-1')
      svg.setAttribute('aria-label',sheetNames[sheet]+' · '+surveyTarget.element+' · '+surveyTarget.instruction)
      const element=surveyTarget.element
      action('К списку обмеров',()=>{
        surveyTarget=null
        sheet='quantities';get('[data-sheet]').value=sheet
        report('');render()
        Array.from(stage.querySelectorAll('td button')).find(button=>button.textContent===element)?.focus()
      },stage)
    }
    if(sheet==='survey'||sheet==='layout'){
      const note=document.createElement('p')
      note.textContent=drawingLegend(svg,sheet==='survey'?reference():source())
      stage.append(note)
    }
    if(sheet==='removal'||sheet==='build'){
      const note=document.createElement('p');note.textContent=sheet==='removal'?'Красный пунктир — стены исходного плана, которые убираются или меняются.':'Зелёный — новые стены и новое положение изменённых стен.'
      stage.append(note)
    }
    if(sheet==='finish'){
      if(!archive) finishFields(svg)
      const rows=materialLines(source()).filter(m=>m.room===roomId)
      if(rows.length)stage.append(sheetTable(['Поверхность','Материал','Объём','Ед. объёма','Ед. материала','Упаковок','Сумма, ₽'],rows.map(m=>[sheetSurfaces[m.surface],m.name,m.issue?'Требуется привязка':m.qty,materialBasisUnit(m.surface),materialUnit(m)||'Не задана',m.packs,m.sum])))
    }
    if(!sheetCatalog[sheet])return
    const items=(source().fixtures||[]).filter(v=>v.sheet===sheet)
    const put=archive?null:fields()
    svg.onclick=(e)=>{
      if(archive)return
      try{
        if(placing)put(new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()))
        else{const hit=e.target.closest('[data-fixture]');if(hit){selected=hit.dataset.fixture;roomId=items.find(v=>v.id===selected).room;render()}}
      }catch(err){report(err.message)}
    }
    for(const item of items){
      const {issue}=sheetFixturePlacement(source(),item)
      const position=issue?'требуется привязка · '+issue:item.w+' × '+item.d+' м'
      const label=((source().fixtures.indexOf(item))+1)+'. '+item.name+' · '+position+(item.group?' · '+item.group:'')
      if(archive){const row=document.createElement('p');row.textContent=(item.id===selected?'Выбрано: ':'')+label;stage.append(row)}
      else action(label,()=>{selected=item.id;roomId=rooms().some(r=>r.id===item.room)?item.room:roomId;render()},stage)
    }
  }
  selectOptions(get('[data-sheet]'),[...Object.entries(sheetNames),['3d','3D-просмотр']],sheet)
  get('[data-sheet]').onchange=e=>{sheet=e.target.value;selected='';surveyTarget=null;report('');render()}
  get('[data-sheet-room]').onchange=e=>{roomId=e.target.value;selected='';render()}
  get('[data-archive]').onchange=e=>{archive=archives.find(a=>a.id===e.target.value)||null;comparisonId='';selected='';surveyTarget=null;report('');render()}
  get('[data-issue]').onclick=()=>{
    try {
      plannerCheckOpenings(plan.rooms,plan.openings,plan)
      plannerCheckRoomOverlap(plan)
    }
    catch(error) { return report(error.message) }
    const version=archives.length+1
    archives.push({id:uid(),title:'Ревизия '+version+' · '+variantName,date:new Date().toISOString(),
      plan:compactSheetPlan(plan),base:compactSheetPlan(base),workRows:structuredClone(workRows()),rateVersion:rateVersion(),
      requestScope:issuedRequestScope({...p,apartmentPlan:plan})})
    archive=archives.at(-1);render()
    const issues=sheetPlacementIssues(plan).length
    report((issues?'В ревизии есть позиции без привязки — '+issues+'. ':'Ревизия подготовлена. ')+
      'Нажмите «Сохранить листы», чтобы оставить её в проекте.')
  }
  get('[data-xlsx]').onclick=()=>{
    const rows=workRows()
    downloadSheetWorkbook([...comparisonTables(rows),...workDataTables(source(),rows,rateVersion())],
      p.name+' — '+(archive?.title||variantName))
  }
  const options=get('[data-album-options]')
  let pickerSource
  function refreshElevationPicker(){
    const groups=options.querySelector('[data-elevation-groups]')
    if(!groups || pickerSource===source())return
    pickerSource=source()
    groups.replaceChildren()
    const numbers=new Map([...wallInventory(source()).keys()].map((key,i)=>[key,i+1]))
    for(const r of rooms()){
      const field=document.createElement('fieldset'),legend=document.createElement('legend'),label=document.createElement('label')
      const roomCheck=document.createElement('input')
      roomCheck.type='checkbox';roomCheck.checked=true
      label.append(roomCheck,document.createTextNode(r.name));legend.append(label);field.append(legend)
      r.points.forEach((a,i)=>{
        const key=plannerWallKey(a,r.points[(i+1)%r.points.length])
        const wallLabel=document.createElement('label'),check=document.createElement('input')
        check.type='checkbox';check.name='album-wall';check.dataset.elevationRoom=r.id;check.value=key;check.checked=true
        wallLabel.append(check,document.createTextNode('С'+numbers.get(key)));field.append(wallLabel)
      })
      const checks=[...field.querySelectorAll('[name=album-wall]')]
      field.onchange=e=>{
        if(e.target===roomCheck)checks.forEach(c=>{c.checked=roomCheck.checked})
        const count=checks.filter(c=>c.checked).length
        roomCheck.checked=count===checks.length;roomCheck.indeterminate=count>0 && count<checks.length
      }
      groups.append(field)
    }
  }
  get('[data-album]').onclick=()=>{
    options.hidden=!options.hidden
    if(options.childElementCount)return
    for(const [key,name] of Object.entries(sheetNames)){
      const label=document.createElement('label'),check=document.createElement('input')
      check.type='checkbox';check.name='album-page';check.value=key;check.checked=true
      label.append(check,document.createTextNode(name));options.append(label)
    }
    const details=document.createElement('details'),summary=document.createElement('summary'),groups=document.createElement('div')
    summary.textContent='Помещения и стены для развёрток';groups.dataset.elevationGroups=''
    details.append(summary,groups);options.append(details)
    refreshElevationPicker()
    const elevationPage=options.querySelector('[value=elevation]')
    elevationPage.onchange=()=>{details.hidden=!elevationPage.checked}
    const scaleLabel=document.createElement('label')
    scaleLabel.textContent='Масштаб планов на A4'
    const scale=document.createElement('select')
    scale.dataset.printScale=''
    for(const n of [0,25,50,100,200])scale.add(new Option(n?'1:'+n:'Подогнать под лист',String(n)))
    scaleLabel.append(scale);options.append(scaleLabel)
    const error=document.createElement('p');error.setAttribute('role','alert')
    action('Открыть печатный альбом',()=>{
      error.textContent=''
      const list=[...options.querySelectorAll('[name=album-page]:checked')].map(c=>c.value)
      if(!list.length){error.textContent='Выберите хотя бы один лист.';return}
      const elevations=new Map()
      for(const c of groups.querySelectorAll('[name=album-wall]:checked')){
        const roomId=c.dataset.elevationRoom
        if(!elevations.has(roomId))elevations.set(roomId,new Set())
        elevations.get(roomId).add(c.value)
      }
      if(list.includes('elevation')&&!elevations.size){error.textContent='Выберите хотя бы одну стену для развёрток.';details.open=true;return}
      const rows=workRows()
      try{printSheetAlbum(p.name,archive?.title||variantName+' · Черновик',archive?.date||new Date().toISOString(),
        source(),reference(),rows,list,Number(scale.value),elevations,comparisonTables(rows),rateVersion())}
      catch(e){error.textContent=e.message}
    },options)
    options.append(error)
  }
  render()
}
document.addEventListener('click',e=>{if(e.target.closest('[data-work-sheets]'))openWorkSheets()})

// One diagnostic panel for all working sheets. Navigation passes only a
// validated identity and destination; it never edits the plan.
function layoutDiagnosticTarget(plan,sheet,id,roomId,archive=false){
  const collection=sheet==='finish'?plan.materials:plan.fixtures
  if(sheet!=='finish'&&!Object.hasOwn(sheetCatalog,sheet))return null
  const item=(collection||[]).find(v=>v.id===id&&(sheet==='finish'||v.sheet===sheet))
  if(!item||!plan.rooms.some(r=>r.closed&&r.id===roomId)||archive&&item.room!==roomId)return null
  return {sheet,id,room:roomId,label:item.name}
}
function renderLayoutDiagnostics(region,plan,data,archive,onNavigate,open=false){
  region.replaceChildren()
  const details=document.createElement('details'),summary=document.createElement('summary')
  details.open=open
  const total=data.placement.length+data.collisions.length+data.boundary.length+data.doors.length
  summary.textContent='Диагностика планировки · '+total
  details.append(summary)
  const mode=document.createElement('p')
  mode.textContent=archive?'Архивная ревизия: только просмотр.':'Черновик: выберите предмет, чтобы исправить его свойства или положение.'
  details.append(mode)
  const counts=document.createElement('p')
  counts.textContent=total?'Количество замечаний по категориям; один предмет может встречаться несколько раз.':'Проверяемых замечаний не найдено.'
  details.append(counts)
  const rooms=plan.rooms.filter(r=>r.closed)
  const fixtures=new Map((plan.fixtures||[]).map(item=>[item.id,item]))
  function button(parent,label,sheet,id,roomId){
    const el=document.createElement('button');el.type='button';el.className='button';el.textContent=label
    el.onclick=()=>{
      const target=layoutDiagnosticTarget(plan,sheet,id,typeof roomId==='function'?roomId():roomId,archive)
      if(target)onNavigate(target)
    }
    parent.append(el);return el
  }
  function fixtureLink(row,id,label){
    const item=fixtures.get(id)
    if(item&&rooms.some(r=>r.id===item.room))
      button(row,(archive?'Просмотр: ':'Исправить: ')+label,item.sheet,id,item.room)
  }
  if(data.placement.length){
    const placement=document.createElement('details'),heading=document.createElement('summary'),list=document.createElement('ul')
    placement.open=true;heading.textContent='Требуется привязка · '+data.placement.length
    placement.append(heading,list)
    for(const entry of data.placement){
      const row=document.createElement('li')
      const label=[sheetNames[entry.sheet],entry.roomName,entry.label,entry.issue].join(' · ')
      if(rooms.some(r=>r.id===entry.room)){
        button(row,label,entry.sheet,entry.id,entry.room)
      }else{
        const description=document.createElement('p');description.textContent=label;row.append(description)
        if(!archive&&rooms.length){
          const picker=document.createElement('label'),destination=document.createElement('select')
          picker.textContent='Перенести в помещение'
          destination.add(new Option('Выберите помещение',''))
          for(const room of rooms)destination.add(new Option(room.name,room.id))
          picker.append(destination);row.append(picker)
          const move=button(row,'Открыть для переноса',entry.sheet,entry.id,()=>destination.value)
          move.disabled=true;destination.onchange=()=>{move.disabled=!destination.value}
        }
      }
      list.append(row)
    }
    details.append(placement)
  }
  renderFixtureCollisionList(details,plan,data.collisions,fixtureLink)
  renderFixtureBoundaryList(details,plan,data.boundary,fixtureLink)
  const doors=document.createElement('section'),heading=document.createElement('h3')
  doors.setAttribute('aria-label','Заблокированные двери')
  heading.textContent='Заблокированные двери: '+data.doors.length;doors.append(heading)
  if(data.doors.length){
    const list=document.createElement('ul')
    for(const issue of data.doors){
      const row=document.createElement('li')
      row.textContent='П'+issue.number+' · '+issue.rooms.join(' / ')+' · мешает '+issue.fixture.name
      fixtureLink(row,issue.fixture.id,issue.fixture.name);list.append(row)
    }
    doors.append(list)
  }
  details.append(doors);region.append(details)
}
