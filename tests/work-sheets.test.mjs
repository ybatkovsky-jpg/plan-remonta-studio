import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

function svgNode(){
  return {children:[],attrs:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},
    removeAttribute(k){delete this.attrs[k]},append(el){this.children.push(el)},replaceChildren(){this.children=[]}}
}
const scripts=['geometry','planner','work-sheets','sheet-views','work-sheets-ui','plan-backup','shared-plan','sheet-export']
const modelSource=scripts.map(name=>readFileSync(new URL('../dist/'+name+'.js',import.meta.url),'utf8')).join('\n')
const model=runInNewContext(modelSource+
  '\n;({sheetLayoutDiagnostics,layoutDiagnosticTarget,sheetDoorConflicts,sheetFootprintInside,sheetFixtureBoundaryIssues,sheetFixtureCollisions,sheetCollisionIds,previewDoorFixtureHit,previewDoorFixtureConflict,previewDoorLeafObstacle,previewDoorSweepHit,previewSceneLeaves,previewPortalClip,previewDoorPortals,previewDoorPassage,previewCameraObstacles,previewObstacleHit,previewCameraFreeStart,previewEyeBounds,previewCameraValue,previewCameraLocal,previewCameraStart,previewCameraStep,cameraClearance,sheetPointInside,roomPreviewTexture,previewZoomBox,fixtureLightFace,roomPreviewLight,previewLightColor,procurementGroups,supplierSpecification,supplierTable,projectEstimateTable,materialComparisonTables,estimateComparisonTables,estimateComparison,compactSheetPlan,mergePlannerWall,sheetFinishZones,fixtureModelFaces,sheetPlacementIssues,plannerCheckRoomOverlap,polygonsOverlap,sharedMeasurementLines,plannerOpeningBounds,plannerFreeOpening,drawWorkSheet,drawingLegend,plannerNeighborPoints,wallPlacement,comparisonSegments,splitPlannerWall,sheetFixtureRows,room3DGeometry,changedEstimateRows,wallApertures, sheetMetrics, materialLines, locateSheetItem, sheetPosition, plannerCheckOpenings, checkPlanBackup,makePlanBackup, sameSheetWall,wallInventory,workDataTables})',
  {structuredClone,document:{createElementNS:svgNode,addEventListener(){}}})
function survey(){
  const points=[[0,0],[4,0],[4,3],[0,3]].map(([x,y],i)=>({x,y,node:'n'+i}))
  return {version:3,rooms:[{id:'room',name:'Кухня',points,closed:true,height:2.7}],
    openings:[{id:'window',from:'n0',to:'n1',offset:.4,w:1.2,h:1.3,sill:1,kind:'window',inside:1,swing:1}]}
}
test('грани и уступ дают внутренний периметр при обоих направлениях обхода',()=>{
  const plan=survey(),room=plan.rooms[0]
  room.points.splice(1,0,{x:2,y:0,node:'mid'})
  plan.openings=[]
  plan.wallWidths={'mid|n0':200,'mid|n1':400,'n1|n2':200,'n2|n3':200,'n0|n3':200}
  for(let turn=0;turn<2;turn++){
    const rows=model.workDataTables(plan,[]).find(t=>t.name==='Грани по комнатам').rows
    assert.deepEqual(Array.from(rows,r=>r[3]).sort(),[1.9,1.9,2.7,2.8,3.8])
    assert.equal(rows.reduce((n,r)=>n+r[4],0),.1)
    assert.ok(Math.abs(rows.reduce((n,r)=>n+r[3]+r[4],0)-model.sheetMetrics(plan,room).perimeter)<1e-8)
    room.points.reverse()
  }
})

test('общая дверь учтена по одному разу на каждой стороне перегородки',()=>{
  const plan=survey(),[kitchen]=plan.rooms
  const [a,b]=kitchen.points
  plan.rooms.push({id:'hall',name:'Холл',height:3,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]})
  Object.assign(plan.openings[0],{kind:'door',w:.9,h:2.1})
  const tables=()=>model.workDataTables(plan,[])
  const faces=()=>tables().find(t=>t.name==='Грани по комнатам').rows.filter(r=>r[1]==='С1')
  assert.equal(tables().find(t=>t.name==='Стены').rows.length,7)
  assert.deepEqual(Array.from(faces(),r=>Array.from(r.slice(6))),[[8.91,3.1],[10.11,3.1]])
  plan.wallWidths={'n0|n3':1000}
  assert.equal(faces()[0][6],null)
  assert.equal(faces()[1][6],10.11)
})

test('развёртки обеих сторон используют обмеренный подоконник и правильный отступ',()=>{
  const plan=survey(),room=plan.rooms[0],[a,b]=room.points
  assert.equal(model.wallApertures(plan,room,a,b)[0].start,.4)
  const cut=model.wallApertures(plan,room,b,a)[0]
  assert.ok(Math.abs(cut.start-2.4)<1e-8)
  assert.equal(cut.head,2.3);assert.equal(cut.estimated,false)
  plan.openings[0].sill=1.5
  assert.throws(()=>model.plannerCheckOpenings(plan.rooms,plan.openings))
})
test('привязки окна учитывают обе примыкающие стены и обратное направление замера',()=>{
  const plan=survey()
  plan.wallWidths={'n0|n3':200,'n1|n2':400,'n0|n1':100}
  const row=()=>model.workDataTables(plan,[]).find(t=>t.name==='Привязки проёмов').rows[0]
  assert.deepEqual(Array.from(row().slice(4,7)),[.3,1.2,2.2])
  Object.assign(plan.openings[0],{from:'n1',to:'n0',offset:2.4})
  assert.deepEqual(Array.from(row().slice(4,7)),[.3,1.2,2.2])
  plan.openings[0].offset=.05
  assert.equal(row()[4],null)
  assert.match(row()[7],/выходит за внутренний угол/)
})
test('сверка площади выводит подписанную величину, геометрию и замечание отдельно',()=>{
  const plan=survey(),room=plan.rooms[0]
  assert.ok(!model.workDataTables(plan,[]).some(t=>t.name==='Сверка обмеров'))
  room.surveyArea=12.02
  room.surveyNote='Уточнить нишу'
  const rows=model.workDataTables(plan,[]).find(t=>t.name==='Сверка обмеров').rows
  assert.deepEqual(Array.from(rows[0]),['Кухня',12.02,12,-.02,'Уточнить нишу'])
})
test('замечание к окну сохраняется в копии, развёртке и строке ведомости',()=>{
  const plan=survey(),room=plan.rooms[0],[a,b]=room.points
  const note='Высоту подоконника проверить на объекте'
  Object.assign(plan.openings[0],{sill:null,surveyNote:note})
  const saved=model.checkPlanBackup(model.makePlanBackup({name:'Проверка',apartmentPlan:plan})).active.plan
  assert.equal(model.wallApertures(saved,room,a,b)[0].surveyNote,note)
  const row=model.workDataTables(saved,[]).find(t=>t.name==='Проёмы').rows[0]
  assert.deepEqual(Array.from(row.slice(-2)),['Не измерен',note])
})
test('проверка на объекте использует номера стен и окон текущей ревизии',()=>{
  const plan=survey()
  plan.wallWidths={'n0|n1':180,'n1|n2':180,'n0|n3':180}
  plan.openings[0].sill=null
  const table=()=>model.workDataTables(plan,[]).find(t=>t.name==='Проверить на объекте')
  assert.deepEqual(Array.from(table().rows,row=>Array.from(row)),[
    ['Кухня','С3','Измерить толщину стены'],
    ['Кухня','П1 · С1','Измерить высоту от пола до подоконника'],
  ])
  plan.wallWidths['n2|n3']=180
  plan.openings[0].sill=0
  assert.equal(table(),undefined)
})
test('порог следует ширине двери и исключается из закупки при потере привязки',()=>{
  const plan=survey(),door=plan.openings[0]
  Object.assign(door,{kind:'door',w:.9})
  const threshold={id:'t',room:'room',opening:door.id,surface:'threshold',name:'Профиль',zone:0,usage:1,waste:0,pack:1,price:480}
  plan.materials=[threshold]
  const row=()=>model.materialLines(plan)[0]
  assert.equal(row().qty,.9)
  door.w=1.1
  assert.equal(row().sum,960)
  const backup=model.makePlanBackup({name:'Контроль',apartmentPlan:plan})
  model.checkPlanBackup(backup)
  backup.active.plan.materials.push({...threshold,id:'dup'})
  assert.throws(()=>model.checkPlanBackup(backup))
  plan.openings=[]
  assert.equal(row().sum,0)
  assert.match(row().label,/требуется привязка/)
})
test('чистовая ведомость вычитает проём и округляет закупку до упаковок',()=>{
  const plan=survey(),room=plan.rooms[0]
  assert.equal(model.sheetMetrics(plan,room).walls,36.24)
  plan.materials=[{room:'room',surface:'floor',name:'Плитка',usage:1,waste:10,pack:1.5,price:800}]
  const [row]=model.materialLines(plan)
  assert.equal(row.qty,12);assert.equal(row.packs,9);assert.equal(row.sum,7200)
})
test('смещение стены переносит инженерную точку, демонтаж разрывает связь',()=>{
  const plan=survey(),room=plan.rooms[0],base=structuredClone(plan)
  const item={...model.locateSheetItem(room,{x:2,y:.1},true),height:.3}
  room.points[0].y=room.points[1].y=1
  assert.equal(model.sheetPosition(plan,item).y,1)
  assert.equal(model.sameSheetWall(model.wallInventory(plan).get('n0|n1'),model.wallInventory(base).get('n0|n1')),false)
  room.points.splice(1,1)
  assert.equal(model.sheetPosition(plan,item),null)
})
test('копия переносит план и отклоняет повреждённую геометрию до импорта',()=>{
  const backup=model.makePlanBackup({name:'Проект',apartmentPlan:survey()})
  assert.equal(model.checkPlanBackup(backup).active.plan.rooms.length,1)
  backup.active.plan.rooms[0].points[0].x=null
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('расположение дверных петель переживает экспорт резервной копии и отрисовку листа',()=>{
  const plan=survey()
  Object.assign(plan.openings[0],{kind:'door',hinge:'to',swing:-1})
  const backup=model.makePlanBackup({name:'Дверь',apartmentPlan:plan})
  const restored=model.checkPlanBackup(JSON.parse(JSON.stringify(backup))).active.plan
  const svg=svgNode()
  model.drawWorkSheet(svg,restored,restored,'layout')
  const door=svg.children.flatMap(element=>element.children).find(element=>element.attrs['data-door-path']==='window')
  assert.equal(door.attrs.d,'M1.2 0 V-1.2 A1.2 1.2 0 0 0 0 0')
  backup.active.plan.openings[0].hinge='invalid'
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('резервная копия восстанавливает архив без зафиксированной сметы',()=>{
  const plan=survey()
  const revision={id:'legacy',title:'Ранняя ревизия',date:'2026-12-01T10:00:00.000Z',plan,base:structuredClone(plan)}
  const backup=JSON.parse(JSON.stringify(model.makePlanBackup({name:'Проект',apartmentPlan:plan,issuedAlbums:[revision]})))
  const restored=model.checkPlanBackup(backup)
  assert.equal(restored.albums[0].plan.openings[0].w,1.2)
  assert.equal(restored.albums[0].workRows,undefined)
  assert.equal(model.workDataTables(restored.albums[0].plan,restored.albums[0].workRows??null)
    .find(table=>table.name==='Работы').rows[0][0],'Для этой ревизии смета работ не была сохранена.')
  backup.albums[0].workRows=[['повреждённая строка']]
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('сравнение смет сохраняет повторные позиции и различает нулевую и отсутствующую цену',()=>{
  const row=['Отделка','Кухня','Окраска','м²',10,null,null,'План квартиры']
  const priced=[...row];priced[5]=0;priced[6]=0
  const before=[row,row,priced],after=[priced,priced,row]
  const changes=model.changedEstimateRows(before,after)
  assert.deepEqual(Array.from(changes.before),[row])
  assert.deepEqual(Array.from(changes.after),[priced])
  assert.equal(model.changedEstimateRows(before,[...before].reverse()).after.length,0)
})

test('3D сохраняет мировое положение окна на внутренней грани при обратном обходе комнаты',()=>{
  const plan=survey(),room=plan.rooms[0]
  plan.wallWidths={'n0|n1':200,'n1|n2':200,'n2|n3':200,'n0|n3':200}
  for(let turn=0;turn<2;turn++){
    const {panels}=model.room3DGeometry(plan,room)
    const {start,end,cuts}=panels.find(p=>p.cuts.length)
    const direction=Math.sign(end.x-start.x)
    const xs=[cuts[0].start,cuts[0].end].map(x=>Math.round((start.x+direction*x)*1000)).sort((a,b)=>a-b)
    assert.deepEqual(xs,[400,1600])
    assert.equal(start.y,.1)
    assert.equal(cuts[0].sill,1)
    assert.equal(cuts[0].head,2.3)
    room.points.reverse()
  }
})

test('3D показывает створку в нужной комнате и сохраняет край петель при обратном обходе',()=>{
  const plan=survey(),kitchen=plan.rooms[0],[a,b]=kitchen.points
  const hall={id:'hall',name:'Холл',height:2.7,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]}
  plan.rooms.push(hall)
  plan.wallWidths={'n0|n1':200}
  const door=plan.openings[0]
  Object.assign(door,{kind:'door',hinge:'to',h:2.1})
  const leaf=room=>model.room3DGeometry(plan,room).doors
  const coords=room=>Array.from(leaf(room)[0].points,p=>Array.from(p,v=>Math.round(v*1000)))
  assert.deepEqual(coords(kitchen),[[1600,100,0],[1600,1300,0],[1600,1300,2100],[1600,100,2100]])
  assert.equal(leaf(hall).length,0)
  door.swing=-1
  assert.deepEqual(coords(hall),[[1600,-100,0],[1600,-1300,0],[1600,-1300,2100],[1600,-100,2100]])
  assert.equal(leaf(kitchen).length,0)
  hall.points.reverse()
  assert.deepEqual(coords(hall),[[1600,-100,0],[1600,-1300,0],[1600,-1300,2100],[1600,-100,2100]])
})

test('резервная копия сохраняет выбранную отделку и проверяет формат цвета',()=>{
  const plan=survey()
  plan.rooms[0].finishColors={walls:'#aabbcc'}
  const backup=model.makePlanBackup({name:'Проект',apartmentPlan:plan})
  const restored=model.checkPlanBackup(JSON.parse(JSON.stringify(backup)))
  assert.equal(restored.active.plan.rooms[0].finishColors.walls,'#aabbcc')
  backup.active.plan.rooms[0].finishColors.walls='повреждено'
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('центр розетки привязан к двум внутренним углам независимо от начала стены',()=>{
  const plan=survey()
  plan.wallWidths={'n0|n1':100,'n1|n2':400,'n0|n3':200}
  const item={room:'room',from:'n1',to:'n0',offset:2.5,height:.3,sheet:'power'}
  plan.fixtures=[item]
  const position=()=>model.sheetFixtureRows(plan,'power')[0][5]
  assert.match(position(),/1400 мм от левого и 2300 мм от правого/)
  plan.rooms[0].points.reverse()
  assert.match(position(),/1400 мм от левого и 2300 мм от правого/)
  item.offset=.05
  assert.match(position(),/за внутренним углом/)
})

test('разделение общей стены сохраняет направление проёма, розетку и толщину обеих частей',()=>{
  const plan=survey(),[room]=plan.rooms,[a,b]=room.points
  plan.rooms.push({id:'hall',name:'Холл',height:3,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]})
  plan.wallWidths={'n0|n1':200}
  plan.fixtures=[{room:'room',from:a.node,to:b.node,offset:3.5,height:.3}]
  Object.assign(plan.openings[0],{from:b.node,to:a.node,offset:2.4})
  assert.throws(()=>model.splitPlannerWall(plan,a,b,1,'mid'),/проём/)
  const next=model.splitPlannerWall(plan,a,b,2,'mid')
  assert.deepEqual(Array.from(next.rooms,r=>r.points[1].node),['mid','mid'])
  assert.equal(next.openings[0].from,'mid')
  assert.ok(Math.abs(next.openings[0].offset-.4)<1e-8)
  assert.equal(model.sheetPosition(next,next.fixtures[0]).x,3.5)
  assert.equal(next.wallWidths['mid|n0'],200)
  assert.equal(next.wallWidths['mid|n1'],200)
  assert.equal(model.wallInventory(next).size,8)
  assert.equal(model.sheetMetrics(next,next.rooms[0]).floor,model.sheetMetrics(plan,room).floor)
  assert.equal(plan.rooms[0].points.length,4)
})

test('Т-образное примыкание не означает демонтаж, изменение толщины выделяется только на участке',()=>{
  const plan=survey(),[a,b]=plan.rooms[0].points
  plan.wallWidths={'n0|n1':200}
  const split=model.splitPlannerWall(plan,a,b,2.5,'mid')
  const old=model.wallInventory(plan)
  const removal=()=>model.comparisonSegments(old.get('n0|n1'),model.wallInventory(split)).filter(s=>s.changed)
  assert.equal(removal().length,0)
  for(const piece of model.wallInventory(split).values())assert.ok(model.comparisonSegments(piece,old).every(s=>!s.changed))
  split.wallWidths['mid|n1']=150
  assert.deepEqual(Array.from(removal(),s=>[s.a.x,s.b.x]),[[2.5,4]])
})

test('обводка по внутренним граням сохраняет площадь при любой ориентации и после разделения',()=>{
  const plan=survey(),[room]=plan.rooms
  plan.wallWidths={'n0|n1':200,'n1|n2':200,'n2|n3':200,'n0|n3':200}
  assert.equal(model.sheetMetrics(plan,room).floor,10.64)
  plan.wallSides={'n0|n1':'n1','n1|n2':'n2','n2|n3':'n3','n0|n3':'n0'}
  for(let turn=0;turn<2;turn++){
    const m=model.sheetMetrics(plan,room)
    assert.deepEqual([m.floor,m.perimeter,m.walls],[12,14,36.24])
    assert.equal(model.wallPlacement(room,room.points[0],room.points[1],plan),'outside')
    const split=model.splitPlannerWall(plan,room.points[0],room.points[1],2,'mid')
    assert.equal(model.sheetMetrics(split,split.rooms[0]).floor,12)
    room.points.reverse()
  }
  const saved=model.checkPlanBackup(model.makePlanBackup({name:'Обмер',apartmentPlan:plan})).active.plan
  assert.equal(model.sheetMetrics(saved,saved.rooms[0]).floor,12)
  room.points[2].x=3
  assert.equal(model.sheetMetrics(plan,room).floor,10.5)
})

test('толщина общей стены учитывается в соседней комнате один раз',()=>{
  const plan=survey(),[room]=plan.rooms,[a,b]=room.points
  const hall={id:'hall',name:'Холл',height:3,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]}
  plan.rooms.push(hall)
  plan.wallWidths={'n0|n1':200}
  plan.wallSides={'n0|n1':'n1'}
  assert.equal(model.wallPlacement(hall,b,a,plan),'inside')
  assert.equal(model.sheetMetrics(plan,room).floor,12)
  assert.equal(model.sheetMetrics(plan,hall).floor,11.2)
  assert.equal(model.wallInventory(plan).size,7)
  delete plan.wallSides
  assert.equal(model.sheetMetrics(plan,hall).floor,11.6)
  assert.equal(model.sheetMetrics(plan,room).floor,11.6)
})

test('смежная комната сохраняет заданную глубину при любой привязке перегородки и обходе',()=>{
  for(const origin of ['n2','n1',null]) for(const reverse of [false,true]){
    const plan=survey(),[kitchen]=plan.rooms
    if(reverse) kitchen.points.reverse()
    plan.wallWidths={'n1|n2':200}
    if(origin) plan.wallSides={'n1|n2':origin}
    const before=model.sheetMetrics(plan,kitchen).floor
    let id=0
    const points=model.plannerNeighborPoints(plan,kitchen,1,4,()=>String(++id))
    const bedroom={id:'bed',name:'Спальня',height:2.7,closed:true,points}
    plan.rooms.push(bedroom)
    assert.equal(model.sheetMetrics(plan,bedroom).floor,12)
    assert.equal(model.sheetMetrics(plan,kitchen).floor,before)
    assert.equal(points[2].x,origin==='n2'?8.2:origin==='n1'?8:8.1)
    assert.equal(model.workDataTables(plan,[]).find(t=>t.name==='Стены').rows.length,7)
    assert.throws(()=>model.plannerNeighborPoints(plan,kitchen,1,2,()=>''),/уже есть/)
  }
})
test('пристройка вдоль наклонной стены, касание границы и запрет наложений',()=>{
  const plan=survey(),[room]=plan.rooms
  const create=depth=>model.plannerNeighborPoints(plan,room,1,depth,()=> 'node')
  for(const bad of [0,-1,NaN,101]) assert.throws(()=>create(bad),/глубину/)
  const obstacle={closed:true,name:'Холл',points:[{x:6,y:-1},{x:7,y:-1},{x:7,y:5},{x:6,y:5}]}
  plan.rooms.push(obstacle)
  assert.equal(create(2)[2].x,6)
  assert.throws(()=>create(4),/Холл/)
  obstacle.points=[{x:3,y:-1},{x:10,y:-1},{x:10,y:5},{x:3,y:5}]
  assert.throws(()=>create(4),/Холл/)
  plan.rooms.pop()
  for(const p of room.points) [p.x,p.y]=[.8*p.x-.6*p.y,.6*p.x+.8*p.y]
  plan.wallWidths={'n1|n2':200}
  plan.wallSides={'n1|n2':'n2'}
  let n=0
  const points=model.plannerNeighborPoints(plan,room,1,4,()=>String(++n))
  assert.equal(model.sheetMetrics(plan,{...room,id:'new',points}).floor,12)
})

test('обмерный лист и итоговый план показывают размеры со стороны каждой комнаты',()=>{
  const plan=survey(), [room]=plan.rooms
  plan.wallWidths={'n1|n2':200}
  plan.wallSides={'n1|n2':'n2'}
  let n=0
  const points=model.plannerNeighborPoints(plan,room,1,4,()=>String(++n))
  plan.rooms.push({...room,name:'Спальня',id:'second',points})
  const svg=svgNode()
  const labels=()=>svg.children.filter(g=>g.attrs['data-face-wall']).map(g=>g.children.at(-1).textContent)
  model.drawWorkSheet(svg,plan,survey(),'layout')
  assert.equal(labels().length,8)
  assert.equal(labels().filter(l=>l==='С2 · 3 м').length,2)
  assert.ok(labels().includes('С5 · 4 м'))
  assert.ok(labels().every(l=>!l.includes('4.2')))
  assert.equal(svg.children.filter(el=>el.textContent==='12 м²').length,2)
  assert.match(model.drawingLegend(svg,plan),/0 мм/)
  plan.wallWidths['1|n1']=100
  plan.wallSides['1|n1']='n1'
  model.drawWorkSheet(svg,plan,survey(),'layout')
  assert.ok(labels().includes('С2 · 2.9 м'))
  assert.ok(labels().includes('С2 · 3 м'))
  model.drawWorkSheet(svg,plan,survey(),'survey')
  assert.equal(labels().length,4)
  model.drawWorkSheet(svg,plan,survey(),'build')
  assert.equal(labels().length,0)
})

test('новая дверь учитывает углы обеих комнат, обратное направление и занятые участки',()=>{
  const plan=survey(), [kitchen]=plan.rooms,[a,b]=kitchen.points
  const hall={id:'hall',name:'Прихожая',closed:true,height:2.7,
    points:[b,a,{x:0,y:-2,node:'h0'},{x:4,y:-2,node:'h1'}]}
  plan.rooms.push(hall)
  plan.wallWidths={'h0|n0':300,'n1|n2':400}
  plan.wallSides={'h0|n0':'n0','n1|n2':'n1'}
  const bounds=model.plannerOpeningBounds(plan,plan.rooms,a,b)
  assert.equal(bounds.start,.3)
  assert.equal(bounds.end,3.6)
  assert.ok(Math.abs(model.plannerFreeOpening(bounds,[],.9)-.45)<1e-8)
  assert.equal(model.plannerFreeOpening(bounds,[[.3,2.7]],.9),2.7)
  assert.equal(model.plannerFreeOpening(bounds,[[.3,2.71]],.9),null)
  const check=()=>model.plannerCheckOpenings(plan.rooms,plan.openings,plan)
  const door=plan.openings[0]
  Object.assign(door,{kind:'door',offset:.25,w:.9})
  assert.throws(check,/Дверь П1.*Прихожая.*50 мм/)
  door.offset=.3
  check()
  Object.assign(door,{from:b.node,to:a.node,offset:.2})
  assert.throws(check,/Кухня.*200 мм/)
  door.offset=.4
  check()
  hall.points.reverse()
  check()
})
test('старые проёмы можно исправлять по одному, сохранение проверяет все углы',()=>{
  const plan=survey()
  plan.wallWidths={'n0|n3':1000,'n1|n2':400}
  plan.openings.push({...plan.openings[0],id:'second',offset:2.8})
  const check=id=>model.plannerCheckOpenings(plan.rooms,plan.openings,plan,id)
  assert.throws(()=>check(),/Окно П1.*100 мм/)
  plan.openings[0].offset=.5
  check('window')
  assert.throws(()=>check(),/Окно П2.*200 мм/)
  plan.openings[1].offset=2.6
  check()
})

test('обмеры для мастера берутся только с выбранного листа ревизии без цен и личных записей',()=>{
  const base=survey(),plan=survey()
  base.rooms[0].name='Исходная'
  plan.rooms[0].surveyNote='Личная запись'
  plan.openings[0].surveyNote='Секрет'
  plan.materials=[{name:'Личный материал',price:57123}]
  plan.wallWidths={'n0|n3':200,'n1|n2':400}
  const read=sheet=>model.sharedMeasurementLines({base,plan},sheet).join('\n')
  assert.match(read('layout'),/Кухня · пол 11.1 м²/)
  assert.match(read('layout'),/С1 · длина 3700 мм/)
  assert.match(read('layout'),/П1 на С1 · окно · ширина 1200 мм · высота 1300 мм · слева 300 мм, справа 2200 мм · подоконник 1000 мм/)
  assert.doesNotMatch(read('layout'),/Исходная|Личная|Личный|Секрет|57123/)
  assert.match(read('survey'),/Исходная · пол 12 м²/)
  assert.doesNotMatch(read('survey'),/Кухня/)
  assert.equal(read('power'),'')
})

test('пересечение внутренних площадей отличается от касания стен и углов',()=>{
  const ring=coords=>coords.map(([x,y])=>({x,y}))
  const rect=(x,y,w,h)=>ring([[x,y],[x+w,y],[x+w,y+h],[x,y+h]])
  const first=rect(0,0,4,3)
  for(const other of [rect(4,0,2,2),rect(4,3,2,2),rect(4.01,0,2,2)])
    assert.equal(model.polygonsOverlap(first,other),false)
  for(const other of [rect(3,0,2,3),rect(1,1,1,1),rect(1,-1,1,5),first.slice().reverse(),
    ring([[2,0],[4,1.5],[2,3],[0,1.5]])]){
    assert.equal(model.polygonsOverlap(first,other),true)
    assert.equal(model.polygonsOverlap(other,first),true)
  }
  const plan=survey()
  const [kitchen]=plan.rooms
  const hall={...kitchen,id:'hall',name:'Холл',points:rect(3.9,0,3,3).map((p,i)=>({...p,node:'h'+i}))}
  plan.rooms.push(hall)
  assert.throws(()=>model.plannerCheckRoomOverlap(plan),/Кухня.*Холл/)
  plan.wallWidths={'n1|n2':200}
  assert.doesNotThrow(()=>model.plannerCheckRoomOverlap(plan))
  plan.wallSides={'n1|n2':'n2'}
  assert.throws(()=>model.plannerCheckRoomOverlap(plan),/Кухня.*Холл/)
})

test('перекрытые отделкой точки остаются в ведомости с причиной и исчезают с монтажного листа',()=>{
  const plan=survey()
  const socket={id:'socket',room:'room',from:'n0',to:'n1',offset:.05,height:.3,sheet:'power',name:'Розетка',w:.12,d:.1,angle:0}
  const lamp={id:'lamp',room:'room',from:'n0',dx:.05,dy:1,height:2.5,sheet:'power',name:'Светильник',w:.3,d:.3,angle:0}
  plan.fixtures=[socket,lamp]
  const svg=svgNode()
  const rendered=()=>{
    model.drawWorkSheet(svg,plan,plan,'power')
    return svg.children.map(el=>el.attrs['data-fixture']).filter(Boolean)
  }
  assert.deepEqual(rendered(),['socket','lamp'])
  plan.wallWidths={'n0|n3':200}
  assert.deepEqual(rendered(),[])
  const rows=model.sheetFixtureRows(plan,'power')
  assert.match(rows[0][5],/за внутренним углом/)
  assert.match(rows[1][5],/за внутренним контуром/)
  socket.offset=.2
  lamp.dx=.2
  assert.deepEqual(rendered(),['socket','lamp'])
})

test('светильники используют один отмеченный внутренний угол и размеры до центров',()=>{
  const plan=survey()
  const lamp={id:'lamp',room:'room',from:'n0',dx:1.5,dy:1.2,height:2.5,sheet:'power',name:'Светильник',w:.3,d:.3,angle:0}
  plan.fixtures=[lamp,{...lamp,id:'lamp-two',dx:2}]
  plan.wallWidths={'n0|n1':200,'n0|n3':200}
  const svg=svgNode()
  model.drawWorkSheet(svg,plan,plan,'power')
  const markers=svg.children.filter(el=>el.attrs['data-fixture-origin'])
  assert.equal(markers.length,1)
  assert.deepEqual([markers[0].attrs.cx,markers[0].attrs.cy],[.1,.1])
  const [first,second]=model.sheetFixtureRows(plan,'power')
  assert.equal(first[5],'У1 · от внутреннего угла на плане до центра: 1400 мм вправо, 1100 мм вниз')
  assert.match(second[5],/1900 мм вправо, 1100 мм вниз/)
  assert.equal(model.workDataTables(plan,[]).find(t=>t.name==='Оснащение').rows[0].at(-1),first[5])
})

test('сводка выдачи перечисляет только потерянные привязки с исходными номерами',()=>{
  const plan=survey()
  const common={room:'room',from:'n0',to:'n1',offset:1,height:.3,sheet:'power',name:'Розетка'}
  plan.fixtures=[{...common,id:'ok'},{...common,id:'wrong',height:3}]
  plan.materials=[{id:'doorless',room:'room',surface:'threshold',name:'Порог',opening:'missing',usage:1,waste:0,pack:1,price:200}]
  const issues=Array.from(model.sheetPlacementIssues(plan),entry=>[entry.label,entry.roomName,entry.issue])
  assert.deepEqual(issues,[['Р2. Розетка','Кухня','отметка выше потолка'],['Порог','Кухня','потерян дверной проём']])
})

test('символы электрики различаются, ориентируются по стене и совпадают с ведомостью',()=>{
  const plan=survey()
  const [a,b]=plan.rooms[0].points
  plan.rooms.push({id:'hall',name:'Холл',height:2.7,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]})
  plan.wallWidths={'n0|n1':200}
  const wallPoint={sheet:'power',height:.9,w:.1,d:.1,angle:73,offset:2}
  plan.fixtures=[{...wallPoint,id:'socket',name:'Розетка',room:'room',from:'n0',to:'n1'},
    {...wallPoint,id:'switch',name:'Выключатель',room:'hall',from:'n0',to:'n1'},
    {...wallPoint,id:'light',name:'Светильник',room:'room',from:'n0',to:null,dx:2,dy:1.5,height:2.5},
    {...wallPoint,id:'sconce',name:'Бра',room:'hall',from:'n1',to:'n0',height:1.8}]
  const svg=svgNode();model.drawWorkSheet(svg,plan,plan,'power')
  const groups=svg.children.filter(node=>node.attrs['data-fixture'])
  assert.equal(groups.length,4)
  assert.equal(groups[0].attrs.transform,'translate(2 0) rotate(0)')
  assert.match(groups[1].attrs.transform,/rotate\(-?180\)/)
  assert.equal(groups[2].attrs.transform,'translate(2 1.5) rotate(0)')
  const walk=node=>[node,...node.children.flatMap(walk)]
  const symbols=groups.map(group=>walk(group).find(node=>node.attrs['data-fixture-glyph']).attrs['data-fixture-glyph'])
  assert.deepEqual(symbols,['Розетка','Выключатель','Светильник','Бра'])
  const codes=groups.map(group=>walk(group).find(node=>node.attrs['data-fixture-code']).textContent)
  assert.deepEqual(codes,['Р1','В2','СВ3','Б4'])
  assert.deepEqual(Array.from(model.sheetFixtureRows(plan,'power'),row=>row[0]),codes)
  assert.deepEqual(Array.from(model.workDataTables(plan,[]).find(t=>t.name==='Оснащение').rows,row=>row[0]),codes)
  assert.ok(model.fixtureLightFace(plan,plan.fixtures[3]))
})

test('ванна занимает 1700 × 700 мм на плане комнаты 10 м² и в 3D',()=>{
  const plan=survey()
  plan.rooms[0].points=plan.rooms[0].points.map((p,i)=>({...p,y:i>=2?2.5:0}))
  plan.fixtures=[{id:'bath',name:'Ванна',sheet:'water',room:'room',from:'n0',dx:2,dy:1.25,w:1.7,d:.7,height:.6,angle:0}]
  assert.equal(model.sheetMetrics(plan,plan.rooms[0]).floor,10)
  const svg=svgNode();model.drawWorkSheet(svg,plan,plan,'water')
  const body=svg.children.find(node=>node.attrs['data-fixture']==='bath')
  const footprint=body.children.find(node=>node.attrs['data-fixture-footprint']==='bath')
  assert.deepEqual([footprint.attrs.width,footprint.attrs.height],[1.7,.7])
  const points=model.fixtureModelFaces(plan.fixtures[0],model.sheetPosition(plan,plan.fixtures[0])).flatMap(face=>face.points)
  const width=axis=>Math.max(...points.map(p=>p[axis]))-Math.min(...points.map(p=>p[axis]))
  assert.ok(Math.abs(width(0)-1.7)<1e-8&&Math.abs(width(1)-.7)<1e-8)
})

test('выключатели с одной, двумя и тремя клавишами имеют разные символы и обозначения',()=>{
  const plan=survey()
  const names=['Выключатель','Выключатель двухклавишный','Выключатель трёхклавишный']
  plan.fixtures=names.map((name,i)=>({id:'s'+i,name,sheet:'power',room:'room',from:'n0',to:'n1',offset:i+1,height:.9,w:.1,d:.1,angle:0}))
  const svg=svgNode();model.drawWorkSheet(svg,plan,plan,'power')
  const walk=node=>[node,...node.children.flatMap(walk)]
  const glyphs=walk(svg).filter(node=>Object.hasOwn(node.attrs,'data-fixture-glyph'))
  assert.deepEqual(glyphs.map(glyph=>glyph.attrs['data-fixture-glyph']),names)
  assert.deepEqual(glyphs.map(glyph=>glyph.children.filter(node=>Object.hasOwn(node.attrs,'d')).length),[1,2,3])
  const codes=['В1','В2к-2','В3к-3']
  assert.deepEqual(walk(svg).filter(node=>Object.hasOwn(node.attrs,'data-fixture-code')).map(node=>node.textContent),codes)
  assert.deepEqual(Array.from(model.sheetFixtureRows(plan,'power'),row=>row[0]),codes)
  assert.deepEqual(Array.from(model.workDataTables(plan,[]).find(t=>t.name==='Оснащение').rows,row=>row[0]),codes)
  assert.match(model.sheetFixtureRows(plan,'power')[0][1],/одноклавишный/)
})

test('на тесном плане номер заменяет длинное имя, размеры и площадь остаются в легенде',()=>{
  const plan=survey()
  const room=plan.rooms[0]
  Object.assign(room,{name:'Помещение с длинным названием',points:room.points.map(p=>({...p,x:p.x/30,y:p.y/3}))})
  const svg=svgNode()
  model.drawWorkSheet(svg,plan,plan,'layout')
  assert.ok(svg.children.some(el=>el.textContent==='№1'))
  assert.ok(!svg.children.some(el=>el.textContent===room.name || el.attrs['data-face-wall']))
  assert.match(model.drawingLegend(svg,plan),/№1 Помещение с длинным названием, 0.133 м².*С1 · 0.133 м/)
})

test('модели мебели отличаются и сохраняют размеры, угол и высоту плана',()=>{
  const models=['Стол','Кровать','Диван','Шкаф'].map(name=>
    model.fixtureModelFaces({name,w:2,d:1,height:.8,angle:90},{x:4,y:3}))
  for(const faces of models){
    const points=faces.flatMap(face=>face.points)
    assert.ok(faces.length>5)
    assert.deepEqual([0,1,2].map(axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))]),
      [[3.5,4.5],[2,4],[0,.8]])
  }
  assert.notDeepEqual(models[0],models[1])
  assert.notDeepEqual(models[1],models[2])
  assert.notDeepEqual(models[2],models[3])
  assert.equal(model.fixtureModelFaces({name:'Другое',w:1,d:1,height:1,angle:0},{x:0,y:0}).length,5)
})

test('сантехника занимает размеры и поворот с рабочего листа',()=>{
  const models=['Раковина','Ванна','Унитаз','Душевой поддон'].map(name=>
    model.fixtureModelFaces({name,w:2,d:1,height:.8,angle:90},{x:4,y:3}))
  for(const faces of models){
    const points=faces.flatMap(face=>face.points)
    assert.ok(faces.length>5)
    assert.deepEqual([0,1,2].map(axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))]),
      [[3.5,4.5],[2,4],[0,.8]])
  }
  assert.equal(new Set(models.map(model=>JSON.stringify(model))).size,4)
})

test('пол и потолок получают свои зоны, за границами помещения зона скрывается',()=>{
  const plan=survey(),[room]=plan.rooms
  const areaBox={from:'n0',dx:.1,dy:.4,w:1,d:1}
  plan.materials=[
    {id:'tile',room:room.id,name:'Плитка',surface:'floor',areaBox},
    {id:'paint',room:room.id,name:'Краска',surface:'ceiling',areaBox:{...areaBox,dx:1.5}},
  ]
  const zones=model.sheetFinishZones(plan,room)
  assert.equal(zones.length,2)
  assert.notEqual(zones[0].color,zones[1].color)
  const svg=svgNode()
  model.drawWorkSheet(svg,plan,plan,'finish')
  const rects=svg.children.filter(el=>el.attrs['data-finish-zone'])
  assert.deepEqual(rects.map(el=>el.attrs.fill),Array.from(zones,z=>z.color))
  plan.wallWidths={'n0|n3':400}
  assert.deepEqual(Array.from(model.sheetFinishZones(plan,room),z=>z.id),['paint'])
})

test('удаление промежуточной точки объединяет общую стену без смещения привязок',()=>{
  const plan=survey(),[room]=plan.rooms,[a,b]=room.points
  plan.rooms.push({id:'hall',name:'Холл',height:3,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]})
  plan.wallWidths={'n0|n1':200}
  plan.wallSides={'n0|n1':'n1'}
  plan.fixtures=[{room:'room',from:b.node,to:a.node,offset:.6,height:.3}]
  const split=model.splitPlannerWall(plan,a,b,2,'mid')
  split.fixtures.push({room:'room',from:'mid',dx:.5,dy:1,height:.3})
  split.materials=[{room:'room',areaBox:{from:'mid',dx:0,dy:.5,w:1,d:1}}]
  const positions=()=>split.fixtures.map(f=>model.sheetPosition(split,f))
  const merged=model.mergePlannerWall(split,split.rooms[0],1)
  assert.deepEqual(Array.from(merged.rooms,r=>r.points.length),[4,4])
  assert.equal(merged.wallWidths['n0|n1'],200)
  assert.equal(merged.wallSides['n0|n1'],'n1')
  assert.deepEqual(Array.from(merged.openings, o=>({...o})),plan.openings)
  assert.deepEqual(Array.from(merged.fixtures,f=>model.sheetPosition(merged,f)),positions())
  assert.equal(merged.materials[0].areaBox.dx,2)
  assert.equal(merged.materials[0].areaBox.from,'n0')
  split.wallWidths['mid|n1']=150
  assert.throws(()=>model.mergePlannerWall(split,split.rooms[0],1),/разная толщина/)
  split.wallWidths['mid|n1']=200
  split.rooms[1].closed=false
  assert.throws(()=>model.mergePlannerWall(split,split.rooms[0],1),/примыкает/)
})

test('копия восстанавливает контрольный отрезок и поддерживает старые обмеры без его точек',()=>{
  const plan=survey()
  const check={expected:3,measured:2.99,points:[{x:0,y:0},{x:0,y:2.99}]}
  plan.underlay={data:'data:image/jpeg;base64,AAAA',x:0,y:0,width:4,ratio:1,sizeCheck:check}
  const backup=model.makePlanBackup({name:'Проект',apartmentPlan:plan})
  const restored=model.checkPlanBackup(JSON.parse(JSON.stringify(backup)))
  assert.deepEqual(restored.active.plan.underlay.sizeCheck,check)
  backup.active.plan.underlay.sizeCheck.points=[{x:0,y:0}]
  assert.throws(()=>model.checkPlanBackup(backup))
  delete backup.active.plan.underlay.sizeCheck.points
  assert.doesNotThrow(()=>model.checkPlanBackup(backup))
})

test('ревизия хранит результат проверки масштаба без скана и без точек подложки',()=>{
  const plan=survey()
  plan.underlay={data:'data:image/jpeg;base64,AAAA',x:0,y:0,width:4,ratio:1,pageNumber:2,
    reference:{length:2.53,points:[{x:0,y:0},{x:2.53,y:0}]},
    sizeCheck:{expected:3.755,measured:3.768,points:[{x:0,y:0},{x:0,y:3.768}]}}
  const compact=model.compactSheetPlan(plan)
  assert.equal(compact.underlay,undefined)
  assert.deepEqual({...compact.sourceScale},{reference:2.53,expected:3.755,measured:3.768,page:2})
  assert.deepEqual(model.compactSheetPlan(compact).sourceScale,compact.sourceScale)
  plan.underlay.sizeCheck.measured=3.755
  const table=model.workDataTables(compact,[]).find(t=>t.name==='Масштаб подложки')
  assert.deepEqual(Array.from(table.rows[0]),[2,2.53,3.755,3.768,13])
  assert.match(model.sharedMeasurementLines({plan:compact},'layout')[1],/Страница исходного PDF 2.*Разница \+13 мм/)
  const backup=model.makePlanBackup({name:'Проект',apartmentPlan:compact})
  assert.doesNotThrow(()=>model.checkPlanBackup(backup))
  backup.active.plan.sourceScale.measured='повреждено'
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('сравнение смет различает объём, ставку и неизвестную сумму без произвольного сопоставления дублей',()=>{
  const row=(name,volume,rate,total)=>['Работа','Кухня',name,'м²',volume,rate,total,'План квартиры']
  const before=[row('Пол',10,500,5000),row('Стены',20,null,null),row('Дубль',1,10,10),row('Дубль',2,10,20)]
  const after=[row('Пол',10,600,6000),row('Стены',21,null,null),row('Дубль',3,10,30)]
  const noSnapshot=model.workDataTables(survey(),null)
  assert.match(noSnapshot.find(t=>t.name==='Работы').rows[0][0],/не была сохранена/)
  assert.equal(noSnapshot.find(t=>t.name==='Итоги').rows[0][1],null)
  const result=model.estimateComparison(before,after)
  assert.deepEqual(Array.from(result.before),[5030,1])
  assert.deepEqual(Array.from(result.after),[6030,1])
  assert.equal(result.lines[0][0],'Ставка, Сумма')
  assert.equal(result.lines[0].at(-1),1000)
  assert.equal(result.lines[1][0],'Объём')
  assert.equal(result.lines[1].at(-1),null)
  assert.deepEqual(Array.from(result.lines.slice(2),r=>r[0]),[
    'Было · повторяющаяся строка','Было · повторяющаяся строка','Стало · повторяющаяся строка',
  ])
})

test('таблицы выгрузки указывают обе ревизии и сохраняют сумму и разницу числами',()=>{
  const first=['Работа','Кухня','Обмер','м²',10,100,1000,'Введено вручную']
  const second=['Работа','Кухня','Обмер','м²',12,120,1440,'Введено вручную']
  const [total,detail]=model.estimateComparisonTables([first],[second],'Ревизия 1','Ревизия 2')
  assert.deepEqual(Array.from(total.headers),['Итог по работам','Ревизия 1','Ревизия 2','Разница'])
  assert.deepEqual(Array.from(total.rows[0].slice(1)),[1000,1440,440])
  assert.deepEqual(Array.from(detail.rows[0].slice(-7)),[10,12,100,120,1000,1440,440])
  assert.equal(model.estimateComparisonTables([first],[first],'Ревизия 1','Ревизия 2').length,1)
})

test('сравнение материалов учитывает упаковки, старую цену и потерю привязки',()=>{
  const base=survey(), current=survey()
  const tile={id:'tile',room:'room',surface:'floor',name:'Плитка',zone:0,usage:1,waste:10,pack:1.5,price:800}
  base.materials=[tile]
  current.materials=[{...tile,pack:2,price:900}]
  const tables=()=>model.materialComparisonTables(base,current,'Первая','Вторая')
  const [total,detail]=tables()
  assert.deepEqual(Array.from(total.rows[0]),['Материалы, ₽',7200,6300,-900])
  assert.deepEqual(Array.from(detail.rows[0].slice(5)),[12,12,9,7,800,900,7200,6300,-900])
  current.materials[0].areaBox={from:'lost',dx:0,dy:0,w:1,d:1}
  const [withIssue,changed]=tables()
  assert.deepEqual(Array.from(withIssue.rows[1]),['Позиций без привязки',0,1,1])
  assert.equal(changed.rows[0][0],'Требуется привязка')
  assert.equal(changed.rows[0].at(-1),-7200)
})


test('ведомость различает единицу площади и единицу материала, старые планы не меняют сумму',()=>{
  const plan=survey()
  const row={id:'mix',room:'room',surface:'floor',name:'Смесь',zone:0,usage:2,waste:10,pack:25,price:500}
  plan.materials=[row]
  const table=()=>model.workDataTables(plan,[]).find(t=>t.name==='Материалы')
  assert.deepEqual(Array.from(table().rows[0].slice(-2)),['м²','Не задана'])
  assert.equal(table().rows[0][9],1000)
  plan.materials=[{...row,unit:'кг'}]
  assert.deepEqual(Array.from(table().rows[0].slice(-2)),['м²','кг'])
  assert.equal(table().rows[0][9],1000)
  const previous=survey();previous.materials=[row]
  const [,changes]=model.materialComparisonTables(previous,plan,'До','После')
  assert.match(changes.rows[0][0],/единица материала/)
  assert.equal(changes.rows[0][4],'м² / не задана → кг')
  assert.equal(changes.rows[0].at(-1),0)
})

test('закупка показывает расход с запасом и фактическое количество в целых упаковках',()=>{
  const plan=survey()
  const common={id:'mix',room:'room',surface:'floor',name:'Смесь',zone:0,usage:2,waste:10,pack:25,price:500}
  plan.materials=[{...common,unit:'кг'},{...common,id:'legacy'},{...common,id:'lost',room:'removed',unit:'кг'}]
  const table=model.workDataTables(plan,[]).find(t=>t.name==='Закупка по позициям')
  assert.deepEqual(Array.from(table.rows[0].slice(2)),['кг',26.4,25,2,50,1000,''])
  assert.deepEqual(Array.from(table.rows[1].slice(2)),['Не задана',26.4,25,2,50,1000,'Уточнить единицу'])
  assert.equal(table.rows[2][3],null)
  assert.equal(table.rows[2][6],null)
  assert.equal(table.rows[2][7],0)
  assert.match(table.rows[2][8],/удалено/)
  assert.equal(model.workDataTables(plan,[]).find(t=>t.name==='Итоги').rows[2][1],2000)
  assert.ok(!model.workDataTables(survey(),[]).some(t=>t.name==='Закупка по позициям'))
})
test('единицы материала переживают резервную копию, неизвестные единицы не принимаются',()=>{
  const plan=survey()
  const common={id:'mix',room:'room',surface:'floor',name:'Смесь',zone:0,usage:2,waste:10,pack:25,price:500}
  plan.materials=[{...common,unit:'кг'},{...common,id:'legacy'}]
  const backup=JSON.parse(JSON.stringify(model.makePlanBackup({name:'Контроль',apartmentPlan:plan})))
  const restored=model.checkPlanBackup(backup).active.plan
  assert.equal(restored.materials[0].unit,'кг')
  assert.equal(restored.materials[1].unit,undefined)
  backup.active.plan.materials[0].unit='invalid'
  assert.throws(()=>model.checkPlanBackup(backup))
})

test('сводная закупка объединяет одинаковую фасовку без изменения округления и не смешивает единицы',()=>{
  const plan=survey()
  const common={id:'m1',room:'room',surface:'floor',name:'Смесь',zone:0,usage:2,waste:10,pack:25,price:500,unit:'кг'}
  plan.materials=[common,{...common,id:'m2',zone:1},{...common,id:'m3',pack:10},{...common,id:'m4',unit:'л'}]
  const materials=model.materialLines(plan)
  const spec=model.procurementGroups(materials)
  assert.equal(spec.blocked.length,0)
  assert.deepEqual(Array.from(spec.rows,g=>Array.from([g.unit,g.pack,g.packs,g.purchased])),[['кг',25,3,75],['кг',10,3,30],['л',25,2,50]])
  const shared=model.supplierSpecification(materials)
  assert.deepEqual(Array.from(Object.keys(shared[0])),['name','unit','pack','packs'])
  assert.equal(shared[0].packs,3)
  assert.equal(model.supplierTable(shared).rows[0][4],75)
  const tables=model.workDataTables(plan,[['Работы','Кухня','Операция','м²',1,10.01,10.01]])
  const summary=tables.find(t=>t.name==='Сводная смета')
  assert.equal(summary.rows[3][1],4010.01)
  plan.materials.push({...common,id:'bad',unit:undefined})
  assert.throws(()=>model.supplierSpecification(model.materialLines(plan)),/Уточните/)
  const incomplete=model.workDataTables(plan,null).find(t=>t.name==='Сводная смета')
  assert.equal(incomplete.rows[0][1],null)
  assert.equal(incomplete.rows[3][1],null)
  assert.equal(incomplete.rows[6][1],1)
})

test('сводная смета не выдаёт частичный расчёт за полный и отличает бесплатную работу от неизвестной цены',()=>{
  const plan=survey()
  const common={id:'m1',room:'room',surface:'floor',name:'Смесь',zone:0,usage:2,waste:10,pack:25,price:500,unit:'кг'}
  plan.materials=[common,{...common,id:'bad',room:'removed'}]
  const works=[['Работы','Кухня','Обмер','м²',1,0,0],['Работы','Кухня','Монтаж','м²',1,null,null]]
  const summary=model.workDataTables(plan,works).find(t=>t.name==='Сводная смета')
  assert.deepEqual(Array.from(summary.rows,r=>r[1]),[0,1000,1000,null,1,1,1,'Неполная смета — уточните данные'])
  assert.throws(()=>model.supplierSpecification(model.materialLines(plan)),/Уточните/)
  const tiny={...common,qty:0.001,required:0.001,pack:1e8,packs:0,purchased:0}
  assert.equal(model.procurementGroups([tiny]).blocked.length,1)
})

test('этап 6: оригинальные модели нового каталога сохраняют габариты, поворот и копию',()=>{
  const plan=survey()
  const items=['Стул','Комод','Тумба','Кухонный модуль']
  const all=items.map((name,i)=>{
    const item={id:'new'+i,room:'room',from:'n0',to:null,dx:2,dy:1.5,sheet:'furniture',name,w:.8,d:.6,height:.9,angle:90,group:''}
    const faces=model.fixtureModelFaces(item,{x:2,y:1.5})
    const points=faces.flatMap(f=>f.points)
    assert.ok(faces.length>5)
    assert.deepEqual([0,1,2].map(axis=>[Math.round(Math.min(...points.map(p=>p[axis]))*1000),Math.round(Math.max(...points.map(p=>p[axis]))*1000)]),[[1700,2300],[1100,1900],[0,900]])
    return {item,faces}
  })
  assert.equal(new Set(all.map(({faces})=>JSON.stringify(faces))).size,items.length)
  plan.fixtures=all.map(({item})=>item)
  const restored=model.checkPlanBackup(JSON.parse(JSON.stringify(model.makePlanBackup({name:'Контроль',apartmentPlan:plan})))).active.plan
  assert.deepEqual(Array.from(restored.fixtures,f=>f.name),items)
})
test('этап 6: визуальный свет совместим со старыми планами и сохраняется в ревизии независимо от черновика',()=>{
  const plan=survey(),room=plan.rooms[0]
  assert.equal(model.roomPreviewLight(room),'neutral')
  assert.equal(model.previewLightColor('#aabbcc','neutral'),'#aabbcc')
  assert.equal(model.previewLightColor('#ffffff','warm'),'#fff0c2')
  assert.equal(model.previewLightColor('#ffffff','evening'),'#a8b8d4')
  assert.equal(model.previewLightColor('#123456','invalid'),'#123456')
  room.previewLight='warm'
  const snapshot=model.compactSheetPlan(plan)
  room.previewLight='evening'
  assert.equal(model.roomPreviewLight(snapshot.rooms[0]),'warm')
  const backup=JSON.parse(JSON.stringify(model.makePlanBackup({name:'Контроль',apartmentPlan:snapshot})))
  assert.equal(model.checkPlanBackup(backup).active.plan.rooms[0].previewLight,'warm')
  backup.active.plan.rooms[0].previewLight='invalid'
  assert.throws(()=>model.checkPlanBackup(backup))
})
test('этап 6: светильник использует привязку, отметку и поворот 2D, потерянная точка не рисуется',()=>{
  const plan=survey()
  const fixture={id:'light',room:'room',from:'n0',to:null,dx:2,dy:1.5,sheet:'power',name:'Светильник',w:.4,d:.2,angle:90,height:2.5,group:''}
  const face=model.fixtureLightFace(plan,fixture)
  assert.equal(face.light,'light')
  assert.deepEqual([0,1,2].map(axis=>[Math.round(Math.min(...face.points.map(p=>p[axis]))*1000),Math.round(Math.max(...face.points.map(p=>p[axis]))*1000)]),[[1900,2100],[1300,1700],[2500,2500]])
  assert.equal(model.fixtureLightFace(plan,{...fixture,height:3}),null)
  assert.equal(model.fixtureLightFace(plan,{...fixture,from:'lost'}),null)
  assert.equal(model.fixtureLightFace(plan,{...fixture,name:'Розетка'}),null)
})

test('масштаб 3D сохраняет центр, ограничен диапазоном 50–300% и не изменяет исходную рамку',()=>{
  const base=[-1.2,-.75,2.4,1.5]
  assert.deepEqual(Array.from(model.previewZoomBox(base,100)),base)
  assert.deepEqual(Array.from(model.previewZoomBox(base,200)),[-.6,-.375,1.2,.75])
  assert.deepEqual(Array.from(model.previewZoomBox(base,50)),[-2.4,-1.5,4.8,3])
  assert.deepEqual(Array.from(model.previewZoomBox(base,1)),Array.from(model.previewZoomBox(base,50)))
  assert.deepEqual(Array.from(model.previewZoomBox(base,999)),Array.from(model.previewZoomBox(base,300)))
  assert.deepEqual(Array.from(model.previewZoomBox(base,NaN)),base)
  assert.deepEqual(base,[-1.2,-.75,2.4,1.5])
})
test('масштаб и сброс 3D работают в черновике и ревизии без изменения геометрии или настроек',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D,previewZoomBox})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=survey()
    plan.rooms[0].previewLight='warm'
    const original=JSON.stringify(plan),stage=element('section')
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg')
    const zoom=nodes.find(n=>n.attrs?.['aria-label']==='Масштаб вида')
    const angle=nodes.find(n=>n.type==='range'&&n!==zoom)
    const view=nodes.find(n=>n.tag==='select')
    const reset=nodes.find(n=>n.textContent==='Сбросить поворот и масштаб')
    const initial=svg.getAttribute('viewBox').split(' ').map(Number)
    const polygons=Array.from(svg.children,p=>p.getAttribute('points'))
    zoom.value='200';zoom.oninput()
    assert.deepEqual(svg.getAttribute('viewBox').split(' ').map(Number),Array.from(camera.previewZoomBox(initial,200)))
    assert.deepEqual(Array.from(svg.children,p=>p.getAttribute('points')),polygons)
    assert.equal(zoom.attrs['aria-valuetext'],'200 %')
    angle.value='-20';view.value='inside';view.onchange()
    assert.deepEqual(svg.getAttribute('viewBox').split(' ').map(Number),[-.6,-.375,1.2,.75])
    reset.onclick()
    assert.equal(angle.value,'35');assert.equal(zoom.value,'100');assert.equal(view.value,'inside')
    assert.deepEqual(svg.getAttribute('viewBox').split(' ').map(Number),[-1.2,-.75,2.4,1.5])
    assert.equal(JSON.stringify(plan),original)
  }
})

test('текстуры имеют безопасный однотонный fallback и сохраняются в резервной копии и ревизии',()=>{
  const plan=survey(),room=plan.rooms[0]
  assert.equal(model.roomPreviewTexture(room,'floor'),'solid')
  room.finishTextures={floor:'wood',walls:'tile',ceiling:'concrete'}
  const before=JSON.stringify(model.workDataTables(plan,[])),snapshot=model.compactSheetPlan(plan)
  room.finishTextures.floor='solid'
  assert.equal(model.roomPreviewTexture(snapshot.rooms[0],'floor'),'wood')
  assert.equal(JSON.stringify(model.workDataTables(plan,[])),before)
  const backup=JSON.parse(JSON.stringify(model.makePlanBackup({name:'Контроль',apartmentPlan:snapshot})))
  assert.deepEqual(model.checkPlanBackup(backup).active.plan.rooms[0].finishTextures,{floor:'wood',walls:'tile',ceiling:'concrete'})
  backup.active.plan.rooms[0].finishTextures.floor='url(https://example.test/x)'
  assert.throws(()=>model.checkPlanBackup(backup))
  assert.equal(model.roomPreviewTexture(backup.active.plan.rooms[0],'floor'),'solid')
  backup.active.plan.rooms[0].finishTextures={other:'wood'}
  assert.throws(()=>model.checkPlanBackup(backup))
})
test('3D рисует встроенные текстуры поверхностей, сохраняет геометрию и не копит SVG определения',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  const plan=survey(),stage=element('section')
  camera.drawSheet3D(stage,plan,'room',true)
  const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),select=nodes.find(n=>n.attrs?.['aria-label']==='Текстура: Пол')
  const view=nodes.find(n=>n.tag==='select')
  const points=()=>svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points)
  const original=points(),box=svg.attrs.viewBox
  assert.equal(svg.children.filter(n=>n.tag==='defs').length,0)
  select.value='wood';select.onchange()
  assert.equal(plan.rooms[0].finishTextures.floor,'wood')
  assert.deepEqual(points(),original);assert.equal(svg.attrs.viewBox,box)
  const floor=()=>svg.children.find(n=>n.attrs['data-3d-surface']==='floor')
  assert.equal(floor().attrs['data-3d-texture'],'wood')
  assert.match(floor().attrs.fill,/^url\(#preview-texture-\d+-\d+\)$/)
  const defs=()=>svg.children.filter(n=>n.tag==='defs')
  assert.equal(defs().length,1)
  assert.equal(floor().attrs.fill,'url(#'+defs()[0].children[0].attrs.id+')')
  select.value='tile';select.onchange();assert.equal(defs().length,1)
  select.value='solid';select.onchange();assert.equal(defs().length,0)
  assert.equal(floor().attrs['data-3d-texture'],undefined)
  assert.equal(floor().attrs.fill,'#d5c6a9')
  plan.rooms[0].finishTextures={floor:'wood',walls:'tile',ceiling:'concrete'}
  view.value='inside';view.onchange()
  const polygons=svg.children.filter(n=>n.tag==='polygon')
  for(const [surface,texture] of Object.entries(plan.rooms[0].finishTextures))
    assert.ok(polygons.some(n=>n.attrs['data-3d-surface']===surface && n.attrs['data-3d-texture']===texture))
  const archived=element('section'),before=JSON.stringify(plan)
  camera.drawSheet3D(archived,plan,'room',false)
  const archiveNodes=descendants(archived)
  assert.ok(!archiveNodes.some(n=>n.attrs?.['aria-label']==='Текстура: Пол'))
  assert.ok(archiveNodes.some(n=>n.attrs?.['data-3d-texture']==='wood'))
  const archiveIds=archiveNodes.filter(n=>n.tag==='pattern').map(n=>n.attrs.id)
  assert.ok(!descendants(stage).some(n=>n.tag==='pattern'&&archiveIds.includes(n.attrs.id)))
  assert.equal(JSON.stringify(plan),before)
})

test('камера перемещается относительно поворота и не пересекает стену или выемку вогнутого контура',()=>{
  const ring=survey().rooms[0].points
  const center=model.previewCameraStart(ring)
  assert.deepEqual({...center},{x:2,y:1.5})
  assert.deepEqual({...model.previewCameraStep(ring,center,0,'forward')},{x:2,y:1.75})
  assert.deepEqual({...model.previewCameraStep(ring,center,90,'forward')},{x:2.25,y:1.5})
  assert.deepEqual({...model.previewCameraStep(ring,center,0,'left')},{x:1.75,y:1.5})
  assert.equal(model.previewCameraStep(ring,{x:3.9,y:1},0,'right'),null)
  assert.equal(model.previewCameraStep(ring,{x:3.7,y:1},0,'right')?.x,3.95)
  // Two valid endpoints separated by a narrow exterior notch.
  const concave=[[0,0],[4,0],[4,4],[2.1,4],[2.1,1],[1.9,1],[1.9,4],[0,4]].map(([x,y])=>({x,y}))
  for(const contour of [concave,concave.slice().reverse()]){
    const initial=model.previewCameraStart(contour)
    assert.ok(initial && model.sheetPointInside(initial,contour) && model.cameraClearance(initial,contour)>0,'initial position must be strictly inside')
    assert.ok(model.sheetPointInside({x:1.875,y:2},contour),'start of crossing test')
    assert.ok(model.sheetPointInside({x:2.125,y:2},contour),'end of crossing test')
    assert.equal(model.previewCameraStep(contour,{x:1.875,y:2},0,'right'),null)
  }
  assert.equal(model.previewCameraStep(ring,center,NaN,'forward'),null)
  assert.equal(model.previewCameraStep(ring,center,0,'invalid'),null)
})
test('перемещение камеры доступно только внутри, меняет проекцию и сбрасывается без изменения проекта',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=survey(),original=JSON.stringify(plan),stage=element('section')
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select')
    const movement=nodes.find(n=>n.tag==='fieldset'),forward=nodes.find(n=>n.textContent==='Вперёд')
    const reset=nodes.find(n=>n.textContent==='Вернуть камеру в начальную точку')
    const status=movement.children.find(n=>n.attrs.role==='status')
    const points=()=>svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points)
    assert.equal(movement.hidden,true)
    const overview=points();forward.onclick();assert.deepEqual(points(),overview)
    view.value='inside';view.onchange()
    assert.equal(movement.hidden,false)
    const initial=points(),box=svg.attrs.viewBox
    forward.onclick()
    assert.notDeepEqual(points(),initial);assert.equal(svg.attrs.viewBox,box)
    const moved=points()
    view.value='overview';view.onchange();view.value='inside';view.onchange()
    assert.deepEqual(points(),moved)
    for(let i=0;i<30;i++)forward.onclick()
    assert.match(status.textContent,/Стена или граница/)
    const stopped=points();forward.onclick();assert.deepEqual(points(),stopped)
    reset.onclick();assert.deepEqual(points(),initial)
    assert.match(status.textContent,/X 0 см, Y 0 см/)
    assert.equal(JSON.stringify(plan),original)
  }
})

test('высота камеры ограничена помещением, а наклон поворачивает глубину и вертикаль до отсечения',()=>{
  const normal=model.previewEyeBounds(2.7)
  assert.deepEqual({...normal},{min:.5,max:2,initial:1.6})
  for(const h of [.001,.8,1.5,2.7,20]){
    const b=model.previewEyeBounds(h)
    assert.ok(b.min>0 && b.min<=b.initial && b.initial<=b.max && b.max<h)
    assert.equal(model.previewCameraValue('999',b.min,b.max,b.initial),b.max)
    assert.equal(model.previewCameraValue('-999',b.min,b.max,b.initial),b.min)
    assert.equal(model.previewCameraValue('bad',b.min,b.max,b.initial),b.initial)
    assert.equal(model.previewCameraValue('',b.min,b.max,b.initial),b.initial)
  }
  const camera={x:1,y:2},eye=1.6,p=[1,4,1.6]
  assert.deepEqual(Array.from(model.previewCameraLocal(p,camera,eye,1,0,1,0)),[0,0,2])
  const c=Math.SQRT1_2,s=Math.SQRT1_2
  const up=model.previewCameraLocal(p,camera,eye,1,0,c,s)
  const down=model.previewCameraLocal(p,camera,eye,1,0,c,-s)
  assert.ok(Math.abs(up[1]/up[2]-1)<1e-10)
  assert.ok(Math.abs(down[1]/down[2]+1)<1e-10)
  const aheadUp=model.previewCameraLocal([1,4,3.6],camera,eye,1,0,c,s)
  assert.ok(Math.abs(aheadUp[1])<1e-10 && aheadUp[2]>2)
  const raised=model.previewCameraLocal(p,camera,2,1,0,1,0)
  assert.ok(Math.abs(raised[1]-.4)<1e-10 && raised[2]===2)
})
test('высота и наклон камеры работают только во внутреннем виде и не изменяют проект или масштаб',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const frames=[]
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone,requestAnimationFrame:fn=>{frames.push(fn);return frames.length}})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  const flush=()=>{while(frames.length)frames.shift()()}
  for(const editable of [true,false]){
    const plan=survey(),original=JSON.stringify(plan),stage=element('section')
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select')
    const height=nodes.find(n=>n.attrs?.['aria-label']==='Высота камеры, м')
    const pitch=nodes.find(n=>n.attrs?.['aria-label']==='Вертикальный угол обзора, °')
    const zoom=nodes.find(n=>n.attrs?.['aria-label']==='Масштаб вида')
    const panel=nodes.find(n=>n.tag==='fieldset' && n.children[0].textContent==='Высота и наклон камеры')
    const reset=nodes.find(n=>n.textContent==='Сбросить высоту и наклон')
    const points=()=>svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points)
    const finite=()=>points().every(s=>s.split(/[ ,]+/).every(v=>Number.isFinite(Number(v))))
    assert.equal(panel.hidden,true)
    const overview=points();pitch.oninput();assert.equal(frames.length,0);assert.deepEqual(points(),overview)
    view.value='inside';view.onchange()
    assert.equal(panel.hidden,false)
    assert.equal(height.value,'1.6');assert.equal(pitch.value,'0')
    assert.equal(height.attrs['aria-valuetext'],'1.60 м')
    zoom.value='200';zoom.oninput();const box=svg.attrs.viewBox,initial=points()
    height.value='1';height.oninput();flush()
    assert.notDeepEqual(points(),initial);assert.equal(height.attrs['aria-valuetext'],'1.00 м')
    const lower=points()
    pitch.value='45';pitch.oninput();pitch.oninput();assert.equal(frames.length,1);flush()
    assert.notDeepEqual(points(),lower);assert.ok(finite());assert.equal(svg.attrs.viewBox,box)
    pitch.value='-45';pitch.oninput();flush();assert.ok(finite())
    const tilted=points()
    view.value='overview';view.onchange();assert.deepEqual(points(),overview);assert.equal(panel.hidden,true)
    view.value='inside';view.onchange();assert.deepEqual(points(),tilted)
    reset.onclick();assert.deepEqual(points(),initial);assert.equal(svg.attrs.viewBox,box)
    assert.equal(height.value,'1.6');assert.equal(pitch.value,'0')
    assert.equal(JSON.stringify(plan),original)
  }
})

test('коллизии камеры используют повернутые габариты и весь отрезок, включая касание и короткие препятствия',()=>{
  const plan=survey()
  const common={id:'f',room:'room',from:'n0',to:null,dx:2,dy:1.5,sheet:'furniture',name:'Стол',w:1.2,d:.2,height:.7,angle:90,group:''}
  plan.fixtures=[common,{...common,id:'bath',sheet:'water',name:'Ванна',dx:1},
    {...common,id:'socket',sheet:'power',name:'Розетка'},
    {...common,id:'pipe',sheet:'water',name:'Холодная вода'},
    {...common,id:'lost',from:'removed'},{...common,id:'other',room:'other'}]
  const obstacles=model.previewCameraObstacles(plan,'room')
  assert.deepEqual(Array.from(obstacles,o=>o.name),['Стол','Ванна'])
  const [o]=obstacles
  assert.ok(model.previewObstacleHit(o,{x:2,y:1},{x:2,y:1}))
  assert.equal(model.previewObstacleHit(o,{x:2.4,y:1.5},{x:2.4,y:1.5}),false)
  assert.ok(model.previewObstacleHit(o,{x:1.7,y:1.5},{x:2.3,y:1.5}))
  assert.ok(model.previewObstacleHit(o,{x:2.15,y:1.5},{x:2.15,y:1.5}))
  assert.equal(model.previewObstacleHit(o,{x:2.16,y:1.5},{x:2.16,y:1.5}),false)
  const tiny={center:{x:1,y:1},cos:1,sin:0,halfW:.06,halfD:.06}
  const a={x:.875,y:1},b={x:1.125,y:1}
  assert.equal(model.previewObstacleHit(tiny,a,a),false)
  assert.equal(model.previewObstacleHit(tiny,b,b),false)
  assert.ok(model.previewObstacleHit(tiny,a,b))
  const diagonal={center:{x:0,y:0},cos:Math.SQRT1_2,sin:Math.SQRT1_2,halfW:.6,halfD:.1}
  assert.ok(model.previewObstacleHit(diagonal,{x:.3,y:.3},{x:.3,y:.3}))
  assert.equal(model.previewObstacleHit(diagonal,{x:.3,y:-.3},{x:.3,y:-.3}),false)
})
test('начальная позиция камеры свободна; полностью занятый контур не допускает перемещение',()=>{
  const ring=survey().rooms[0].points
  const obstacle={center:{x:2,y:1.5},cos:1,sin:0,halfW:.6,halfD:.6}
  const free=model.previewCameraFreeStart(ring,[obstacle])
  assert.ok(free && model.sheetPointInside(free,ring))
  assert.equal(model.previewObstacleHit(obstacle,free,free),false)
  assert.ok(model.cameraClearance(free,ring)>=.05-1e-9)
  assert.deepEqual({...model.previewCameraFreeStart(ring,[])},{x:2,y:1.5})
  assert.equal(model.previewCameraFreeStart(ring,[{...obstacle,halfW:3,halfD:3}]),null)
})
test('камера останавливается перед мебелью и сантехникой независимо от высоты, а сброс сохраняет свободную точку',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone,requestAnimationFrame:fn=>{fn();return 1}})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const [sheet,name,editable] of [['furniture','Стол',true],['water','Ванна',false]]){
    const plan=survey()
    const fixture={id:'f',room:'room',from:'n0',to:null,dx:2,dy:2,sheet,name,w:.4,d:.2,height:.6,angle:0,group:''}
    plan.fixtures=[fixture]
    const original=JSON.stringify(plan),stage=element('section')
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select')
    const angle=nodes.find(n=>n.type==='range')
    const forward=nodes.find(n=>n.textContent==='Вперёд'),back=nodes.find(n=>n.textContent==='Назад')
    const reset=nodes.find(n=>n.textContent==='Вернуть камеру в начальную точку')
    const status=nodes.find(n=>n.attrs?.role==='status')
    const points=()=>svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points)
    angle.value='0';view.value='inside';view.onchange()
    const initial=points()
    forward.onclick()
    const moved=points();assert.notDeepEqual(moved,initial)
    forward.onclick();assert.deepEqual(points(),moved);assert.match(status.textContent,new RegExp('Препятствие: '+name))
    back.onclick();assert.deepEqual(points(),initial)
    forward.onclick();reset.onclick();assert.deepEqual(points(),initial)
    assert.match(status.textContent,/X 0 см, Y 0 см/)
    assert.equal(JSON.stringify(plan),original)
    fixture.dy=1.5;fixture.w=6;fixture.d=6
    const blocked=element('section')
    camera.drawSheet3D(blocked,plan,'room',editable)
    const blockedNodes=descendants(blocked)
    const blockedView=blockedNodes.find(n=>n.tag==='select')
    blockedView.value='inside';blockedView.onchange()
    assert.equal(blockedNodes.find(n=>n.textContent==='Вперёд').disabled,true)
    assert.match(blockedNodes.find(n=>n.attrs?.role==='status').textContent,/Не найдена свободная/)
  }
})

function twoRoomDoorPlan(){
  const plan=survey(),[a,b]=plan.rooms[0].points
  plan.rooms.push({id:'hall',name:'Холл',height:2.4,closed:true,points:[b,a,{x:0,y:-3,node:'ha'},{x:4,y:-3,node:'hb'}]})
  Object.assign(plan.openings[0],{kind:'door',offset:1.55,w:.9,h:2.1,sill:0})
  plan.wallWidths={'n0|n1':200}
  return plan
}
test('переход только по общей двери: толщина, обратный обход, высота, подход и препятствия',()=>{
  const plan=twoRoomDoorPlan()
  for(const side of [undefined,{'n0|n1':'n0'},{'n0|n1':'n1'}]){
    plan.wallSides=side
    for(let i=0;i<2;i++){
      const portals=model.previewDoorPortals(plan,'room')
      assert.equal(portals.length,1)
      const p=portals[0],reverse=model.previewDoorPortals(plan,'hall')[0]
      assert.equal(p.target,'hall');assert.equal(reverse.target,'room')
      assert.ok(Math.abs(p.from.point.y-p.to.point.y-.5)<1e-8)
      assert.ok(Math.abs(p.from.point.x-2)<1e-8)
      assert.ok(model.sheetPointInside(p.to.point,p.to.ring))
      assert.ok(model.previewDoorPassage(p,p.from.point,1.6,[],[]).point)
      assert.ok(model.previewDoorPassage(reverse,reverse.from.point,1.6,[],[]).point)
      assert.match(model.previewDoorPassage(p,{x:2,y:1.5},1.6,[],[]).issue,/Подойдите/)
      assert.match(model.previewDoorPassage(p,p.from.point,2.1,[],[]).issue,/Опустите/)
      const blocked={center:p.to.point,cos:1,sin:0,halfW:.3,halfD:.3,name:'Тумба'}
      assert.match(model.previewDoorPassage(p,p.from.point,1.6,[],[blocked]).issue,/Тумба/)
      assert.match(model.previewDoorPassage(p,p.from.point,1.6,[{...blocked,center:p.from.point}],[]).issue,/Тумба/)
      plan.rooms[1].points.reverse()
    }
  }
  const door=plan.openings[0]
  door.kind='window';assert.equal(model.previewDoorPortals(plan,'room').length,0)
  door.kind='door';door.w=.1;assert.equal(model.previewDoorPortals(plan,'room').length,0)
  door.w=.9;door.offset=4;assert.equal(model.previewDoorPortals(plan,'room').length,0)
  door.offset=1.55;plan.rooms[1].closed=false;assert.equal(model.previewDoorPortals(plan,'room').length,0)
})
test('дверной переход обновляет помещение, отделку и высоту, работает в черновике и ревизии без изменения плана',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=twoRoomDoorPlan(),stage=element('section'),visits=[]
    plan.rooms[1].finishTextures={floor:'wood'}
    const original=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,'room',editable,id=>visits.push(id))
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select')
    const angle=nodes.find(n=>n.type==='range'),back=nodes.find(n=>n.textContent==='Назад')
    const panel=nodes.find(n=>n.tag==='fieldset'&&n.children[0].textContent==='Переход через дверь')
    const status=nodes.find(n=>n.attrs?.role==='status')
    const door=()=>descendants(panel).find(n=>n.tag==='button')
    assert.equal(panel.hidden,true)
    view.value='inside';angle.value='0';view.onchange()
    assert.equal(panel.hidden,false)
    const box=svg.attrs.viewBox
    door().onclick();assert.match(status.textContent,/Подойдите/);assert.deepEqual(visits,[])
    for(let i=0;i<4;i++)back.onclick()
    door().onclick()
    assert.deepEqual(visits,['hall'])
    assert.match(svg.attrs['aria-label'],/Холл/);assert.equal(svg.attrs.viewBox,box)
    assert.match(status.textContent,/Переход выполнен: Холл/)
    if(editable)assert.equal(nodes.find(n=>n.attrs?.['aria-label']==='Текстура: Пол').value,'wood')
    assert.equal(nodes.find(n=>n.attrs?.['aria-label']==='Высота камеры, м').max,'2')
    assert.match(door().textContent,/Кухня/)
    door().onclick()
    assert.deepEqual(visits,['hall','room'])
    assert.match(svg.attrs['aria-label'],/Кухня/)
    assert.equal(JSON.stringify(plan),original)
  }
})

test('соседняя сцена отсекается обеими гранями проёма, включая толщину стены и косой взгляд',()=>{
  const plan=twoRoomDoorPlan(),p=model.previewDoorPortals(plan,'room')[0]
  const eye=1.6,camera={x:1.6,y:1.5},clip=model.previewPortalClip(p,camera,eye)
  const polygon=[[-10,-2,-10],[10,-2,-10],[10,-2,10],[-10,-2,10]]
  const clipped=clip(polygon)
  assert.ok(clipped.length>=3)
  for(const point of clipped)for(const side of [p.from,p.to]){
    const k=(side.boundary.y-camera.y)/(point[1]-camera.y)
    const x=camera.x+k*(point[0]-camera.x),z=eye+k*(point[2]-eye)
    assert.ok(x>=1.55-1e-8&&x<=2.45+1e-8)
    assert.ok(z>=-1e-8&&z<=2.1+1e-8)
  }
  assert.equal(clip([[0,-1,0],[.1,-1,0],[.1,-1,.1],[0,-1,.1]]).length,0)
  assert.equal(clip([[1.8,.2,0],[2.2,.2,0],[2.2,.2,1],[1.8,.2,1]]).length,0)
  assert.equal(model.previewPortalClip(p,{x:2,y:-1},eye),null)
  const reverse=model.previewDoorPortals(plan,'hall')[0]
  assert.ok(model.previewPortalClip(reverse,{x:2,y:-1.5},eye)([[1,2,0],[3,2,0],[3,2,2],[1,2,2]]).length>=3)
})
test('вид через дверь показывает соседнюю отделку и мебель до перехода, исчезает при повороте и не меняет план',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=twoRoomDoorPlan(),stage=element('section'),visits=[]
    plan.rooms[1].finishTextures={floor:'wood'}
    plan.fixtures=[{id:'neighbor',room:'hall',from:'n1',to:null,dx:-2,dy:-1.5,sheet:'furniture',name:'Стол',w:.5,d:.5,height:.8,angle:0,group:''},
      {id:'hidden',room:'hall',from:'n1',to:null,dx:-3.8,dy:-.4,sheet:'furniture',name:'Стул',w:.2,d:.2,height:.8,angle:0,group:''}]
    const original=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,'room',editable,id=>visits.push(id))
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select'),angle=nodes.find(n=>n.type==='range')
    const visible=()=>svg.children.filter(n=>n.attrs['data-3d-portal'])
    assert.equal(visible().length,0)
    angle.value='180';view.value='inside';view.onchange()
    const aperture=visible()
    assert.ok(aperture.length>0)
    assert.ok(aperture.some(n=>n.attrs['data-3d-floor']==='hall'&&n.attrs['data-3d-texture']==='wood'))
    assert.ok(aperture.some(n=>n.attrs['data-3d-fixture']==='neighbor'))
    assert.ok(!aperture.some(n=>n.attrs['data-3d-fixture']==='hidden'))
    assert.ok(aperture.every(n=>n.attrs['data-3d-portal']==='window'))
    assert.ok(aperture.every(n=>n.attrs.points.split(/[ ,]+/).every(x=>Number.isFinite(Number(x)))))
    assert.equal(svg.children.filter(n=>n.tag==='defs').length,1)
    view.onchange();assert.equal(svg.children.filter(n=>n.tag==='defs').length,1)
    angle.value='0';view.onchange();assert.equal(visible().length,0)
    angle.value='180';view.onchange();assert.ok(visible().length>0)
    view.value='overview';view.onchange();assert.equal(visible().length,0)
    assert.deepEqual(visits,[])
    assert.equal(JSON.stringify(plan),original)
  }
})

test('створка сохраняет петлю и ширину, препятствие и сектор поворота учитывают обе стороны и направление обхода',()=>{
  const plan=twoRoomDoorPlan(),door=plan.openings[0]
  for(const hinge of ['from','to'])for(const swing of [1,-1]){
    door.hinge=hinge;door.swing=swing
    const a=model.room3DGeometry(plan,plan.rooms[0]),b=model.room3DGeometry(plan,plan.rooms[1])
    const leaves=[...a.doors,...b.doors]
    assert.equal(leaves.length,1)
    const leaf=leaves[0],[h,o]=leaf.points,[,c]=leaf.closedPoints
    assert.deepEqual(Array.from(leaf.closedPoints[0]),Array.from(h))
    assert.ok(Math.abs(Math.hypot(o[0]-h[0],o[1]-h[1])-.9)<1e-8)
    assert.ok(Math.abs(Math.hypot(c[0]-h[0],c[1]-h[1])-.9)<1e-8)
    const obstacle=model.previewDoorLeafObstacle(leaf)
    const mid={x:(h[0]+o[0])/2,y:(h[1]+o[1])/2}
    assert.ok(model.previewObstacleHit(obstacle,{x:mid.x-.15,y:mid.y},{x:mid.x+.15,y:mid.y}))
    const swept={x:h[0]+(o[0]-h[0]+c[0]-h[0])*.4,y:h[1]+(o[1]-h[1]+c[1]-h[1])*.4}
    assert.ok(model.previewDoorSweepHit(leaf,swept))
    assert.equal(model.previewDoorSweepHit(leaf,{x:10,y:10}),false)
    for(const scene of [a,b]){
      const closed=model.previewSceneLeaves(scene,new Set([door.id]))
      assert.equal(closed.length,1)
      assert.ok(Math.abs(closed[0].points[0][1]-closed[0].points[1][1])<1e-8)
    }
    plan.rooms[1].points.reverse()
  }
})
test('дверь закрывает соседнюю сцену и проход, открывается с обеих сторон, створка блокирует движение и поворот при камере',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=twoRoomDoorPlan(),stage=element('section'),visits=[]
    const original=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,'room',editable,id=>visits.push(id))
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select'),angle=nodes.find(n=>n.type==='range')
    const status=nodes.find(n=>n.attrs?.role==='status')
    const toggle=()=>descendants(stage).find(n=>n.attrs?.['data-door-toggle']==='window')
    const passage=()=>descendants(stage).find(n=>n.tag==='button'&&n.textContent.startsWith('Через П'))
    const move=name=>nodes.find(n=>n.textContent===name).onclick()
    const visible=()=>svg.children.filter(n=>n.attrs['data-3d-portal'])
    const leaves=()=>svg.children.filter(n=>n.attrs['data-3d-door']==='window'&&!n.attrs['data-3d-portal'])
    angle.value='180';view.value='inside';view.onchange()
    assert.ok(visible().length>0)
    toggle().onclick();assert.equal(toggle().attrs['aria-pressed'],'true')
    assert.equal(visible().length,0);assert.ok(leaves().some(n=>n.attrs['data-3d-door-state']==='closed'))
    for(let i=0;i<4;i++)move('Вперёд')
    passage().onclick();assert.match(status.textContent,/Дверь закрыта/);assert.deepEqual(visits,[])
    // Move back out of the swept sector before opening.
    move('Назад');move('Назад');move('Назад')
    toggle().onclick();assert.equal(toggle().attrs['aria-pressed'],'false');assert.ok(visible().length>0)
    for(let i=0;i<3;i++)move('Вперёд')
    // At x=2, y=.5: in the open leaf's sweep, but not inside the leaf itself.
    toggle().onclick();assert.match(status.textContent,/зоне поворота/);assert.equal(toggle().attrs['aria-pressed'],'false')
    move('Вправо');move('Вправо')
    assert.match(status.textContent,/Препятствие: дверь/)
    move('Влево')
    passage().onclick();assert.deepEqual(visits,['hall'])
    assert.equal(toggle().attrs['aria-pressed'],'false')
    toggle().onclick();assert.equal(toggle().attrs['aria-pressed'],'true')
    passage().onclick();assert.deepEqual(visits,['hall'])
    toggle().onclick();passage().onclick();assert.deepEqual(visits,['hall','room'])
    assert.equal(toggle().attrs['aria-pressed'],'false')
    assert.equal(JSON.stringify(plan),original)
  }
})

test('сектор створки пересекает повёрнутые габариты, в том числе между конечными положениями, но не полный круг',()=>{
  const plan=twoRoomDoorPlan(),door=plan.openings[0]
  for(const hinge of ['from','to'])for(const swing of [1,-1]){
    door.hinge=hinge;door.swing=swing
    const leaf=plan.rooms.flatMap(r=>model.room3DGeometry(plan,r).doors)[0]
    const [h,o]=leaf.points,[,c]=leaf.closedPoints
    const at=(u,v)=>({x:h[0]+u*(c[0]-h[0])+v*(o[0]-h[0]),y:h[1]+u*(c[1]-h[1])+v*(o[1]-h[1])})
    const item={w:.08,d:.08,height:.1,angle:37}
    assert.ok(model.previewDoorFixtureHit(leaf,item,at(.4,.4)))
    assert.equal(model.previewDoorFixtureHit(leaf,item,at(-.4,.4)),false)
    assert.equal(model.previewDoorFixtureHit(leaf,item,at(.85,.85)),false)
    assert.equal(model.previewDoorFixtureHit(leaf,{...item,height:0},at(.4,.4)),false)
    assert.ok(model.previewDoorFixtureHit(leaf,{...item,w:3,d:.04,angle:0},at(.3,.4)))
    assert.ok(model.previewDoorFixtureHit(leaf,{...item,w:.01,d:.01,angle:0},at(1.015,0)))
    assert.equal(model.previewDoorFixtureHit(leaf,{...item,w:.01,d:.01,angle:0},at(1.1,0)),false)
    plan.rooms[1].points.reverse()
  }
})
test('препятствия створки проверяются по привязкам мебели и сантехники в обеих комнатах, но не по инженерным точкам',()=>{
  const plan=twoRoomDoorPlan(),door=plan.openings[0]
  const common={id:'f',room:'room',from:'n0',to:null,dx:1.9,dy:.5,sheet:'furniture',name:'Тумба',w:.12,d:.12,height:.4,angle:30,group:''}
  const leaf=()=>plan.rooms.flatMap(r=>model.room3DGeometry(plan,r).doors)[0]
  const conflict=()=>model.previewDoorFixtureConflict(plan,leaf(),['room','hall'])
  plan.fixtures=[{...common,from:'lost'},{...common,sheet:'power',name:'Розетка'},{...common,sheet:'water',name:'Холодная вода'}]
  assert.equal(conflict(),null)
  plan.fixtures.push(common);assert.equal(conflict().name,'Тумба')
  door.swing=-1
  assert.equal(conflict(),null)
  plan.fixtures.push({...common,id:'bath',room:'hall',from:'n1',dx:-2.1,dy:-.5,sheet:'water',name:'Ванна'})
  assert.equal(conflict().name,'Ванна')
  plan.rooms[1].points.reverse();assert.equal(conflict().name,'Ванна')
})
test('заблокированная мебелью дверь исходно закрыта и не открывается с обеих сторон в черновике и ревизии',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false])for(const id of ['room','hall']){
    const plan=twoRoomDoorPlan(),stage=element('section'),visits=[]
    plan.fixtures=[{id:'f',room:'room',from:'n0',to:null,dx:1.9,dy:.5,sheet:'furniture',name:'Тумба',w:.12,d:.12,height:.4,angle:30,group:''}]
    const original=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,id,editable,r=>visits.push(r))
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg'),view=nodes.find(n=>n.tag==='select'),angle=nodes.find(n=>n.type==='range')
    const status=nodes.find(n=>n.attrs?.role==='status')
    const toggle=nodes.find(n=>n.attrs?.['data-door-toggle']==='window')
    angle.value=id==='room'?'180':'0';view.value='inside';view.onchange()
    assert.equal(toggle.attrs['aria-pressed'],'true')
    assert.match(toggle.attrs.title,/Тумба/)
    assert.equal(svg.children.filter(n=>n.attrs['data-3d-portal']).length,0)
    assert.ok(svg.children.some(n=>n.attrs['data-3d-door-state']==='closed'))
    const before=svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points)
    toggle.onclick()
    assert.match(status.textContent,/Створке мешает: Тумба/)
    assert.equal(toggle.attrs['aria-pressed'],'true')
    assert.deepEqual(svg.children.filter(n=>n.tag==='polygon').map(n=>n.attrs.points),before)
    nodes.find(n=>n.tag==='button'&&n.textContent.startsWith('Через П')).onclick()
    assert.match(status.textContent,/Дверь закрыта/)
    assert.deepEqual(visits,[])
    assert.equal(JSON.stringify(plan),original)
  }
})

function collisionFixture(overrides={}){
  return {id:'a',room:'room',from:'n0',to:null,dx:1.5,dy:1.5,sheet:'furniture',name:'Стол',w:1,d:1,height:.75,angle:0,group:'',...overrides}
}
test('пересечения габаритов: положительное перекрытие, касание, поворот, совпадение и разные помещения',()=>{
  const plan=twoRoomDoorPlan(),a=collisionFixture()
  const b=collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:2.5})
  const pairs=()=>model.sheetFixtureCollisions(plan)
  plan.fixtures=[a,b]
  assert.equal(pairs().length,0)
  b.dx=2.49;assert.equal(pairs().length,1)
  assert.deepEqual(Array.from(pairs(),p=>[p.a,p.b,p.aIndex,p.bIndex]),[['a','b',1,2]])
  b.dx=2.5;b.angle=45;assert.equal(pairs().length,1)
  b.dx=2.8;assert.equal(pairs().length,0)
  b.dx=a.dx;b.angle=0;assert.equal(pairs().length,1)
  b.height=.1;assert.equal(pairs().length,1)
  b.room='hall';b.from='n0';b.dy=-1.5;assert.equal(pairs().length,0)
  // Two parallel thin rotated objects with overlapping axis-aligned bounds.
  a.angle=45;a.w=1.5;a.d=.1
  Object.assign(b,{room:'room',dy:1.7,dx:1.3,angle:45,w:1.5,d:.1})
  assert.equal(pairs().length,0)
  b.dy=1.53;b.dx=1.47;assert.equal(pairs().length,1)
  plan.fixtures.reverse();assert.deepEqual(Array.from(pairs(),p=>[p.a,p.b]),[['b','a']])
})
test('пересечения исключают потерянные привязки и инженерные точки, выводят уникальные пары и не меняют данные',()=>{
  const plan=survey()
  const a=collisionFixture(),b=collisionFixture({id:'b',sheet:'water',name:'Раковина'}),c=collisionFixture({id:'c',name:'Стул'})
  plan.fixtures=[a,b,c,collisionFixture({id:'lost',from:'removed'}),collisionFixture({id:'socket',sheet:'power',name:'Розетка'}),
    collisionFixture({id:'pipe',sheet:'water',name:'Холодная вода'}),collisionFixture({id:'zero',height:0})]
  const before=JSON.stringify(plan),pairs=model.sheetFixtureCollisions(plan)
  assert.deepEqual(Array.from(pairs,p=>[p.a,p.b]),[['a','b'],['a','c'],['b','c']])
  assert.deepEqual(Array.from(model.sheetCollisionIds(pairs)).sort(),['a','b','c'])
  assert.equal(JSON.stringify(plan),before)
})
test('2D выделяет оба предмета на мебельном и сантехническом листах и итоговом плане, печатный лист не меняется',()=>{
  const plan=survey()
  plan.fixtures=[collisionFixture(),collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:1.8})]
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const sheet of ['layout','furniture','water']){
    const svg=svgNode()
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room',showConflicts:true})
    const nodes=descendants(svg)
    assert.deepEqual(nodes.filter(n=>n.attrs?.['data-fixture-conflict']).map(n=>n.attrs['data-fixture-conflict']).sort(),['a','b'])
    const ghost=nodes.filter(n=>n.attrs?.['data-fixture-conflict']&&!n.attrs['data-fixture'])
    assert.equal(ghost.length,sheet==='layout'?2:1)
    assert.ok(ghost.every(n=>n.attrs['pointer-events']==='none'))
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room'})
    assert.equal(descendants(svg).filter(n=>n.attrs?.['data-fixture-conflict']).length,0)
    plan.fixtures[1].dx=3
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room',showConflicts:true})
    assert.equal(descendants(svg).filter(n=>n.attrs?.['data-fixture-conflict']).length,0)
    plan.fixtures[1].dx=1.8
  }
})
test('3D выделяет конфликтующие модели и показывает список для черновика и ревизии без изменения плана',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=survey(),stage=element('section')
    plan.fixtures=[collisionFixture(),collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:1.8}),
      collisionFixture({id:'c',name:'Стул',dx:3.3,w:.3,d:.3})]
    const before=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg')
    const marked=()=>svg.children.filter(n=>n.attrs['data-3d-conflict'])
    assert.deepEqual([...new Set(marked().map(n=>n.attrs['data-3d-conflict']))].sort(),['a','b'])
    assert.ok(marked().every(n=>n.attrs.stroke==='#b42318'))
    assert.ok(svg.children.filter(n=>n.attrs['data-3d-fixture']==='c').every(n=>n.attrs.stroke==='#58675c'))
    const report=nodes.find(n=>n.attrs?.['aria-label']==='Пересечения габаритов мебели и сантехники')
    assert.ok(descendants(report).some(n=>n.textContent==='Пересечения габаритов по объекту: 1'))
    assert.ok(descendants(report).some(n=>n.textContent==='Кухня · №1 Стол ↔ №2 Ванна'))
    const view=nodes.find(n=>n.tag==='select')
    view.value='inside';view.onchange();view.value='overview';view.onchange()
    assert.deepEqual([...new Set(marked().map(n=>n.attrs['data-3d-conflict']))].sort(),['a','b'])
    assert.equal(JSON.stringify(plan),before)
  }
})

test('границы мебели: внутренние грани, касание, толщина, поворот, сантехника и центр вне комнаты',()=>{
  const plan=survey(),item=collisionFixture({dx:.5,dy:1.5})
  plan.fixtures=[item]
  const issues=()=>model.sheetFixtureBoundaryIssues(plan)
  assert.equal(issues().length,0)
  item.dx=.49;assert.equal(issues().length,1)
  item.dx=.5;item.angle=45;assert.equal(issues().length,1)
  item.angle=0;plan.wallWidths={'n0|n3':200}
  assert.equal(issues().length,1)
  item.dx=.6;assert.equal(issues().length,0)
  item.dx=.59;assert.equal(issues().length,1)
  plan.rooms[0].points.reverse();assert.equal(issues().length,1)
  item.dx=.6;assert.equal(issues().length,0)
  Object.assign(item,{sheet:'water',name:'Ванна',dx:.2})
  assert.equal(issues()[0].name,'Ванна')
  item.dx=-.2;assert.equal(issues()[0].unplaced,true)
  assert.equal(issues()[0].center.x,-.2)
  item.from='lost';assert.equal(issues().length,0)
  Object.assign(item,{from:'n0',sheet:'water',name:'Холодная вода',dx:.2})
  assert.equal(issues().length,0)
  item.sheet='power';assert.equal(issues().length,0)
})
test('габарит не может пересечь вогнутую нишу даже при внутренних углах и центре',()=>{
  const ring=[[0,0],[4,0],[4,4],[2.1,4],[2.1,1],[1.9,1],[1.9,4],[0,4]].map(([x,y])=>({x,y}))
  const item=collisionFixture({w:2,d:.4,angle:0}),center={x:1.8,y:1.1}
  for(const r of [ring,ring.slice().reverse()]){
    assert.ok(model.sheetPointInside(center,r))
    for(const x of [.8,2.8])for(const y of [.9,1.3])assert.ok(model.sheetPointInside({x,y},r))
    assert.equal(model.sheetFootprintInside(r,center,item),false)
    assert.equal(model.sheetFootprintInside(r,{x:1.8,y:.8},item),true)
    assert.equal(model.sheetFootprintInside(r,{x:1.8,y:.81},item),false)
  }
  const plan=survey();plan.openings=[]
  plan.rooms[0].points=ring.map((p,i)=>({...p,node:'n'+i}))
  plan.fixtures=[{...item,dx:center.x,dy:center.y}]
  const before=JSON.stringify(plan)
  assert.equal(model.sheetFixtureBoundaryIssues(plan).length,1)
  assert.equal(JSON.stringify(plan),before)
})
test('2D отмечает выход за стену, центр вне помещения и сохраняет отдельные маркеры пересечения',()=>{
  const plan=survey()
  plan.fixtures=[collisionFixture({dx:.4}),collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:.8}),
    collisionFixture({id:'out',dx:-.1,dy:2.5}),collisionFixture({id:'ok',dx:3,dy:2})]
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const sheet of ['layout','furniture','water']){
    const svg=svgNode()
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room',showConflicts:true})
    const nodes=descendants(svg)
    assert.deepEqual(nodes.filter(n=>n.attrs?.['data-fixture-boundary']).map(n=>n.attrs['data-fixture-boundary']).sort(),['a','out'])
    assert.deepEqual(nodes.filter(n=>n.attrs?.['data-fixture-conflict']).map(n=>n.attrs['data-fixture-conflict']).sort(),['a','b'])
    const unplaced=nodes.find(n=>n.attrs?.['data-fixture-boundary']==='out')
    assert.equal(unplaced.attrs['pointer-events'],'none')
    assert.equal(unplaced.attrs['data-fixture'],undefined)
    assert.ok(nodes.filter(n=>n.attrs?.['data-fixture-boundary']).every(n=>n.children[0].attrs.stroke==='#a34e00'))
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room'})
    assert.equal(descendants(svg).filter(n=>n.attrs?.['data-fixture-boundary']).length,0)
    plan.fixtures[0].dx=.6;plan.fixtures[2].dx=2
    model.drawWorkSheet(svg,plan,plan,sheet,{room:'room',showConflicts:true})
    assert.equal(descendants(svg).filter(n=>n.attrs?.['data-fixture-boundary']).length,0)
    plan.fixtures[0].dx=.4;plan.fixtures[2].dx=-.1
  }
})
test('3D отмечает выход за границы, показывает список и не строит модель с потерянной позицией',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},
      get lastElementChild(){return {remove:()=>this.children.pop()}}
    }
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const camera=runInNewContext(modelSource+'\n;({drawSheet3D})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  for(const editable of [true,false]){
    const plan=survey(),stage=element('section')
    plan.fixtures=[collisionFixture({dx:.4}),collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:.8}),collisionFixture({id:'out',dx:-.1,dy:2.5})]
    const before=JSON.stringify(plan)
    camera.drawSheet3D(stage,plan,'room',editable)
    const nodes=descendants(stage),svg=nodes.find(n=>n.tag==='svg')
    const marked=()=>svg.children.filter(n=>n.attrs['data-3d-boundary'])
    assert.ok(marked().length>0)
    assert.ok(marked().every(n=>n.attrs['data-3d-boundary']==='a'&&n.attrs.stroke==='#a34e00'&&n.attrs['data-3d-conflict']==='a'))
    assert.ok(!svg.children.some(n=>n.attrs['data-3d-fixture']==='out'))
    const report=nodes.find(n=>n.attrs?.['aria-label']==='Выход габаритов за границы помещения')
    assert.ok(descendants(report).some(n=>n.textContent==='Выход за границы помещения: 2'))
    assert.ok(descendants(report).some(n=>n.textContent==='Кухня · №3 Стол · центр вне помещения'))
    const view=nodes.find(n=>n.tag==='select')
    view.value='inside';view.onchange();view.value='overview';view.onchange()
    assert.ok(marked().length>0)
    assert.equal(JSON.stringify(plan),before)
  }
})

test('единая диагностика объединяет привязки, пары, границы и блокировку двери без изменения исходных данных',()=>{
  const plan=twoRoomDoorPlan()
  plan.fixtures=[collisionFixture({dx:1.9,dy:.5,w:.12,d:.12,angle:30,name:'Тумба'}),
    collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:1.9,dy:.5,w:.12,d:.12}),
    collisionFixture({id:'edge',dx:.4,dy:2}),
    collisionFixture({id:'lost',from:'removed'})]
  const before=JSON.stringify(plan),data=model.sheetLayoutDiagnostics(plan)
  assert.deepEqual(Array.from(data.placement,x=>x.id),['lost'])
  assert.deepEqual(Array.from(data.collisions,x=>[x.a,x.b]),[['a','b']])
  assert.deepEqual(Array.from(data.boundary,x=>x.id),['edge'])
  assert.deepEqual(Array.from(data.doors,x=>[x.door,x.number,x.fixture.id]),[['window',1,'a']])
  assert.equal(JSON.stringify(plan),before)
  plan.fixtures=[]
  const clear=model.sheetLayoutDiagnostics(plan)
  assert.ok(Object.values(clear).every(items=>items.length===0))
})
test('панель диагностики направляет к обоим предметам, препятствию двери и потерянной привязке; архив только просматривается',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',disabled:false,
      setAttribute(k,v){this.attrs[k]=String(v)},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)}}
  }
  const doc={createElement:element,addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const api=runInNewContext(modelSource+'\n;({renderLayoutDiagnostics,sheetLayoutDiagnostics,layoutDiagnosticTarget})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  const plan=twoRoomDoorPlan()
  plan.fixtures=[collisionFixture({dx:1.9,dy:.5,w:.12,d:.12,name:'Тумба'}),
    collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:1.9,dy:.5,w:.12,d:.12}),
    collisionFixture({id:'edge',dx:.4,dy:2}),
    collisionFixture({id:'lost',room:'removed'})]
  const original=JSON.stringify(plan)
  for(const archive of [false,true]){
    const region=element('div'),targets=[]
    api.renderLayoutDiagnostics(region,plan,api.sheetLayoutDiagnostics(plan),archive,x=>targets.push(x),true)
    const nodes=descendants(region)
    assert.equal(region.children[0].open,true)
    assert.ok(nodes.some(n=>n.textContent==='Диагностика планировки · 4'))
    const prefix=archive?'Просмотр: ':'Исправить: '
    const pick=text=>nodes.find(n=>n.tag==='button'&&n.textContent===text)
    pick(prefix+'№1 Тумба').onclick();pick(prefix+'№2 Ванна').onclick()
    pick(prefix+'№3 Стол').onclick();pick(prefix+'Тумба').onclick()
    assert.deepEqual(targets.map(x=>[x.sheet,x.room,x.id]),[['furniture','room','a'],['water','room','b'],['furniture','room','edge'],['furniture','room','a']])
    const move=pick('Открыть для переноса')
    if(archive)assert.equal(move,undefined)
    else{
      assert.ok(move.disabled)
      const select=nodes.find(n=>n.tag==='select')
      select.value='hall';select.onchange();assert.equal(move.disabled,false);move.onclick()
      assert.deepEqual([targets.at(-1).room,targets.at(-1).id],['hall','lost'])
    }
    assert.equal(api.layoutDiagnosticTarget(plan,'water','a','room',archive),null)
    assert.equal(api.layoutDiagnosticTarget(plan,'furniture','a','removed',archive),null)
    assert.equal(api.layoutDiagnosticTarget(plan,'furniture','lost','hall',true),null)
    assert.equal(JSON.stringify(plan),original)
  }
})
test('3D в рабочих листах использует общую диагностику и не дублирует панели',()=>{
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      removeAttribute(k){delete this.attrs[k]},append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items},add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},get lastElementChild(){return {remove:()=>this.children.pop()}}}
  }
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const api=runInNewContext(modelSource+'\n;({drawSheet3D,sheetLayoutDiagnostics})',{document:doc,Option,structuredClone})
  const descendants=node=>[node,...(node.children||[]).flatMap(descendants)]
  const plan=twoRoomDoorPlan(),stage=element('section')
  plan.fixtures=[collisionFixture({dx:1.9,dy:.5,w:.12,d:.12,name:'Тумба'}),
    collisionFixture({id:'b',sheet:'water',name:'Ванна',dx:1.9,dy:.5,w:.12,d:.12})]
  const data=api.sheetLayoutDiagnostics(plan)
  api.drawSheet3D(stage,plan,'room',false,()=>{},data)
  const nodes=descendants(stage)
  assert.ok(!nodes.some(n=>n.attrs?.['aria-label']==='Пересечения габаритов мебели и сантехники'))
  assert.ok(!nodes.some(n=>n.attrs?.['aria-label']==='Выход габаритов за границы помещения'))
  assert.ok(nodes.some(n=>n.attrs?.['data-3d-conflict']==='a'))
  assert.equal(nodes.find(n=>n.attrs?.['data-door-toggle']==='window').attrs['aria-pressed'],'true')
})

 // Independent dimensional oracle: two 4 x 3 m rooms, 200 mm walls,
 // centred except for the modified left wall of the second revision.
function stage6AcceptancePlans(){
  const a=twoRoomDoorPlan()
  a.openings[0].id='door'
  a.openings.push({id:'window',from:'n2',to:'n3',offset:2,w:1.2,h:1.3,sill:1,kind:'window',inside:1,swing:1})
  a.wallWidths={'n0|n1':200,'n1|n2':200,'n2|n3':200,'n0|n3':200,'ha|n0':200,'ha|hb':200,'hb|n1':200}
  a.rooms[0].finishColors={walls:'#aabbcc',floor:'#ddeeff'}
  a.rooms[0].finishTextures={floor:'wood'}
  a.fixtures=[
    collisionFixture({id:'table',dx:1.2,dy:1.5,w:1,d:.6,height:.75,angle:90}),
    collisionFixture({id:'bath',room:'hall',from:'n0',dx:3,dy:-2,sheet:'water',name:'Ванна',w:1.2,d:.6,height:.6,angle:0}),
    {id:'socket',room:'room',from:'n1',to:'n0',offset:.7,sheet:'power',name:'Розетка',w:.12,d:.1,height:.3,angle:0,group:''},
    {id:'light',room:'room',from:'n0',to:null,dx:2,dy:2,sheet:'power',name:'Светильник',w:.3,d:.3,height:2.5,angle:0,group:''}
  ]
  const b=structuredClone(a)
  b.rooms[0].height=3
  b.rooms[0].finishColors={walls:'#ccaa88',floor:'#eadac8'}
  b.rooms[0].finishTextures={floor:'tile'}
  b.wallWidths['n0|n3']=400
  b.wallSides={'n0|n3':'n3'}
  Object.assign(b.openings[0],{from:'n1',to:'n0',offset:1,w:1,h:2.2})
  Object.assign(b.openings[1],{offset:1.5,w:1,h:1.4,sill:.8})
  Object.assign(b.fixtures[0],{dx:1.4,dy:1.8,w:1.2,d:.8,height:.8,angle:0})
  b.fixtures[2].offset=.5
  b.fixtures[3].height=2.7
  b.rooms.forEach(r=>r.points.reverse())
  return [a,b]
}
function stage6AcceptanceDOM(){
  function element(tag){
    return {tag,children:[],attrs:{},style:{},value:'',textContent:'',isConnected:true,
      setAttribute(k,v){this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},
      hasAttribute(k){return Object.hasOwn(this.attrs,k)},removeAttribute(k){delete this.attrs[k]},
      append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
      add(option){if(!this.children.length)this.value=option.value;this.children.push(option)},
      get childElementCount(){return this.children.length},get lastElementChild(){return {remove:()=>this.children.pop()}},
      querySelectorAll(tag){return descendants(this).filter(n=>n!==this&&n.tag===tag)},
      querySelector(tag){return this.querySelectorAll(tag)[0]||null},
      createTHead(){const el=element('thead');this.append(el);return el},
      createTBody(){const el=element('tbody');this.append(el);return el},
      insertRow(){const el=element('tr');this.append(el);return el},
      insertCell(){const el=element('td');this.append(el);return el}}
  }
  const descendants=node=>[node,...(node?.children||[]).flatMap(descendants)]
  const doc={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text}),addEventListener(){}}
  function Option(text,value){this.textContent=text;this.value=value}
  const printDoc={...doc,head:element('head'),body:element('body'),documentElement:{}}
  const tab={document:printDoc,print(){}}
  const api=runInNewContext(modelSource+'\n;({drawWorkSheet,drawElevations,drawSheet3D,room3DGeometry,fixtureModelFaces,sheetMetrics,sheetPosition,fixtureLightFace,compactSheetPlan,makePlanBackup,checkPlanBackup,printSheetAlbum,plannerCheckOpenings,plannerCheckRoomOverlap})',
    {document:doc,Option,structuredClone,window:{open:()=>tab}})
  return {api,element,descendants,printDoc}
}
test('приёмка 6: независимые размеры двух ревизий совпадают на 2D, в геометрии 3D и размерных развёртках',()=>{
  const {api,element,descendants}=stage6AcceptanceDOM()
  const plans=stage6AcceptancePlans()
  const mm=n=>Math.round(Number(n)*1000)
  const bounds=points=>[Math.min(...points.map(p=>p.x)),Math.max(...points.map(p=>p.x)),Math.min(...points.map(p=>p.y)),Math.max(...points.map(p=>p.y))].map(mm)
  const expected=[
    {floor:[100,3900,100,2900],area:10.64,door:[1550,2450,0,2100],window:[800,2000,1000,2300],socket:[3300,300],table:[900,1500,1000,2000,750]},
    {floor:[400,3900,100,2900],area:9.8,door:[2000,3000,0,2200],window:[1500,2500,800,2200],socket:[3500,300],table:[800,2000,1400,2200,800]}
  ]
  for(const [i,plan] of plans.entries()){
    const e=expected[i],room=plan.rooms[0],original=JSON.stringify(plan)
    api.plannerCheckOpenings(plan.rooms,plan.openings,plan);api.plannerCheckRoomOverlap(plan)
    const layout=element('svg'),furniture=element('svg'),power=element('svg')
    api.drawWorkSheet(layout,plan,plan,'layout')
    api.drawWorkSheet(furniture,plan,plan,'furniture')
    api.drawWorkSheet(power,plan,plan,'power')
    const geom=api.room3DGeometry(plan,room)
    assert.deepEqual(bounds(geom.ring),e.floor)
    assert.equal(api.sheetMetrics(plan,room).floor,e.area)
    assert.ok(descendants(layout).some(n=>n.textContent===e.area+' м²'))
    const stage=element('section');api.drawElevations(stage,plan,room)
    const elevation=descendants(stage)
    const openings=descendants(layout).filter(n=>n.tag==='g'&&n.children.some(c=>c.tag==='rect'&&c.attrs.fill==='white'))
    assert.equal(openings.length,2)
    for(const [j,id] of ['door','window'].entries()){
      const target=e[id],g=openings[j],rect=g.children.find(n=>n.tag==='rect')
      const m=g.attrs.transform.match(/^translate\(([^ ]+) ([^)]+)\) rotate\(([^)]+)\) translate\(([^ ]+) ([^)]+)\)$/)
      assert.ok(m)
      const direction=Math.cos(Number(m[3])*Math.PI/180),x=Number(m[1])+direction*Number(m[4])
      assert.deepEqual([mm(x),mm(x+direction*Number(rect.attrs.width))].sort((a,b)=>a-b),target.slice(0,2))
      const panel=geom.panels.find(p=>p.cuts.some(c=>c.id===id)),cut=panel.cuts.find(c=>c.id===id)
      const sign=Math.sign(panel.end.x-panel.start.x)
      assert.deepEqual([mm(panel.start.x+sign*cut.start),mm(panel.start.x+sign*cut.end)].sort((a,b)=>a-b),target.slice(0,2))
      assert.deepEqual([mm(cut.sill),mm(cut.head)],target.slice(2))
      const el=elevation.find(n=>n.attrs?.['data-elevation-opening']===id)
      assert.ok(el)
      assert.deepEqual([mm(el.attrs.x),mm(Number(el.attrs.x)+Number(el.attrs.width)),mm(room.height-Number(el.attrs.y)-Number(el.attrs.height)),mm(room.height-Number(el.attrs.y))],target)
    }
    const other=api.room3DGeometry(plan,plan.rooms[1]),p=other.panels.find(p=>p.cuts.some(c=>c.id==='door')),cut=p.cuts.find(c=>c.id==='door')
    assert.deepEqual([mm(p.start.x+Math.sign(p.end.x-p.start.x)*cut.start),mm(p.start.x+Math.sign(p.end.x-p.start.x)*cut.end)].sort((a,b)=>a-b),e.door.slice(0,2))
    assert.equal(mm(p.start.y),-100)
    const item=plan.fixtures[0],table=descendants(furniture).find(n=>n.attrs?.['data-fixture']==='table')
    assert.equal(table.attrs.transform,'translate('+item.dx+' '+item.dy+') rotate('+item.angle+')')
    const vertices=api.fixtureModelFaces(item,api.sheetPosition(plan,item)).flatMap(p=>p.points)
    assert.deepEqual([...bounds(vertices.map(([x,y])=>({x,y}))),mm(Math.max(...vertices.map(p=>p[2])))],e.table)
    const socket=descendants(power).find(n=>n.attrs?.['data-fixture']==='socket')
    assert.match(socket.attrs.transform,new RegExp('^translate\\('+e.socket[0]/1000+' 0\\)'))
    const mount=elevation.find(n=>n.attrs?.['data-elevation-fixture']==='socket')
    assert.deepEqual([mm(mount.attrs.cx),mm(room.height-Number(mount.attrs.cy))],e.socket)
    const light=api.fixtureLightFace(plan,plan.fixtures[3])
    assert.ok(light.points.every(p=>mm(p[2])===(i?2700:2500)))
    const wall=elevation.find(n=>Object.hasOwn(n.attrs||{},'data-elevation-face'))
    assert.equal(wall.attrs.fill,room.finishColors.walls)
    const scene=element('section');api.drawSheet3D(scene,plan,'room',false)
    const nodes=descendants(scene),svg=nodes.find(n=>n.tag==='svg')
    const floor=svg.children.find(n=>n.attrs['data-3d-floor']==='room')
    assert.equal(floor.attrs['data-3d-texture'],i?'tile':'wood')
    const rad=35*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad)
    const projected=[[e.floor[0],e.floor[2]],[e.floor[1],e.floor[2]],[e.floor[1],e.floor[3]],[e.floor[0],e.floor[3]]].map(([x,y])=>[Math.round(x*cos-y*sin),Math.round((x*sin+y*cos)*.52)].join(',')).sort()
    assert.deepEqual(floor.attrs.points.split(' ').map(p=>p.split(',').map(mm).join(',')).sort(),projected)
    assert.ok(svg.children.some(n=>n.attrs['data-3d-fixture']==='table'))
    assert.ok(svg.children.some(n=>n.attrs['data-3d-light']==='light'))
    const view=nodes.find(n=>n.tag==='select')
    view.value='apartment';view.onchange()
    assert.deepEqual(svg.children.filter(n=>n.attrs['data-3d-floor']).map(n=>n.attrs['data-3d-floor']).sort(),['hall','room'])
    view.value='inside';view.onchange()
    assert.ok(svg.children.filter(n=>n.tag==='polygon').length>0)
    assert.equal(JSON.stringify(plan),original)
  }
})
test('приёмка 6: черновик и архив A/B/A дают свои 2D, 3D и выбранные развёртки в печатном альбоме',()=>{
  const {api,element,descendants,printDoc}=stage6AcceptanceDOM()
  const [a,b]=stage6AcceptancePlans(),snapshot=api.compactSheetPlan(a)
  const archive={id:'rev_a',title:'Ревизия A',date:'2026-12-01T10:00:00Z',plan:snapshot,base:api.compactSheetPlan(a)}
  const restored=api.checkPlanBackup(JSON.parse(JSON.stringify(api.makePlanBackup({name:'Контрольная квартира',apartmentPlan:b,issuedAlbums:[archive]}))))
  const prior=JSON.stringify(restored.albums[0].plan)
  const digest=plan=>{
    const room=plan.rooms[0],svg=element('svg'),elev=element('section'),scene=element('section')
    api.drawWorkSheet(svg,plan,plan,'furniture')
    api.drawElevations(elev,plan,room,new Set(['n0|n1']))
    api.drawSheet3D(scene,plan,'room',false)
    const nodes=descendants(scene),floor=nodes.find(n=>n.attrs?.['data-3d-floor']==='room')
    // SVG identifiers are deliberately unique per scene. Resolve the actual
    // pattern and compare its content rather than comparing the generated ID.
    const match=floor.attrs.fill.match(/^url\(#(.+)\)$/)
    assert.ok(match)
    const pattern=nodes.find(n=>n.tag==='pattern'&&n.attrs.id===match[1])
    assert.ok(pattern)
    const {id,...patternAttrs}=pattern.attrs
    const {fill,...floorAttrs}=floor.attrs
    return JSON.stringify({
      fixture:descendants(svg).find(n=>n.attrs?.['data-fixture']==='table').attrs.transform,
      door:descendants(elev).find(n=>n.attrs?.['data-elevation-opening']==='door').attrs,
      floor:floorAttrs,pattern:patternAttrs,patternContent:pattern.children.map(n=>[n.tag,n.attrs]),
      model:nodes.filter(n=>n.attrs?.['data-3d-fixture']==='table').map(n=>n.attrs.points)
    })
  }
  const old=digest(restored.albums[0].plan),current=digest(restored.active.plan)
  assert.notEqual(old,current)
  assert.equal(digest(restored.albums[0].plan),old)
  for(const [plan,revision,width] of [[restored.albums[0].plan,'Ревизия A',.9],[restored.active.plan,'Черновик B',1]]){
    printDoc.body.replaceChildren();printDoc.head.replaceChildren()
    api.printSheetAlbum('Контрольная квартира',revision,'2026-12-01T10:00:00Z',plan,plan,[],['elevation'],0,new Map([['room',new Set(['n0|n1'])]]))
    const nodes=descendants(printDoc.body)
    assert.equal(nodes.filter(n=>n.tag==='figure').length,1)
    assert.ok(nodes.some(n=>n.tag==='p'&&n.textContent.includes(revision)))
    const door=nodes.find(n=>n.attrs?.['data-elevation-opening']==='door')
    assert.ok(door)
    assert.ok(Math.abs(Number(door.attrs.width)-width)<1e-8)
    assert.ok(!nodes.some(n=>n.attrs?.['data-elevation-opening']==='window'))
    assert.ok(nodes.some(n=>n.attrs?.['data-elevation-fixture']==='socket'))
  }
  assert.equal(JSON.stringify(restored.albums[0].plan),prior)
  assert.equal(digest(restored.albums[0].plan),old)
})
