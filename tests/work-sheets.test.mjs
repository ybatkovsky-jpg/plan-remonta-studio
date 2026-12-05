import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const scripts=['geometry','planner','work-sheets','sheet-views','work-sheets-ui','plan-backup']
const model=runInNewContext(scripts.map(name=>readFileSync(new URL('../dist/'+name+'.js',import.meta.url),'utf8')).join('\n')+
  '\n;({wallApertures, sheetMetrics, materialLines, locateSheetItem, sheetPosition, plannerCheckOpenings, checkPlanBackup,makePlanBackup, sameSheetWall,wallInventory})',
  {structuredClone,document:{addEventListener(){}}})
function survey(){
  const points=[[0,0],[4,0],[4,3],[0,3]].map(([x,y],i)=>({x,y,node:'n'+i}))
  return {version:3,rooms:[{id:'room',name:'Кухня',points,closed:true,height:2.7}],
    openings:[{id:'window',from:'n0',to:'n1',offset:.4,w:1.2,h:1.3,sill:1,kind:'window',inside:1,swing:1}]}
}
test('развёртки обеих сторон используют обмеренный подоконник и правильный отступ',()=>{
  const plan=survey(),room=plan.rooms[0],[a,b]=room.points
  assert.equal(model.wallApertures(plan,room,a,b)[0].start,.4)
  const cut=model.wallApertures(plan,room,b,a)[0]
  assert.ok(Math.abs(cut.start-2.4)<1e-8)
  assert.equal(cut.head,2.3);assert.equal(cut.estimated,false)
  plan.openings[0].sill=1.5
  assert.throws(()=>model.plannerCheckOpenings(plan.rooms,plan.openings))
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
