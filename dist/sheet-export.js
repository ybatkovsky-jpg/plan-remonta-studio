function workbookBytes(tables) {
  const encode = s => new TextEncoder().encode(s)
  const xml = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const rels=links=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+links.map(([kind,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+kind+'" Target="'+path+'"/>').join('')+'</Relationships>'
  const sheets=tables.map((_,i)=>'worksheets/sheet'+(i+1)+'.xml')
  const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const files={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/>'+sheets.map(s=>'<Override PartName="/xl/'+s+'" ContentType="'+mime+'worksheet+xml"/>').join('')+'</Types>',
    '_rels/.rels':rels([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+tables.map((t,i)=>'<sheet name="'+xml(t.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':rels(sheets.map(s=>['worksheet',s]))
  }
  tables.forEach((t,i)=>{
    const rows=[t.headers,...t.rows].map((r,n)=>'<row r="'+(n+1)+'">'+r.map((v,j)=>{
      const ref=String.fromCharCode(65+j)+(n+1)
      if(v==null)return '<c r="'+ref+'"/>'
      return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>'
    }).join('')+'</row>').join('')
    files['xl/'+sheets[i]]='<worksheet xmlns="'+ns+'"><cols><col min="1" max="'+t.headers.length+'" width="25" customWidth="1"/></cols><sheetData>'+rows+'</sheetData></worksheet>'
  })
  // ZIP stored entries, little-endian fields per the ZIP file format.
  const word=(v,n)=>Array.from({length:n},(_,i)=>(v>>>(8*i))&255)
  const chunks=[],central=[]
  let offset=0
  for(const [path,value] of Object.entries(files)){
    const name=encode(path),data=encode(value)
    let crc=-1
    for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
    const common=[20,0,0,8,0,0,0,0,33,0,...word(~crc,4),...word(data.length,4),...word(data.length,4),...word(name.length,2),0,0]
    const header=Uint8Array.from([80,75,3,4,...common,...name])
    chunks.push(header,data)
    central.push(Uint8Array.from([80,75,1,2,20,0,...common,0,0,0,0,0,0,0,0,0,0,...word(offset,4),...name]))
    offset+=header.length+data.length
  }
  const size=central.reduce((n,a)=>n+a.length,0)
  return new Blob([...chunks,...central,Uint8Array.from([80,75,5,6,0,0,0,0,...word(central.length,2),...word(central.length,2),...word(size,4),...word(offset,4),0,0])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
function downloadSheetWorkbook(tables,title){
  const link=document.createElement('a')
  link.download=title+'.xlsx'; link.href=URL.createObjectURL(workbookBytes(tables))
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
function printSheetAlbum(name,rev,date,plan,base,workRows,list,scale=0,elevations=null,comparison=[],rateVersion){
  const drawings=new Map()
  for(const id of list){
    if(id==='quantities'||id==='elevation')continue
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    drawWorkSheet(svg,plan,base,id)
    if(scale && svg.hasAttribute('viewBox')){
      const bounds=svg.viewBox.baseVal
      const width=bounds.width*1000/scale,height=bounds.height*1000/scale
      // A4 landscape, 12 mm margins and space for the heading and scale caption.
      if(width>272 || height>140){
        throw Error('Лист «'+sheetNames[id]+'» в масштабе 1:'+scale+' занимает '+Math.ceil(width)+' × '+Math.ceil(height)+' мм. Для чертежа доступны 272 × 140 мм. Выберите более мелкий масштаб или подгонку.')
      }
      svg.style.width=width+'mm'
      svg.style.height=height+'mm'
      svg.style.margin='0 auto'
    }
    drawings.set(id,svg)
  }
  const tab=window.open('','_blank')
  if(!tab)throw Error('Разрешите открытие окна для печати альбома.')
  tab.opener=null
  const doc=tab.document
  doc.documentElement.lang='ru';doc.title=name+' — '+rev
  const add=(parent,tag,text)=>{const el=doc.createElement(tag);el.textContent=text;parent.append(el);return el}
  add(doc.head,'style',`
    @page{size:A4 landscape;margin:12mm;@bottom-right{content:"Стр. " counter(page) " / " counter(pages);font:9pt Arial;color:#526357}}
    body{font:14px Arial,sans-serif;color:#233f36;margin:1rem}
    section{break-before:page}section:first-of-type{break-before:auto}
    h1{font-size:30px}h2,h3{break-after:avoid}
    svg{display:block;width:100%;height:140mm}
    table{border-collapse:collapse;font-size:12px;width:100%;margin-bottom:1em}
    td,th{border:1px solid #aaa;padding:4px}thead,tr,figure{break-inside:avoid}
    figure svg{height:65mm}figure{margin:8px}button{padding:.75em}
    @media print{body{margin:0}button{display:none}section:has(>svg) p{margin:1.5mm 0;font-size:10pt}section:has(>svg) h2{margin:2mm 0}}
  `)
  const print=add(doc.body,'button','Печать / Сохранить PDF');print.onclick=()=>tab.print()
  const cover=add(doc.body,'section','')
  add(cover,'h1',name);add(cover,'p',rev+' · '+new Date(date).toLocaleDateString('ru-RU'))
  add(cover,'h2','Состав альбома')
  list.forEach((id,i)=>add(cover,'p','Лист '+(i+1)+' · '+sheetNames[id]))
  const fieldChecks=[]
  const hasQuantities=list.includes('quantities')
  if(list.includes('survey')){
    const sameGeometry=base===plan || ['rooms','openings','wallWidths','wallSides'].every(key=>
      JSON.stringify(base[key])===JSON.stringify(plan[key]))
    if(!hasQuantities || !sameGeometry)fieldChecks.push(['survey',surveyCheckTable(base)])
  }
  if(list.includes('layout') && !hasQuantities)fieldChecks.push(['layout',surveyCheckTable(plan)])
  const supplements=fieldChecks.filter(([,table])=>table.rows.length)
  const checkHeading=(id,table)=>sheetNames[id]+' · '+table.name
  for(const [id,table] of supplements)add(cover,'p','Дополнение · '+checkHeading(id,table))
  const currentScale=plannerScaleText(plannerSourceScale(plan))
  const originalScale=list.includes('survey')?plannerScaleText(plannerSourceScale(base)):''
  if(originalScale && originalScale!==currentScale)add(cover,'p','Масштаб подложки исходного плана. '+originalScale)
  if(currentScale)add(cover,'p','Масштаб подложки этой ревизии. '+currentScale)
  const issues=sheetPlacementIssues(plan)
  if(issues.length){
    add(cover,'p','В этой ревизии есть позиции без привязки — '+issues.length+'. См. раздел «Проверка привязок».')
    const review=add(doc.body,'section','')
    add(review,'h2','Проверка привязок')
    add(review,'p','Перед монтажом уточните положение этих позиций. Лист указан для поиска в редакторе.')
    review.append(sheetTable(['Лист','Помещение','Позиция','Что проверить'],
      issues.map(entry=>[sheetNames[entry.sheet],entry.roomName,entry.label,entry.issue])))
  }
  list.forEach((id,i)=>{
    const page=add(doc.body,'section','')
    add(page,'p',name+' · '+rev+' · Лист '+(i+1)+' из '+list.length)
    add(page,'h2',sheetNames[id])
    if(id==='quantities'){
      for(const t of [...comparison,...workDataTables(plan,workRows,rateVersion)]){add(page,'h3',t.name);page.append(sheetTable(t.headers,t.rows))}
    }else if(id==='elevation'){
      for(const r of plan.rooms.filter(r=>r.closed)){
        if(!elevations || elevations.has(r.id))drawElevations(page,plan,r,elevations?.get(r.id))
      }
      const figures=page.querySelectorAll('figure')
      if(figures.length===1)figures[0].querySelector('svg').style.height='100mm'
    }else{
      const drawing=drawings.get(id)
      page.append(drawing)
      if(!drawing.hasAttribute('viewBox'))add(page,'p','На этом листе пока нет замкнутых помещений.')
      else if(scale)add(page,'p','Масштаб 1:'+scale+' · Печать на A4 в альбомной ориентации при 100 %. Контроль: 1 м на плане = '+(1000/scale)+' мм на бумаге.')
      else add(page,'p','Подгонка под лист · Размеры указаны в метрах.')
      if(id==='survey'||id==='layout')add(page,'p',drawingLegend(drawing,id==='survey'?base:plan))
      if(['removal','build'].includes(id))add(page,'p','С — номер стены. Длины указаны по линиям обводки. Внутренние размеры смотрите на исходном и итоговом планах.')
      if(id==='removal')add(page,'p','Красный пунктир — демонтируемые и изменяемые стены.')
      if(id==='build')add(page,'p','Зелёный цвет — новые и изменённые стены.')
      if(id==='power'||id==='water')add(page,'p','Обозначения: '+fixtureLegendText(id))
      const rows=sheetFixtureRows(plan,id)
      if(rows.length)page.append(sheetTable(['Обозначение','Предмет','Помещение','Высота, м','Группа','Положение'],rows))
    }
  })
  for(const [id,table] of supplements){
    const review=add(doc.body,'section','')
    add(review,'h2',checkHeading(id,table))
    review.append(sheetTable(table.headers,table.rows))
  }
}
