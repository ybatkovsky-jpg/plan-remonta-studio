// Working drawings share the editor's metre coordinates and stable room and wall identifiers.
const sheetNames = {
  survey: 'Исходный план', removal: 'Демонтаж', build: 'Монтаж', layout: 'Итоговый план',
  furniture: 'Мебель', power: 'Электрика и освещение', water: 'Сантехника', finish: 'Отделка',
  elevation: 'Развёртки стен', quantities: 'Ведомость и смета',
}
const plumbingFixtures = [['Раковина', 0.6, 0.45, 0.85], ['Ванна', 1.7, 0.7, 0.6], ['Унитаз', 0.38, 0.68, 0.8],
  ['Душевой поддон', 0.9, 0.9, 0.15]]
const plumbingModels = new Set(plumbingFixtures.map(([name])=>name))
const switchKeys = {'Выключатель':1,'Выключатель двухклавишный':2,'Выключатель трёхклавишный':3}
function switchKeyCount(name){return Object.hasOwn(switchKeys,name)?switchKeys[name]:0}
const sheetCatalog = {
  furniture: [['Диван', 2, 0.9, 0.85], ['Кровать', 1.6, 2, 0.55], ['Стол', 1.2, 0.7, 0.75], ['Шкаф', 1.2, 0.6, 2.2], ['Стул', 0.45, 0.5, 0.85], ['Комод', 0.9, 0.45, 0.85], ['Тумба', 0.5, 0.45, 0.55], ['Кухонный модуль', 0.6, 0.6, 0.9]],
  power: [['Розетка', 0.12, 0.1, 0.3], ...Object.keys(switchKeys).map(name=>[name,0.1,0.1,0.9]), ['Светильник', 0.3, 0.3, 2.5], ['Бра', 0.2, 0.15, 1.8], ['Электровывод', 0.12, 0.12, 0.6]],
  water: [...plumbingFixtures, ['Холодная вода', 0.12, 0.12, 0.5], ['Горячая вода', 0.12, 0.12, 0.5], ['Канализация', 0.16, 0.16, 0.3]],
}
const fixturePointCodes = {Розетка:'Р',Выключатель:'В','Выключатель двухклавишный':'В2к','Выключатель трёхклавишный':'В3к',Светильник:'СВ',Бра:'Б',Электровывод:'ЭВ',
  'Холодная вода':'ХВ','Горячая вода':'ГВ',Канализация:'К'}
function fixtureIsPoint(item){return item.sheet==='power'||item.sheet==='water'&&!plumbingModels.has(item.name)}
function fixtureWallBound(item){return fixtureIsPoint(item)&&item.name!=='Светильник'}
function fixtureDisplayCode(item,index){return fixtureIsPoint(item)?(fixturePointCodes[item.name]||'Т')+(switchKeyCount(item.name)>1?'-':'')+(index+1):index+1}
function fixtureDisplayName(name){
  if(name==='Выключатель')return 'Выключатель одноклавишный'
  return name==='Светильник'?'Светильник потолочный':name==='Бра'?'Бра настенное':name
}
function fixtureLegendText(sheet){
  return (sheetCatalog[sheet]||[]).filter(([name])=>Object.hasOwn(fixturePointCodes,name))
    .map(([name])=>fixturePointCodes[name]+' — '+fixtureDisplayName(name)).join(' · ')
}
// Position symbols on the room side of the actual wall face, independent of
// the saved item's old rotation or the direction in which a wall was traced.
function fixtureDrawingPose(plan,item){
  const point=sheetPosition(plan,item)
  if(!point)return null
  if(!fixtureIsPoint(item))return {point,angle:item.angle,inset:0}
  if(!item.to)return {point,angle:0,inset:0}
  const room=plan.rooms.find(r=>r.id===item.room)
  const key=[item.from,item.to].sort().join('|')
  const index=room.points.findIndex((a,i)=>plannerWallKey(a,room.points[(i+1)%room.points.length])===key)
  const face=plannerRoomFaces(room,plan.wallWidths,plan.wallSides)[index]
  const a=room.points[index],b=room.points[(index+1)%room.points.length],length=length2d(a,b),winding=plannerWinding(room.points)
  const normal={x:-(b.y-a.y)/length*winding,y:(b.x-a.x)/length*winding}
  return {point,angle:Math.atan2(-normal.x,normal.y)*180/Math.PI,
    inset:Math.max(0,(face.start.x-point.x)*normal.x+(face.start.y-point.y)*normal.y)}
}
function drawFixtureGlyph(parent,name,r,color='#243a32'){
  const g=plannerSvg(parent,'g',{fill:'none',stroke:color,'stroke-width':r*.17,'stroke-linecap':'round','stroke-linejoin':'round','data-fixture-glyph':name})
  const circle=(cx,cy,radius,fill='none')=>plannerSvg(g,'circle',{cx,cy,r:radius,fill})
  const path=d=>plannerSvg(g,'path',{d})
  if(name==='Розетка'){
    path(`M${-r} 0 A${r} ${r} 0 0 0 ${r} 0 H${-r} M0 ${r} V${r*1.6}`)
  }else if(switchKeyCount(name)){
    circle(0,0,r*.58,'white')
    const directions=switchKeyCount(name)===1?[45]:switchKeyCount(name)===2?[45,135]:[45,90,135]
    for(const angle of directions){
      const rad=angle*Math.PI/180,dx=Math.cos(rad)*r,dy=Math.sin(rad)*r
      path(`M${dx*.58} ${dy*.58} L${dx*1.6} ${dy*1.6}`)
    }
  }else if(name==='Светильник'||name==='Бра'){
    circle(0,0,r,'white');path(`M${-r*.64} ${-r*.64} L${r*.64} ${r*.64} M${r*.64} ${-r*.64} L${-r*.64} ${r*.64}`)
    if(name==='Бра')path(`M${-r} ${-r*1.25} H${r}`)
  }else if(name==='Электровывод'){
    circle(0,0,r*.72,'white');path(`M0 ${-r*.44} V${r*.44} M${-r*.44} 0 H${r*.44} M0 ${r*.72} V${r*1.45}`)
  }else if(name==='Канализация'){
    circle(0,0,r,'white');circle(0,0,r*.48)
  }else{
    circle(0,0,r*.82,name==='Горячая вода'?'#ffede8':'#e7f2fc')
    path(`M${-r*.45} 0 H${r*.45}${name==='Горячая вода'?` M0 ${-r*.45} V${r*.45}`:''}`)
  }
  return g
}
function drawFixturePoint(group,item,pose,r,code,selected=false){
  const symbol=plannerSvg(group,'g',{'data-fixture-symbol':item.name})
  const y=item.to?pose.inset+r*1.35:0,color=selected?'#a35619':'#263f35'
  if(item.to)plannerSvg(symbol,'path',{d:`M0 0 V${y}`,fill:'none',stroke:color,'stroke-width':r*.11})
  const glyph=plannerSvg(symbol,'g',{transform:`translate(0 ${y})`})
  drawFixtureGlyph(glyph,item.name,r,color)
  const label=plannerSvg(glyph,'text',{x:r*1.5,y:r*.32,'font-size':r*1.2,fill:color,'font-weight':700,
    'paint-order':'stroke',stroke:'white','stroke-width':r*.18,'stroke-linejoin':'round',transform:`rotate(${-pose.angle})`,'data-fixture-code':code})
  label.textContent=code
  return glyph
}
function drawPlumbingOutline(group,item,stroke){
  if(!plumbingModels.has(item.name))return
  const w=item.w,d=item.d,line=Math.min(w,d)*.025
  const attrs={fill:'none',stroke,'stroke-width':line,'pointer-events':'none'}
  if(item.name==='Ванна'){
    plannerSvg(group,'rect',{...attrs,x:-w*.43,y:-d*.36,width:w*.86,height:d*.72,rx:d*.25})
    plannerSvg(group,'circle',{...attrs,cx:-w*.3,cy:0,r:d*.045})
  }else if(item.name==='Душевой поддон'){
    plannerSvg(group,'rect',{...attrs,x:-w*.44,y:-d*.44,width:w*.88,height:d*.88,rx:Math.min(w,d)*.08})
    plannerSvg(group,'circle',{...attrs,cx:w*.23,cy:d*.23,r:Math.min(w,d)*.045})
  }else if(item.name==='Раковина'){
    plannerSvg(group,'ellipse',{...attrs,cx:0,cy:d*.04,rx:w*.36,ry:d*.32})
    plannerSvg(group,'circle',{...attrs,cx:0,cy:d*.04,r:Math.min(w,d)*.04})
  }else{
    plannerSvg(group,'rect',{...attrs,x:-w*.42,y:-d*.43,width:w*.84,height:d*.24,rx:w*.06})
    plannerSvg(group,'ellipse',{...attrs,cx:0,cy:d*.1,rx:w*.4,ry:d*.34})
  }
}
const sheetSurfaces = { floor: 'Пол', walls: 'Стены', ceiling: 'Потолок', baseboard: 'Плинтус', threshold:'Порог' }
const finishPresets = [
  ['floor','Плитка','м²'], ['floor','Ламинат','м²'], ['floor','Линолеум','м²'],
  ['walls','Обои','м²'], ['walls','Плитка','м²'], ['walls','Краска','л'],
  ['ceiling','Краска','л'], ['ceiling','Потолочное покрытие','м²'],
  ['baseboard','Плинтус','м'], ['threshold','Порог','м'],
]
const materialUnits=['кг','г','л','м³','м²','м','шт.','компл.']
function materialBasisUnit(surface){return ['baseboard','threshold'].includes(surface)?'м':'м²'}
function materialUnit(item){return materialUnits.includes(item?.unit)?item.unit:''}
const roomColorDefaults={floor:'#d5c6a9',walls:'#e4e6dc',ceiling:'#f3f1e9'}
function roomSurfaceColor(room,surface,fallback=roomColorDefaults[surface]){
  const color=room.finishColors?.[surface]
  return typeof color==='string' && /^#[0-9a-f]{6}$/i.test(color)?color:fallback
}
function fixtureWallAxis(wall,face,item){
  const length=length2d(wall.a,wall.b)
  const along=p=>((p.x-wall.a.x)*(wall.b.x-wall.a.x)+(p.y-wall.a.y)*(wall.b.y-wall.a.y))/length
  const start=Math.min(along(face.start),along(face.end))
  const forward=item.from===wall.a.node
  const before=(forward?item.offset:length-item.offset)-start
  function offsetAt(distance){
    const fromStart=start+distance
    if(!Number.isFinite(distance)||distance<0||distance>face.length+1e-8||fromStart< -1e-8||fromStart>length+1e-8)
      throw Error('Центр точки должен находиться на стене между внутренними углами.')
    return Math.max(0,Math.min(length,forward?fromStart:length-fromStart))
  }
  return {before,after:face.length-before,offsetAt,vertical:wall.a.x===wall.b.x}
}
function fixtureRoomCorner(room,faces,item){
  const index=room.points.findIndex(point=>point.node===item.from)
  return index<0?null:{index,code:'У'+(index+1),anchor:room.points[index],point:faces[index].start}
}
function fixtureMountingPositions(plan){
  const walls=new Map([...wallInventory(plan)].map(([key,wall],i)=>[key,{...wall,number:i+1}]))
  const roomFaces=new Map()
  return (item,room,position)=>{
    if(position.issue)return 'Требуется привязка · '+position.issue
    if(!roomFaces.has(room.id))roomFaces.set(room.id,plannerRoomFaces(room,plan.wallWidths,plan.wallSides))
    const faces=roomFaces.get(room.id)
    if(!item.to){
      const {index,code,point}=fixtureRoomCorner(room,faces,item)
      const format=(delta,positive,negative)=>{
        const mm=Math.round(delta*1000)
        return Math.abs(mm)+' мм'+(mm===0?'':mm>0?' '+positive:' '+negative)
      }
      const x=format(position.point.x-point.x,'вправо','влево')
      const y=format(position.point.y-point.y,'вниз','вверх')
      const incomplete=[faces[(index+faces.length-1)%faces.length],faces[index]].some(f=>!plan.wallWidths?.[f.key])
      return code+' · от внутреннего угла на плане до центра: '+x+', '+y+
        (incomplete?' (для незаданной толщины принято 0 мм)':'')
    }
    const key=[item.from,item.to].sort().join('|')
    const index=faces.findIndex(f=>f.key===key),face=faces[index],wall=walls.get(key)
    const {before,after,vertical}=fixtureWallAxis(wall,face,item)
    const prefix='С'+wall.number+' · '
    const incomplete=[faces[(index+faces.length-1)%faces.length],face,faces[(index+1)%faces.length]]
      .some(f=>!plan.wallWidths?.[f.key])
    return prefix+'до центра вдоль стены: '+Math.round(Math.max(0,before)*1000)+' мм от '+(vertical?'верхнего':'левого')+
      ' и '+Math.round(Math.max(0,after)*1000)+' мм от '+(vertical?'нижнего':'правого')+
      ' внутреннего угла на плане'+(incomplete?' (для незаданной толщины принято 0 мм)':'')
  }
}
function sheetFixtureRows(plan,id){
  const entries=(plan.fixtures||[]).map((item,index)=>({item,index})).filter(({item})=>item.sheet===id)
  if(!entries.length)return []
  const mountingPosition=fixtureMountingPositions(plan)
  return entries.map(({item,index})=>{
    const room=plan.rooms.find(r=>r.id===item.room)
    return [fixtureDisplayCode(item,index),fixtureDisplayName(item.name),room?.name||'—',item.height,item.group,mountingPosition(item,room,sheetFixturePlacement(plan,item))]
  })
}
function wallInventory(plan) {
  const walls = new Map()
  for (const room of plan.rooms.filter((r) => r.closed)) {
    room.points.forEach((start, index) => {
      const end = room.points[(index + 1) % room.points.length]
      const key = plannerWallKey(start, end)
      if (walls.has(key)) return
      const [a, b] = (start.x < end.x || start.x === end.x && start.y < end.y) ? [start, end] : [end, start]
      const width = (plan.wallWidths?.[key] || 0) / 1000
      walls.set(key, { key, a, b, width, offset: wallCenterOffset(a, b, width, plan.wallSides) })
    })
  }
  return walls
}
function sameSheetWall(a, b) {
  return b && a.a.x === b.a.x && a.a.y === b.a.y && a.b.x === b.b.x && a.b.y === b.b.y && a.width === b.width && a.offset === b.offset
}
// A junction can split one physical wall into several drawing segments.
function comparisonSegments(wall, comparison) {
  if (sameSheetWall(wall, comparison.get(wall.key))) return [wall]
  const { a, b } = wall
  const length = length2d(a, b)
  const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
  const along = p => (p.x - a.x) * dx + (p.y - a.y) * dy
  const across = p => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx)
  const epsilon = 1e-7
  const matches = []
  for (const other of comparison.values()) {
    if (other.width !== wall.width || other.offset !== wall.offset || across(other.a) > epsilon || across(other.b) > epsilon) continue
    const first = along(other.a), last = along(other.b)
    const left = Math.max(0, Math.min(first, last)), right = Math.min(length, Math.max(first, last))
    if (right - left > epsilon) matches.push([left, right])
  }
  const point = d => ({ x: a.x + dx * d, y: a.y + dy * d })
  const pieces = []
  let cursor = 0
  for (const [left, right] of matches.sort((u, v) => u[0] - v[0])) {
    if (right <= cursor) continue
    if (left > cursor + epsilon) pieces.push({ a: point(cursor), b: point(left), changed: true })
    pieces.push({ a: point(Math.max(left, cursor)), b: point(right) })
    cursor = right
  }
  if (cursor < length - epsilon) pieces.push({ a: point(cursor), b, changed: true })
  return pieces
}
function sheetPointInside(point, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
function sheetFixturePlacement(plan,item) {
  const room = plan.rooms.find(r=>r.id===item.room && r.closed)
  if (!room) return {issue:'помещение удалено или контур открыт'}
  const a = room.points.find(p=>p.node===item.from)
  if (!a) return {issue:'потеряна опорная точка'}
  if (item.height > room.height) return {issue:'отметка выше потолка'}
  if (!item.to) {
    const point = {x:a.x+item.dx,y:a.y+item.dy}
    const inside = plannerInsidePoints(room,plan.wallWidths,plan.wallSides)
    return sheetPointInside(point,inside) ? {point} : {issue:'центр за внутренним контуром помещения'}
  }
  const b = room.points.find(p=>p.node===item.to)
  if (!b || !plannerSharesWall(room,a,b)) return {issue:'потеряна стена'}
  const length = length2d(a,b)
  if (item.offset > length+1e-8 || item.offset < 0) return {issue:'отступ за пределами стены'}
  const face = plannerRoomFaces(room,plan.wallWidths,plan.wallSides).find(f=>f.key===plannerWallKey(a,b))
  const {start,end} = plannerFaceInterval(face,a,b)
  if (item.offset < start-1e-8 || item.offset > end+1e-8) return {issue:'точка за внутренним углом'}
  return {point:{x:a.x+(b.x-a.x)*item.offset/length,y:a.y+(b.y-a.y)*item.offset/length}}
}
function sheetPosition(plan,item) {
  return sheetFixturePlacement(plan,item).point || null
}
// All currently rendered furniture and plumbing models stand on the floor.
// Positive overlap of rotated footprints is a conservative layout warning,
// not mesh-level collision or a clearance/ergonomics calculation.
function sheetFixtureCollisions(plan){
  const groups=new Map()
  for(const [index,item] of (plan.fixtures||[]).entries()){
    if(item.sheet!=='furniture'&&!(item.sheet==='water'&&plumbingModels.has(item.name)))continue
    if(![item.w,item.d,item.height,item.angle].every(Number.isFinite)||item.w<=0||item.d<=0||item.height<=0)continue
    const center=sheetPosition(plan,item)
    if(!center||![center.x,center.y].every(Number.isFinite))continue
    const rad=item.angle*Math.PI/180,u={x:Math.cos(rad),y:Math.sin(rad)},v={x:-u.y,y:u.x}
    const hw=item.w/2,hd=item.d/2,extent=Math.abs(u.x)*hw+Math.abs(v.x)*hd
    const box={item,index,center,u,v,hw,hd,minX:center.x-extent,maxX:center.x+extent}
    if(!groups.has(item.room))groups.set(item.room,[])
    groups.get(item.room).push(box)
  }
  const dot=(a,b)=>a.x*b.x+a.y*b.y
  const radius=(b,axis)=>Math.abs(dot(b.u,axis))*b.hw+Math.abs(dot(b.v,axis))*b.hd
  const pairs=[]
  for(const [room,boxes] of groups){
    boxes.sort((a,b)=>a.minX-b.minX||a.index-b.index)
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
      const a=boxes[i],b=boxes[j]
      if(b.minX>=a.maxX-1e-8)break
      const delta={x:b.center.x-a.center.x,y:b.center.y-a.center.y}
      if(![a.u,a.v,b.u,b.v].every(axis=>radius(a,axis)+radius(b,axis)-Math.abs(dot(delta,axis))>1e-8))continue
      const [first,second]=a.index<b.index?[a,b]:[b,a]
      pairs.push({room,a:first.item.id,b:second.item.id,aIndex:first.index+1,bIndex:second.index+1,
        aName:first.item.name,bName:second.item.name})
    }
  }
  return pairs.sort((a,b)=>a.aIndex-b.aIndex||a.bIndex-b.bIndex)
}
function sheetCollisionIds(pairs){
  return new Set(pairs.flatMap(pair=>[pair.a,pair.b]))
}
function renderFixtureCollisionList(parent,plan,pairs,openFixture=null){
  const section=document.createElement('section')
  section.setAttribute('aria-label','Пересечения габаритов мебели и сантехники')
  const heading=document.createElement('h3')
  heading.textContent='Пересечения габаритов по объекту: '+pairs.length
  const note=document.createElement('p')
  note.textContent='Красный контур — пересечение предметов; оранжевый имеет приоритет при выходе за границы. Пунктир — предмет с другого листа или обзорный контур. Проверка по габаритам, без учёта свободного места под мебелью.'
  section.append(heading,note)
  if(pairs.length){
    const names=new Map(plan.rooms.map(r=>[r.id,r.name]))
    const list=document.createElement('ul')
    for(const pair of pairs){
      const row=document.createElement('li')
      row.textContent=(names.get(pair.room)||'Помещение')+' · №'+pair.aIndex+' '+pair.aName+' ↔ №'+pair.bIndex+' '+pair.bName
      if(openFixture){openFixture(row,pair.a,'№'+pair.aIndex+' '+pair.aName);openFixture(row,pair.b,'№'+pair.bIndex+' '+pair.bName)}
      list.append(row)
    }
    section.append(list)
  }
  parent.append(section)
}
// A footprint is inside a simple room if its centre is inside and no room
// boundary penetrates the open rectangle. Transform the wall edges into the
// fixture's coordinates and clip against its interior, not just its corners.
// Tangency is allowed, including collinear contact with an inner wall face.
function sheetFootprintInside(ring,center,item){
  if(!sheetPointInside(center,ring))return false
  const rad=item.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad)
  const local=ring.map(p=>{
    const x=p.x-center.x,y=p.y-center.y
    return [x*cos+y*sin,-x*sin+y*cos]
  })
  const limits=[item.w/2-1e-8,item.d/2-1e-8]
  if(limits.some(n=>n<=0))return true
  return !local.some((a,i)=>{
    const b=local[(i+1)%local.length]
    let low=0,high=1
    for(let axis=0;axis<2;axis++){
      const delta=b[axis]-a[axis],limit=limits[axis]
      if(Math.abs(delta)<1e-12){if(Math.abs(a[axis])>=limit)return false;continue}
      const first=(-limit-a[axis])/delta,last=(limit-a[axis])/delta
      low=Math.max(low,Math.min(first,last));high=Math.min(high,Math.max(first,last))
      if(low>=high)return false
    }
    return low<high
  })
}
function sheetFixtureBoundaryIssues(plan){
  const rooms=new Map(plan.rooms.filter(r=>r.closed).map(r=>[r.id,r])),rings=new Map(),issues=[]
  for(const [index,item] of (plan.fixtures||[]).entries()){
    if(item.sheet!=='furniture'&&!(item.sheet==='water'&&plumbingModels.has(item.name)))continue
    if(![item.w,item.d,item.height,item.angle].every(Number.isFinite)||item.w<=0||item.d<=0||item.height<=0)continue
    const room=rooms.get(item.room)
    if(!room)continue
    const placement=sheetFixturePlacement(plan,item)
    let center=placement.point
    // A known centre outside its room is already a placement issue; include
    // it in this report as well, without making it a valid 3D placement.
    if(!center&&placement.issue==='центр за внутренним контуром помещения'){
      const origin=room.points.find(p=>p.node===item.from)
      if(origin)center={x:origin.x+item.dx,y:origin.y+item.dy}
    }
    if(!center||![center.x,center.y].every(Number.isFinite))continue
    if(!rings.has(room.id))rings.set(room.id,plannerInsidePoints(room,plan.wallWidths,plan.wallSides))
    if(!sheetFootprintInside(rings.get(room.id),center,item))
      issues.push({id:item.id,room:room.id,index:index+1,name:item.name,center,unplaced:!placement.point})
  }
  return issues
}
function renderFixtureBoundaryList(parent,plan,issues,openFixture=null){
  const section=document.createElement('section')
  section.setAttribute('aria-label','Выход габаритов за границы помещения')
  const heading=document.createElement('h3')
  heading.textContent='Выход за границы помещения: '+issues.length
  const note=document.createElement('p')
  note.textContent='Оранжевый контур — выход габаритов за внутренние грани стен; касание разрешено. Предмет с центром вне комнаты показан на 2D как пунктир и не строится в 3D.'
  section.append(heading,note)
  if(issues.length){
    const names=new Map(plan.rooms.map(r=>[r.id,r.name])),list=document.createElement('ul')
    for(const issue of issues){
      const row=document.createElement('li')
      row.textContent=(names.get(issue.room)||'Помещение')+' · №'+issue.index+' '+issue.name+(issue.unplaced?' · центр вне помещения':' · габариты за внутренней гранью')
      if(openFixture)openFixture(row,issue.id,'№'+issue.index+' '+issue.name)
      list.append(row)
    }
    section.append(list)
  }
  parent.append(section)
}
function locateSheetItem(room, point, wallBound) {
  if (!wallBound) {
    if (!sheetPointInside(point, room.points)) throw Error('Выберите место внутри выбранной комнаты.')
    const a = room.points[0]
    return { room: room.id, from: a.node, to: null, dx: point.x - a.x, dy: point.y - a.y }
  }
  let best
  room.points.forEach((a, i) => {
    const b = room.points[(i + 1) % room.points.length]
    const len = length2d(a, b)
    const offset = Math.max(0, Math.min(len, ((point.x-a.x)*(b.x-a.x)+(point.y-a.y)*(b.y-a.y))/len))
    const distance = Math.hypot(point.x-a.x-(b.x-a.x)*offset/len, point.y-a.y-(b.y-a.y)*offset/len)
    if (!best || distance < best.distance) best = { distance, room: room.id, from: a.node, to: b.node, offset: rnd(offset) }
  })
  if (!best || best.distance > 0.5) throw Error('Щёлкните рядом со стеной выбранной комнаты.')
  const { distance, ...anchor } = best
  return anchor
}
// Pick the room under the pointer. Wall-bound points snap to the nearest
// interior wall face, retaining the existing wall-relative storage format.
function locateFixtureOnPlan(plan, point, wallBound, preferredRoom) {
  const rooms = plan.rooms.filter(room => room.closed)
  const containing = rooms.find(room => sheetPointInside(point, plannerInsidePoints(room, plan.wallWidths, plan.wallSides)))
  if (!wallBound) {
    if (!containing) throw Error('Выберите место внутри помещения.')
    return locateSheetItem(containing, point, false)
  }
  const candidates = containing ? [containing] : rooms
  let best
  for (const room of candidates) {
    const faces = plannerRoomFaces(room, plan.wallWidths, plan.wallSides)
    room.points.forEach((a, index) => {
      const b = room.points[(index + 1) % room.points.length]
      const face = faces[index]
      const {start, end} = plannerFaceInterval(face, a, b)
      const length = length2d(a, b)
      const dx = (b.x-a.x)/length, dy = (b.y-a.y)/length
      const lower=Math.max(0,start),upper=Math.min(length,end)
      if(lower>upper)return
      const offset = Math.max(lower, Math.min(upper, (point.x-a.x)*dx+(point.y-a.y)*dy))
      const distance = Math.hypot(point.x-face.start.x-(offset-start)*dx, point.y-face.start.y-(offset-start)*dy)
      if (!best || distance < best.distance-1e-8 || Math.abs(distance-best.distance)<1e-8 && room.id===preferredRoom) {
        best = {distance, room:room.id, from:a.node, to:b.node, offset}
      }
    })
  }
  if (!best || best.distance > .5) throw Error('Щёлкните рядом со стеной нужного помещения.')
  const {distance, ...anchor} = best
  return anchor
}
function sheetMetrics(plan, room) {
  const openings = plan.openings.filter((o) => plannerSharesWall(room, {node:o.from}, {node:o.to}))
    .map((o) => ({ kind:o.kind, w:o.w, h:o.h, count:1 }))
  return measuredRoom({ ...room, mode:'polygon', points:plannerInsidePoints(room, plan.wallWidths, plan.wallSides), openings }).metrics
}
function sheetAreaBox(room, box, widths, sides) {
  const origin=room?.points.find(p=>p.node===box.from)
  if(!origin || !room.closed)return null
  const x=origin.x+box.dx,y=origin.y+box.dy,right=x+box.w,bottom=y+box.d
  const ring=plannerInsidePoints(room,widths,sides)
  const corners=[{x,y},{x:right,y},{x:right,y:bottom},{x,y:bottom}]
  const cross=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)
  const edges=ring.map((a,i)=>[a,ring[(i+1)%ring.length]])
  const inside=p=>sheetPointInside(p,ring)||edges.some(([a,b])=>Math.abs(cross(a,b,p))<1e-8 && (p.x-a.x)*(p.x-b.x)+(p.y-a.y)*(p.y-b.y)<=1e-8)
  if(!corners.every(inside)||!inside({x:(x+right)/2,y:(y+bottom)/2}))return null
  if(ring.some(p=>p.x>x && p.x<right && p.y>y && p.y<bottom))return null
  for(const [a,b] of edges){
    if(corners.some((p,i)=>{
      const q=corners[(i+1)%4]
      return cross(a,b,p)*cross(a,b,q)<-1e-10 && cross(p,q,a)*cross(p,q,b)<-1e-10
    }))return null
  }
  return {x,y,w:box.w,d:box.d}
}
const finishZonePalette = ['#bfd9ca','#eed3aa','#bddae9','#e7c7ce','#d3c9e6','#dce2a8']
function sheetFinishZones(plan,room) {
  const materials=(plan.materials||[]).filter(m=>m.room===room.id && m.areaBox &&
    ['floor','ceiling'].includes(m.surface))
  return materials.flatMap((material,index)=>{
    const box=sheetAreaBox(room,material.areaBox,plan.wallWidths,plan.wallSides)
    return box?[{...box,id:material.id,surface:material.surface,name:material.name,
      color:finishZonePalette[index%finishZonePalette.length]}]:[]
  })
}
function materialLines(plan) {
  return (plan.materials || []).map((m) => {
    const room = plan.rooms.find((r) => r.id === m.room && r.closed)
    let label = room?.name || 'Удалённое помещение'
    const box=m.areaBox && sheetAreaBox(room,m.areaBox,plan.wallWidths,plan.wallSides)
    const door=m.surface==='threshold' && plan.openings.find(o=>o.id===m.opening && o.kind==='door' && room && plannerSharesWall(room,{node:o.from},{node:o.to}))
    let issue
    if (!room) issue='помещение удалено или контур открыт'
    else if (m.areaBox && !box) issue='зона за внутренним контуром помещения'
    else if (m.surface==='threshold' && !door) issue='потерян дверной проём'
    if(door)label+=' · П'+(plan.openings.indexOf(door)+1)
    const qty = issue ? 0 : door ? door.w : box ? rnd(box.w*box.d) : m.zone || sheetMetrics(plan,room)[m.surface]
    const required = qty*m.usage*(1+m.waste/100)
    const packs = Math.ceil(Math.max(0, required/m.pack - 1e-10))
    return { ...m, label:issue?label+' · требуется привязка':label, issue, qty, packs, sum:Math.round(packs*m.price*100)/100,
      required:issue?null:required, purchased:issue?null:packs*m.pack }
  })
}
function sheetPlacementIssues(plan) {
  const roomNames = new Map(plan.rooms.map(room=>[room.id,room.name]))
  const roomName = id => roomNames.get(id) || 'Удалённое помещение'
  const issues = []
  for (const [index,item] of (plan.fixtures||[]).entries()) {
    const {issue}=sheetFixturePlacement(plan,item)
    if(issue)issues.push({sheet:item.sheet,room:item.room,id:item.id,roomName:roomName(item.room),
      label:fixtureDisplayCode(item,index)+'. '+item.name,issue})
  }
  for (const item of materialLines(plan)) {
    if(item.issue)issues.push({sheet:'finish',room:item.room,id:item.id,roomName:roomName(item.room),
      label:item.name,issue:item.issue})
  }
  return issues
}
function faceDimensionLegend(plan) {
  const missing = [...wallInventory(plan).values()].some(wall => !wall.width)
  return 'Размеры по внутренним граням в метрах. С — стена, П — проём.' +
    (missing ? ' Незаданная толщина принята за 0 мм.' : '')
}

// Use both faces of a shared wall. Their lengths can differ at the corners.
function drawFaceDimensions(svg, source, walls, font, roomMarkers) {
  const numbers = new Map([...walls.keys()].map((key, i) => [key, i + 1]))
  const compact = []
  for (const room of source.rooms.filter(r => r.closed)) {
    const side = plannerWinding(room.points)
    const ring = plannerInsidePoints(room, source.wallWidths, source.wallSides)
    const marker = roomMarkers.get(room.id)
    const name = marker ? marker.number + ' ' + room.name : room.name
    const dimensions = []
    for (const face of plannerRoomFaces(room, source.wallWidths, source.wallSides)) {
      const { start, end, length } = face
      const dx = (end.x - start.x) / length, dy = (end.y - start.y) / length
      const number = 'С' + numbers.get(face.key)
      const title = number + ' · ' + rnd(length) + ' м'
      if (marker?.tight) {
        dimensions.push(title)
        continue
      }
      const unit = Math.min(font, length / 5)
      const inset = unit * side * 1.12
      const mid = { x: (start.x + end.x)/2 - dy*inset, y: (start.y + end.y)/2 + dx*inset }
      const small = length < font * 5
      if (small || !sheetPointInside(mid, ring)) compact.push(name + ' · ' + title)
      if (!sheetPointInside(mid, ring)) continue
      const angle = Math.atan2(dy, dx) * 180 / Math.PI
      const group = plannerSvg(svg, 'g', { transform: 'translate(' + start.x + ' ' + start.y + ') rotate(' + angle + ')',
        'data-face-wall': number, 'pointer-events': 'none' })
      const tick = unit * .18
      const path = 'M0 '+inset+'H'+length + [0,length].map(x =>
        ' M'+x+' '+(side*tick)+'V'+(inset+side*tick*2)+' M'+(x-tick)+' '+(inset+tick)+'l'+(2*tick)+' '+(-2*tick)).join('')
      plannerSvg(group, 'path', { d:path, fill:'none', stroke:'#537466', 'stroke-width':unit*.055 })
      const text = plannerSvg(group, 'text', { x:length/2, y:inset, 'text-anchor':'middle','dominant-baseline':'central',
        'font-size':small ? Math.min(font*.63, length*.44) : Math.min(font*.78, length/(title.length*.6+1)),
        'font-family':'Arial, sans-serif',fill:'#173f35','paint-order':'stroke',stroke:'#fff','stroke-width':unit*.24,
        transform:angle > 90 || angle <= -90 ? 'rotate(180 '+length/2+' '+inset+')' : 'rotate(0)' })
      text.textContent = small ? number : title
    }
    if (marker) compact.push(name + ', ' + sheetMetrics(source,room).floor + ' м²' + (dimensions.length ? ' · ' + dimensions.join(', ') : ''))
  }
  return compact
}

function drawingLegend(svg, plan) {
  const short = svg.getAttribute('data-compact-faces')
  return faceDimensionLegend(plan) + (short ? ' ' + short : '')
}

function drawWorkSheet(svg, plan, base, sheet, options = {}) {
  const source = ['survey','removal'].includes(sheet) ? base : plan
  const dimensions = sheet === 'layout' || sheet === 'survey'
  const walls = wallInventory(source)
  const comparison = wallInventory(sheet === 'removal' ? plan : base)
  const coords = [...walls.values()].flatMap((w) => [w.a,w.b])
  svg.replaceChildren()
  if (!coords.length) return
  for (const room of source.rooms.filter(r=>r.closed)) {
    coords.push(...plannerWallCorners(room,source.wallWidths,source.wallSides,true).flat())
  }
  const xs = coords.map((v) => v.x), ys = coords.map((v) => v.y)
  const l = Math.min(...xs), t = Math.min(...ys), w = Math.max(...xs)-l, h = Math.max(...ys)-t
  const margin = Math.max(0.7, Math.max(w,h)*0.12)
  svg.setAttribute('viewBox', [l-margin,t-margin,w+2*margin,h+2*margin].join(' '))
  const font = Math.max(w,h,3)/36
  const surveyMark = sheet === 'layout' ? options.surveyMark : null
  const surveyAccent = '#a34e00'
  const label = (x,y,text,size=font,color='#233f36') => {
    const node=plannerSvg(svg,'text',{x,y,fill:color,'font-size':size,'text-anchor':'middle','paint-order':'stroke',stroke:'white','stroke-width':size*.18,'pointer-events':'none'})
    node.textContent=text
    return node
  }
  const roomMarkers = new Map()
  const closedRooms = source.rooms.filter(r=>r.closed)
  for(const [index,room] of closedRooms.entries()){
    const fill=room.id===options.room?'#eff6ef':'#f8faf7'
    const ring=dimensions?plannerInsidePoints(room,source.wallWidths,source.wallSides):room.points
    plannerSvg(svg,'polygon',{ points:room.points.map((p)=>p.x+','+p.y).join(' '),fill:sheet==='finish'?roomSurfaceColor(room,'floor',fill):fill })
    let center=ring.reduce((v,p)=>({x:v.x+p.x/ring.length,y:v.y+p.y/ring.length}),{x:0,y:0})
    let marker
    if(dimensions){
      // A room label and wall dimensions need clearance from all sides on a printed sheet.
      const roomXs=ring.map(p=>p.x), roomYs=ring.map(p=>p.y)
      const left=Math.min(...roomXs), top=Math.min(...roomYs)
      const width=Math.max(...roomXs)-left, height=Math.max(...roomYs)-top
      const tight=width<7*font || height<7*font
      if(tight || width<(room.name.length*.62+3)*font || !sheetPointInside(center,ring)){
        marker='№'+(index+1)
        roomMarkers.set(room.id,{number:marker,tight})
        if(!sheetPointInside(center,ring)){
          outer: for(let y=.1;y<1;y+=.1)for(let x=.1;x<1;x+=.1){
            const candidate={x:left+width*x,y:top+height*y}
            if(sheetPointInside(candidate,ring)){center=candidate;break outer}
          }
        }
      }
    }
    if(marker)label(center.x,center.y,marker)
    else {
      label(center.x,center.y,room.name)
      if(dimensions)label(center.x,center.y+font*1.25,sheetMetrics(source,room).floor+' м²',font*.82)
    }
    if(sheet==='finish'){
      for(const zone of sheetFinishZones(plan,room)){
        const {x,y,w,d}=zone
        plannerSvg(svg,'rect',{x,y,width:w,height:d,fill:zone.color,'fill-opacity':.8,stroke:'#557d64',
          'stroke-width':font*.12,'stroke-dasharray':font+' '+font*.35,'data-finish-zone':zone.id})
        label(x+w/2,y+d/2,zone.name+' · '+sheetSurfaces[zone.surface]+' · '+rnd(w*d)+' м²',font*.85)
      }
      const names=(plan.materials||[]).filter((m)=>m.room===room.id&&!m.areaBox).map((m)=>m.name)
      names.forEach((name,i)=>label(center.x,center.y+(i+1)*font*1.35,name,font*.85))
    }
  }
  const bands = new Map()
  for (const room of source.rooms.filter(r=>r.closed)) {
    const polygons = plannerWallBands(room,source)
    room.points.forEach((a,i)=>{
      const key=plannerWallKey(a,room.points[(i+1)%room.points.length])
      if(!bands.has(key))bands.set(key,polygons[i])
    })
  }
  let wallNumber=0
  for(const wall of walls.values()){
    wallNumber++
    const pieces = sheet==='removal'||sheet==='build' ? comparisonSegments(wall,comparison) : [wall]
    const highlight = sheet==='removal' ? '#b54127' : '#176747'
    const color = pieces.every(p=>p.changed) ? highlight : '#53645d'
    if (wall.width && sheet!=='removal' && sheet!=='build') {
      plannerSvg(svg,'polygon',{points:bands.get(wall.key),fill:color})
    } else for (const {a,b,changed} of pieces) {
      plannerSvg(svg,'line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:changed?highlight:'#53645d',transform:wallTranslation(a,b,wall.offset),
        'stroke-width':Math.max(wall.width, font*.24), 'stroke-dasharray':sheet==='removal'&&changed?font+' '+font*.6:'none'})
    }
    if(surveyMark==='С'+wallNumber){
      plannerSvg(svg,'line',{x1:wall.a.x,y1:wall.a.y,x2:wall.b.x,y2:wall.b.y,stroke:surveyAccent,
        'stroke-width':font*.55,'stroke-linecap':'round','data-survey-mark':surveyMark})
    }
    if(['build','removal'].includes(sheet)){
      const vertical=Math.abs(wall.b.y-wall.a.y)>Math.abs(wall.b.x-wall.a.x)
      const x=(wall.a.x+wall.b.x)/2+(vertical?wall.width/2+font*.45:0)
      const y=(wall.a.y+wall.b.y)/2-(vertical?0:wall.width/2+font*.65)
      label(x,y,'С'+wallNumber+' · '+rnd(length2d(wall.a,wall.b))+' м',font*.83,color).setAttribute('text-anchor',vertical?'start':'middle')
    }
  }
  for(const [index,o] of source.openings.entries()){
    const wall=walls.get([o.from,o.to].sort().join('|'))
    if(!wall)continue
    const [a,b]=wall.a.node===o.from?[wall.a,wall.b]:[wall.b,wall.a]
    const transform='translate('+a.x+' '+a.y+') rotate('+Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI+') translate('+o.offset+' '+wallCenterOffset(a,b,wall.width,source.wallSides)+')'
    const g=plannerSvg(svg,'g',{transform})
    const number='П'+(index+1)
    if(dimensions){
      const length=length2d(a,b),dx=(b.x-a.x)/length,dy=(b.y-a.y)/length
      label(a.x+dx*(o.offset+o.w/2)-dy*font*2.4,a.y+dy*(o.offset+o.w/2)+dx*font*2.4,number,font*.9,
        number===surveyMark?surveyAccent:undefined)
    }
    const depth=Math.max(wall.width,font*.28)
    plannerSvg(g,'rect',{x:0,y:-depth/2,width:o.w,height:depth,fill:'white'})
    if(o.kind==='door'){
      if(sheet==='finish' && plan.materials?.some(m=>m.surface==='threshold' && m.opening===o.id)){
        plannerSvg(g,'line',{x1:0,x2:o.w,y1:0,y2:0,stroke:'#a15e21','stroke-width':Math.max(depth,.08)})
        const note=plannerSvg(g,'title',{});note.textContent='Порог '+number+' · '+o.w+' м'
      }
      plannerSvg(g,'path',{d:plannerDoorPath(o),fill:'none',stroke:'#58615e','stroke-width':font*.13,'data-door-path':o.id})
    }else{
      const marked=number===surveyMark
      plannerSvg(g,'rect',{x:0,y:-depth/2,width:o.w,height:depth,fill:marked?'#ffe0ad':'#c8ebf3',
        stroke:marked?surveyAccent:'#427583','stroke-width':font*(marked ? .25 : .1),
        ...(marked?{'data-survey-mark':number}:{})})
    }
  }
  if (dimensions) {
    const short = drawFaceDimensions(svg, source, walls, font, roomMarkers)
    if (short.length) svg.setAttribute('data-compact-faces', short.join(' • '))
    else svg.removeAttribute('data-compact-faces')
  }
  // A graphic scale remains valid when a PDF is resized or printed to fit.
  const scaleLength=10**Math.floor(Math.log10(Math.max(w,h)/3))
  const sx=l,sy=t+h+margin*.72
  plannerSvg(svg,'path',{d:'M'+sx+' '+(sy-font*.35)+'v'+font*.35+'h'+scaleLength+'v'+(-font*.35),fill:'none',stroke:'#32463c','stroke-width':font*.12})
  label(sx+scaleLength/2,sy-font*.45,scaleLength+' м',font*.85)
  const markedCorners=new Set(), fixtureFaces=new Map()
  const checkConflicts=options.showConflicts&&['layout','furniture','water'].includes(sheet)
  const visibleFixture=item=>item.sheet===sheet || sheet==='layout'&&options.showAllFixtures
  const conflicts=checkConflicts?sheetCollisionIds(options.collisionPairs||sheetFixtureCollisions(plan)):new Set()
  const boundary=new Map((checkConflicts?(options.boundaryIssues||sheetFixtureBoundaryIssues(plan)):[]).map(issue=>[issue.id,issue]))
  // Other-sheet and unplaced items are non-interactive outlines.
  for(const [index,item] of (plan.fixtures||[]).entries()){
    const issue=boundary.get(item.id),conflict=conflicts.has(item.id)
    if((!conflict&&!issue)||(visibleFixture(item)&&!issue?.unplaced))continue
    const p=issue?.center||sheetPosition(plan,item)
    if(!p)continue
    const color=issue?'#a34e00':'#b42318'
    const g=plannerSvg(svg,'g',{transform:'translate('+p.x+' '+p.y+') rotate('+item.angle+')','pointer-events':'none'})
    if(conflict)g.setAttribute('data-fixture-conflict',item.id)
    if(issue)g.setAttribute('data-fixture-boundary',item.id)
    plannerSvg(g,'rect',{x:-item.w/2,y:-item.d/2,width:item.w,height:item.d,fill:'none',stroke:color,'stroke-width':font*.2,'stroke-dasharray':font*.6+' '+font*.3})
    label(p.x,p.y+font*.7,'№'+(index+1),font*.8,color)
  }
  for(const [index,item] of (plan.fixtures||[]).entries()){
    if(!visibleFixture(item))continue
    const pose=fixtureDrawingPose(plan,item)
    if(!pose)continue
    const p=pose.point
    const cornerKey=item.room+'|'+item.from
    if(!item.to && !markedCorners.has(cornerKey)){
      const room=closedRooms.find(r=>r.id===item.room)
      if(!fixtureFaces.has(room.id))fixtureFaces.set(room.id,plannerRoomFaces(room,plan.wallWidths,plan.wallSides))
      const {code,point}=fixtureRoomCorner(room,fixtureFaces.get(room.id),item)
      plannerSvg(svg,'circle',{cx:point.x,cy:point.y,r:font*.23,fill:'#427583','data-fixture-origin':cornerKey})
      label(point.x+font*.65,point.y+font*.75,code,font*.75,'#315963')
      markedCorners.add(cornerKey)
    }
    const g=plannerSvg(svg,'g',{transform:'translate('+p.x+' '+p.y+') rotate('+pose.angle+')','data-fixture':item.id})
    const conflict=conflicts.has(item.id),outside=boundary.has(item.id)
    if(conflict)g.setAttribute('data-fixture-conflict',item.id)
    if(outside)g.setAttribute('data-fixture-boundary',item.id)
    if(fixtureIsPoint(item)){
      drawFixturePoint(g,item,pose,font*.48,fixtureDisplayCode(item,index),item.id===options.selected)
    }else{
      const stroke=outside?'#a34e00':conflict?'#b42318':'#2d6654'
      plannerSvg(g,'rect',{x:-item.w/2,y:-item.d/2,width:item.w,height:item.d,rx:Math.min(.05,item.w/6),fill:item.id===options.selected?'#f2cd96':conflict?'#fbd5cf':outside?'#ffebc9':'#d7e9e1',stroke,'stroke-width':font*((conflict||outside)?.25:.17),'data-fixture-footprint':item.id})
      drawPlumbingOutline(g,item,stroke)
      label(p.x,p.y-font*.35,String(index+1),font,'#78451a')
    }
  }
}
