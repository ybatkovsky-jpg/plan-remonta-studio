// Start a dedicated Chromium session, then pass its local CDP URL as the first argument.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, symlinkSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { resolve, join } from 'node:path'
import { profileData, requestData, offerData } from '../tests/helpers.mjs'

const preview = process.argv.find(arg=>arg.startsWith('--preview='))?.slice('--preview='.length)
const host = preview || '127.0.0.1'
if(preview){
  const local = Object.values(networkInterfaces()).flat().some(info=>info?.family==='IPv4' && info.address===host)
  const privateAddress = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)
  assert.ok(local && privateAddress,'Choose a local private IPv4 address for the pilot.')
}
const endpoint = new URL(process.argv[2] || 'ws://127.0.0.1:9222')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname),'Use a dedicated local Chromium session.')
const debug = 'http://' + endpoint.host
const response = await fetch(debug+'/json/new?about:blank',{method:'PUT'})
assert.ok(response.ok,'Could not create the pilot browser tab.')
let page = await response.json()
let ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail})
let id=0
const pending=new Map(), errors=[]
let delayedPlannerRequest=false
function receiveMessage({data}){
  const message=JSON.parse(data)
  if(message.id){
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  }else if(message.method==='Runtime.exceptionThrown'){
    errors.push(message.params.exceptionDetails.exception?.description)
  }else if(message.method==='Fetch.requestPaused'){
    delayedPlannerRequest=true
    setTimeout(()=>call('Fetch.continueRequest',{requestId:message.params.requestId}).catch(error=>errors.push(error.message)),750)
  }
}
ws.onmessage=receiveMessage
// Replace the actual tab, preserving only the browser profile and its storage.
// Create a blank replacement first so Chromium need not stay open with zero tabs.
async function replacePilotTab(){
  assert.equal(pending.size,0,'CDP commands still in flight before closing the tab')
  const oldPage=page,oldSocket=ws
  const created=await fetch(debug+'/json/new?about:blank',{method:'PUT'})
  assert.ok(created.ok,'Could not create the replacement browser tab.')
  const replacement=await created.json()
  const socket=new WebSocket(replacement.webSocketDebuggerUrl)
  try {
    await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail})
    const closed=await fetch(debug+'/json/close/'+oldPage.id)
    assert.ok(closed.ok,'Could not close the offline browser tab.')
  }catch(error){
    socket.close()
    await fetch(debug+'/json/close/'+replacement.id).catch(()=>{})
    throw error
  }
  oldSocket.onmessage=null
  oldSocket.close()
  page=replacement
  ws=socket
  ws.onmessage=receiveMessage
  assert.notEqual(page.id,oldPage.id)
  for(let attempt=0;attempt<30;attempt++){
    const tabs=await (await fetch(debug+'/json/list')).json()
    if(!tabs.some(tab=>tab.id===oldPage.id))return
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('The previous browser tab is still alive.')
}
function call(method,params={}){
  return new Promise((ok,fail)=>{
    const callId=++id
    const timeoutError=Error(method+' timed out')
    const timeout=setTimeout(()=>{pending.delete(callId);fail(timeoutError)},10000)
    pending.set(callId,message=>{
      clearTimeout(timeout)
      if(message.error)fail(Error(message.error.message))
      else ok(message.result)
    })
    ws.send(JSON.stringify({id:callId,method,params}))
  })
}
async function ev(expression){
  const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description)
  return result.result.value
}
const click=selector=>ev('document.querySelector('+JSON.stringify(selector)+').click()')
const choose=(selector,value)=>ev('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change"))})()')
const mouse=(type,x,y)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1})
const folder=mkdtempSync(join(tmpdir(),'plan-pilot-'))
if(preview)cpSync(resolve('dist'),join(folder,'dist'),{recursive:true})
else symlinkSync(resolve('dist'),join(folder,'dist'),process.platform==='win32'?'junction':'dir')
function startServer(bind){
  return spawn(process.execPath,[resolve('scripts/dev.mjs'),'--built'],{
    cwd:folder,env:{...process.env,PORT:'0',DEV_BIND:bind},windowsHide:true,
  })
}
function serverAddress(process, bind){
  return new Promise((ok,fail)=>{
    let log=''
    const timeout=setTimeout(()=>fail(Error('Pilot server did not start')),10000)
    process.stderr.on('data',chunk=>globalThis.process.stderr.write(chunk))
    process.once('exit',code=>{clearTimeout(timeout);fail(Error('Pilot server exited with code '+code))})
    process.stdout.on('data',chunk=>{
      log=(log+chunk).slice(-2000)
      const port=/localhost:(\d+)\//.exec(log)?.[1]
      if(port){clearTimeout(timeout);ok('http://'+bind+':'+port)}
    })
  })
}
function stopServer(child){
  if(child.exitCode!==null || child.signalCode!==null)return Promise.resolve()
  return new Promise(resolve=>{child.once('exit',resolve);child.kill()})
}
let server=startServer('127.0.0.1')
let origin
let previewReady=false
const api=async(user,path,body)=>{
  const response=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:'dev_account='+user,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
  assert.equal(response.status,200,await response.clone().text());return response.json()
}
const pause=ms=>new Promise(r=>setTimeout(r,ms))
async function waitFor(expression, description){
  for(let attempt=0;attempt<80;attempt++){
    if(await ev(expression))return
    await pause(125)
  }
  throw Error(description+' · '+await ev('document.querySelector("#toast")?.textContent || ""'))
}
async function signin(user){
  const {owner}=await api(user,'work/index')
  await call('Page.navigate',{url:origin+'/__signin?as='+user+'&return_to=/workspace.html'})
  const ready='location.origin==='+JSON.stringify(origin)+' && typeof pinMap==="function" && typeof openWorkSheets==="function" && cloud.ready && cloud.owner==='+
    JSON.stringify(owner)+' && !cloud.running && Boolean(document.querySelector("#content [data-apartment-plan]"))'
  for(let i=0;i<200;i++){await pause(100);try{if(await ev(ready))return}catch{}}
  const state=await ev(`({path:location.pathname,ready:typeof cloud==='object'&&cloud.ready,running:typeof cloud==='object'&&cloud.running,editor:typeof openWorkSheets==='function',project:!!document.querySelector('#content [data-apartment-plan]'),status:document.querySelector('#cloud-status')?.textContent})`).catch(()=>null)
  throw Error('Pilot workspace did not finish loading for '+user+' · '+JSON.stringify(state)+' · '+errors.slice(-3).join(' | '))
}
try{
origin=await serverAddress(server,'127.0.0.1')
const pilotDb=new DatabaseSync(join(folder,'.local','dev.sqlite'))
try{
  pilotDb.prepare("INSERT INTO subscriptions VALUES(?,1,datetime('now','+30 days'))").run('owner')
}finally{pilotDb.close()}
await call('Runtime.enable')
await api('master','board/profile',profileData());await api('owner','board/publish',requestData())
const id=(await api('master','board')).available[0].id
await api('master','board/offer',offerData({request:id}))
await api('owner','board/accept',{request:id,offer:(await api('master','board')).sent[0].offer_id})

await signin('owner')
assert.equal(await ev('document.querySelector(".drawing svg")?.getAttribute("aria-label")'),'Интерактивная типовая планировка')
await ev(`(()=>{const pts=(coords)=>coords.map(([x,y])=>({x,y,node:'n'+x+'_'+y}))
const rooms=[{id:'a',name:'Кухня',height:2.7,closed:true,points:pts([[0,0],[4,0],[4,3],[0,3]])},{id:'b',name:'Спальня',height:2.7,closed:true,points:pts([[4,0],[8,0],[8,3],[4,3]])}]
const base={version:3,rooms,openings:[{id:'win',kind:'window',from:'n0_0',to:'n4_0',offset:.5,w:1.2,h:1.3,sill:.85,inside:1,swing:1},{id:'door',kind:'door',from:'n4_0',to:'n4_3',offset:.6,w:.9,h:2.1,inside:1,swing:1}],wallWidths:{'n4_0|n4_3':200},materials:[],fixtures:[]}
const plan=structuredClone(base)
plan.materials.push({id:'mat',room:'a',surface:'floor',name:'Плитка',zone:0,usage:1,waste:10,pack:1.5,price:800})
plan.fixtures.push({id:'socket',name:'Розетка',sheet:'power',room:'a',from:'n4_0',to:'n4_3',offset:1.8,w:.12,d:.1,height:.3,angle:0,group:'К1'},{id:'bed',name:'Кровать',sheet:'furniture',room:'b',from:'n4_0',dx:2,dy:1.5,w:1.6,d:2,height:.55,angle:0,group:''})
plan.fixtures.push({id:'bath',name:'Ванна',sheet:'water',room:'a',from:'n0_0',dx:1.1,dy:1.9,w:1.7,d:.7,height:.6,angle:90,group:''})
plan.fixtures.push({id:'lamp',name:'Светильник',sheet:'power',room:'a',from:'n0_0',dx:2,dy:1.2,w:.3,d:.3,height:2.5,angle:0,group:'К1'})

plan.rooms[0].surveyNote="Не передавать"
plan.openings[0].surveyNote="Не передавать"
base.rooms[0].name='Исходная'
project().issuedAlbums=[{id:'rev1',title:'Ревизия 1',plan:structuredClone(plan),base:structuredClone(base)}]
project().issuedAlbums[0].plan.openings[0].sill=null
project().apartmentPlan=structuredClone(plan);project().apartmentPlan.fixtures=[];save();render()
})()`)
assert.deepEqual(await ev('Array.from(document.querySelectorAll("[data-project-drawing] [data-room]"),el=>el.dataset.room)'),['Кухня','Спальня'])
assert.equal(await ev('document.querySelector("[data-project-drawing] [data-room] polygon").getAttribute("points")'), '0,0 3.9,0 3.9,3 0,3')
const dashboardRoomCenter=await ev('(()=>{const target=document.querySelector(\'[data-project-drawing] [data-room="Спальня"]\');target.scrollIntoView({block:"center"});const b=target.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()')
await mouse('mousePressed',...dashboardRoomCenter);await mouse('mouseReleased',...dashboardRoomCenter)
assert.equal(await ev('room'),'Спальня')
assert.match(await ev('dialog.innerText'),/Спальня/)
await ev('dialog.close();room=""')
console.log('PASS cabinet shows saved measured rooms and uses the selected room for the work dialog')
const projectId=await ev('project().id')
const record=JSON.stringify({id,project:projectId,title:'Контрольный план'})
await ev('syncCloud()')
for(let attempt=0;attempt<30;attempt++){
  const saved=await ev('cloudRequest("record?id="+encodeURIComponent("p:"+ '+JSON.stringify(projectId)+')).catch(()=>null)')
  if(saved?.data?.issuedAlbums?.some(album=>album.id==='rev1'))break
  await ev('syncCloud()')
  if(attempt===29)throw Error('Pilot project did not sync.')
  await pause(150)
}
await ev('selectSharedPlan('+record+')')
await choose('[name=existing]','0')
assert.ok(await ev('!document.querySelector("[data-issued-sheet]").hidden'))

const optOut=process.argv.includes('--without')
const measurePreview=()=>ev('document.querySelector("[data-measure-preview]").textContent')
assert.match(await measurePreview(),/Кухня/)
await choose('[name=issuedSheet]','survey')
assert.match(await measurePreview(),/Исходная/)
await choose('[name=issuedSheet]','power')
assert.equal(await ev('document.querySelector("[name=shareMeasures]").disabled'),true)
await choose('[name=issuedSheet]','layout')
if(optOut)await click('[name=shareMeasures]')
const expected=await measurePreview()
assert.doesNotMatch(expected,/Исходная|Не передавать|Кровать|Розетка|Плитка/)
assert.match(expected,/П2 на С2 · дверь · ширина 900 мм · высота 2100 мм · сверху 600 мм, снизу 1500 мм/)
await click('dialog form > button.primary')
let uploaded
for(let i=0;i<100;i++){await pause(100);uploaded=await api('owner','work/plan?request='+id);if(uploaded.available)break}
assert.ok(uploaded?.available,await ev('document.querySelector("#toast").textContent'))

assert.equal(!!uploaded.fixtureLegend,!optOut)
const denied=await fetch(origin+'/api/work/plan?request='+id,{headers:{Cookie:'dev_account=outside'}})
assert.equal(denied.status,403)
await signin('master')
await call('Emulation.setDeviceMetricsOverride',{width:360,height:780,deviceScaleFactor:1,mobile:true})
await ev('pinMap('+record+')')
assert.match(await ev('dialog.innerText'),/Ревизия 1 · Итоговый план/)
if(!optOut){
assert.equal(await ev('document.querySelectorAll("dialog .shared-plan-file details").length'),2)
await click('dialog .shared-plan-file details summary')
assert.match(await ev('dialog.innerText'),/П1 на С1 · окно · ширина 1200 мм/)
assert.match(await ev('dialog.innerText'),/слева 500 мм, справа 2200 мм/)
assert.doesNotMatch(await ev('dialog.textContent'),/Исходная|Не передавать|Плитка|Розетка/)
assert.ok(await ev('dialog.scrollWidth<=dialog.clientWidth+1'))
}else assert.doesNotMatch(await ev('dialog.textContent'),/Обмеры по помещениям|П1 на С1/)

await ev('document.querySelector(".actual-plan img").decode()')
for(let i=0;i<4;i++)await click('[data-zoom-in]')
await ev('document.querySelector(".shared-viewport").scrollIntoView({block:"center"})')
await pause(180)
const mid=await ev('(()=>{const v=document.querySelector(".shared-viewport"),b=v.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2),v.scrollLeft]})()')
const [x,y,previous]=mid
assert.ok(previous>0)
await mouse('mousePressed',x,y);await mouse('mouseMoved',x-70,y-35);await mouse('mouseReleased',x-70,y-35)
await pause(120)
assert.ok(await ev('document.querySelector(".shared-viewport").scrollLeft')>previous+60)
await click('[data-zoom-reset]')
assert.equal(await ev('document.querySelector(".shared-viewport").scrollLeft'),0)
await click('[data-zoom-in]')
await click('[data-zoom-in]')
await ev('document.querySelector(".shared-viewport").scrollIntoView({block:"center"})')
await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
const [px,py]=await ev('(()=>{const b=document.querySelector(".shared-viewport").getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()')
const underFingers='(()=>{const b=document.querySelector(".actual-plan img").getBoundingClientRect();return [('+px+'-b.x)/b.width,('+py+'-b.y)/b.height]})()'
const pinchAnchor=await ev(underFingers)
const fingers=(type,gap)=>call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
  {id:1,x:px-gap,y:py},{id:2,x:px+gap,y:py}
]})
await fingers('touchStart',32)
await fingers('touchMove',48)
await fingers('touchMove',64)
assert.equal(await ev('document.querySelector(".shared-zoom output").textContent'),'400%')
const zoomedAnchor=await ev(underFingers)
assert.ok(zoomedAnchor.every((value,i)=>Math.abs(value-pinchAnchor[i])<.015),JSON.stringify({pinchAnchor,zoomedAnchor,
  viewport:await ev('(()=>{const v=document.querySelector(".shared-viewport");return [v.clientHeight,v.scrollHeight,v.scrollTop]})()')}))
await fingers('touchEnd')
assert.equal(await ev('document.querySelectorAll("dialog textarea").length'),0)
await fingers('touchStart',56)
await fingers('touchMove',42)
await fingers('touchEnd')
assert.equal(await ev('document.querySelector(".shared-zoom output").textContent'),'300%')
assert.equal(await ev('document.querySelectorAll("dialog textarea").length'),0)
await click('[data-zoom-reset]')
for(let i=0;i<4;i++)await click('[data-zoom-in]')
await ev('document.querySelector(".shared-viewport").scrollIntoView({block:"center"})')
await pause(140)
const touch=(type,x,y)=>call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
await touch('touchStart',x,y)
for(let i=1;i<6;i++){await touch('touchMove',x-14*i,y);await pause(35)}
await touch('touchEnd');await pause(650)
const pos=await ev('(()=>{const v=document.querySelector(".shared-viewport"),r=document.querySelector(".actual-plan img").getBoundingClientRect();return [v.scrollLeft,('+x+'-r.x)/r.width,('+y+'-r.y)/r.height]})()')
assert.ok(pos[0]>previous+25,JSON.stringify(pos))
await touch('touchStart',x,y);await touch('touchEnd');await pause(200)
await choose('dialog [name=room]','Кухня')
await choose('dialog [name=note]','Тест размера')
await click('dialog form > button.primary')
const savedPin='eventsFor('+JSON.stringify(id)+').find(e=>e.kind==="pin")?.extra'
const showingThread='document.querySelector("#dialog-title")?.textContent.startsWith("Обсуждение")'
await waitFor(showingThread+' && Boolean('+savedPin+')','Master pin was not saved')
const pin=await ev(savedPin)
assert.ok(pin,await ev('document.querySelector("#toast").textContent'))
assert.ok(Math.abs(pin.x-pos[1])<.002 && Math.abs(pin.y-pos[2])<.002,JSON.stringify({pin,pos}))
assert.equal(pin.revisionKey,uploaded.revisionKey)
console.log('PASS zoom buttons, two-finger anchor, mouse and touch pan, tap and revision pin')
await ev('pinMap('+record+')')
await ev('document.querySelector(".actual-plan").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))')
await choose('dialog [name=room]','Кухня')
await choose('dialog [name=note]','Вторая отметка для сверки')
const photoPath=join(folder,'survey-photo.png')
writeFileSync(photoPath,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+XcAAAAASUVORK5CYII=','base64'))
const pinFormRoot=(await call('DOM.getDocument')).root.nodeId
const attachmentInput=(await call('DOM.querySelector',{nodeId:pinFormRoot,selector:'dialog [name=attachments]'})).nodeId
await call('DOM.setFileInputFiles',{nodeId:attachmentInput,files:[photoPath]})
await ev(`(() => {
  const fetchNormally = window.fetch
  const attempts = window.pinRetryProbe = { events:0, uploads:[] }
  window.fetch = async (...args) => {
    const response = await fetchNormally(...args)
    if (args[0].startsWith?.('/api/work/upload?') && response.ok) {
      attempts.uploads.push((await response.clone().json()).id)
      if (attempts.uploads.length === 1) throw new Error('Simulated lost upload acknowledgement')
    }
    if (args[0] === '/api/board/event' && response.ok && ++attempts.events === 1)
      throw new Error('Simulated lost acknowledgement')
    return response
  }
  window.restorePinFetch = () => { window.fetch = fetchNormally }
})()`)
for(const attempts of [
  'pinRetryProbe.uploads.length === 1',
  'pinRetryProbe.uploads.length === 2 && pinRetryProbe.events === 1',
]){
  await click('dialog form > button.primary')
  await waitFor(attempts+' && document.querySelector("#toast").textContent.includes("Нет связи") && !dialog.querySelector("form > button.primary")?.disabled',
    'Failed acknowledgement did not leave the form open')
  assert.equal(await ev('dialog.querySelector("[name=note]").value'),'Вторая отметка для сверки')
}
await click('dialog form > button.primary')
const secondPin='eventsFor('+JSON.stringify(id)+').find(e=>e.kind==="pin" && e.note==="Вторая отметка для сверки")'
await waitFor(showingThread+' && Boolean('+secondPin+')','Second master pin was not saved')
const secondPinId=await ev(secondPin+'.id')
assert.match(await ev('document.querySelector("#toast").textContent'),/замечание уже отправлено/)
const attempts=await ev('pinRetryProbe')
assert.equal(attempts.events,2)
assert.equal(attempts.uploads.length,2)
assert.equal(attempts.uploads[0],attempts.uploads[1])
await ev('restorePinFetch()')
const storedPhoto=await ev(secondPin+'.extra.files[0].id')
const photoResponse=await fetch(origin+'/api/work/attachment?id='+storedPhoto,{headers:{Cookie:'dev_account=owner'}})
assert.equal(photoResponse.status,200)
assert.deepEqual(Buffer.from(await photoResponse.arrayBuffer()),readFileSync(photoPath))
console.log('PASS lost upload and pin acknowledgements: one stored pin and one attachment')

await signin('owner')
await ev('refreshMarket()')
await ev('pinMap('+record+')')
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),2)
await ev('dialog.close(); state.active='+JSON.stringify(projectId)+'; page="project"; render()')
await click('[data-work-sheets]')
await choose('[data-archive]','rev1')
await choose('[data-sheet]','water')
assert.equal(await ev('Boolean(dialog.querySelector("[data-fixture=bath]"))'),true)
await choose('[data-sheet]','3d')
assert.ok(await ev('dialog.querySelectorAll("[data-3d-fixture=bath]").length>5'))
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-fixture=socket]"))'),false)
const camera='dialog [data-work-drawing] select'
await choose(camera,'apartment')
assert.deepEqual(await ev('Array.from(dialog.querySelectorAll("[data-3d-floor]"),floor=>floor.dataset["3dFloor"])'),['a','b'])
assert.ok(await ev('dialog.querySelectorAll("[data-3d-fixture=bath]").length>5'))
assert.ok(await ev('dialog.querySelectorAll("[data-3d-fixture=bed]").length>5'))
assert.equal(await ev('dialog.querySelectorAll("[data-3d-door=door]").length'),1)
assert.equal(await ev(`(async () => {
  const floor=dialog.querySelector('[data-3d-floor=a]')
  const points=floor.getAttribute('points')
  const angle=dialog.querySelector('[data-work-drawing] input[type=range]')
  for(const value of [20,35,60]){
    angle.value=value
    angle.dispatchEvent(new Event('input'))
  }
  await new Promise(resolve=>requestAnimationFrame(resolve))
  return floor===dialog.querySelector('[data-3d-floor=a]') && floor.getAttribute('points')!==points
})()`),true)
await ev('dialog.querySelector(".work-board").scrollIntoView({block:"center"})')
const apartmentImage=await call('Page.captureScreenshot',{format:'png'})
writeFileSync(join(folder,'apartment-3d.png'),Buffer.from(apartmentImage.data,'base64'))
await choose(camera,'inside')
// An adjacent bedroom is visible only through the shared open doorway.
assert.ok(await ev('dialog.querySelectorAll("[data-3d-fixture=bed][data-3d-portal=door]").length>0'))
assert.equal(await ev('dialog.querySelectorAll("[data-3d-fixture=bed]:not([data-3d-portal=door])").length'),0)
await click('[data-door-toggle=door]')
assert.equal(await ev('dialog.querySelectorAll("[data-3d-portal=door], [data-3d-fixture=bed]").length'),0)
await click('[data-door-toggle=door]')
assert.ok(await ev('dialog.querySelectorAll("[data-3d-fixture=bed][data-3d-portal=door]").length>0'))
assert.equal(await ev('dialog.querySelectorAll("[data-3d-fixture=bed]:not([data-3d-portal=door])").length'),0)
console.log('PASS inside shows adjacent bed only through open door, closed door hides neighbor')
await choose('[data-archive]','')
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-fixture=bath]"))'),false)
async function clickSheet(x,y){
  const point=await ev(`(()=>{const board=dialog.querySelector('.work-board');board.scrollIntoView({block:'center'});const p=new DOMPoint(${x},${y}).matrixTransform(board.getScreenCTM());return [Math.round(p.x),Math.round(p.y)]})()`)
  await mouse('mousePressed',...point);await mouse('mouseReleased',...point)
}
async function clickVisible(selector){
  const point=await ev(`(()=>{const target=dialog.querySelector(${JSON.stringify(selector)});target.scrollIntoView({block:'nearest',inline:'center'});const b=target.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()`)
  await mouse('mousePressed',...point);await mouse('mouseReleased',...point)
}
await choose('[data-sheet]','power')
await clickVisible('[data-fixture-catalog="Розетка"]')
await clickSheet(4.2,1.8)
assert.equal(await ev('dialog.querySelector("[data-sheet-room]").value'),'b')
assert.equal(await ev('dialog.querySelectorAll("[data-fixture] [data-fixture-symbol=Розетка]").length'),1)
assert.equal(await ev('dialog.querySelector("[data-fixture-code]").textContent'),'Р1')
await clickVisible('[data-fixture-catalog="Выключатель"]')
await clickSheet(3.8,2.1)
assert.equal(await ev('dialog.querySelector("[data-sheet-room]").value'),'a')
assert.deepEqual(await ev('Array.from(dialog.querySelectorAll("[data-fixture-code]"),el=>el.textContent)'),['Р1','В2'])
assert.ok(await ev('!dialog.querySelector("[data-fixture-rotate]")&&!dialog.querySelector("[data-fixture-toolbar]").innerText.includes("90°")'))
const switchAt=await ev(`(()=>{const glyph=dialog.querySelector('[data-fixture-glyph="Выключатель"]');glyph.scrollIntoView({block:'center'});const b=glyph.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()`)
const switchTransform=await ev('dialog.querySelector("[data-fixture-symbol=Выключатель]").parentElement.getAttribute("transform")')
await call('Input.dispatchMouseEvent',{type:'mousePressed',x:switchAt[0],y:switchAt[1],button:'right',buttons:2,clickCount:1})
await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:switchAt[0],y:switchAt[1],button:'right',buttons:0,clickCount:1})
assert.equal(await ev('dialog.querySelector("[data-fixture-symbol=Выключатель]").parentElement.getAttribute("transform")'),switchTransform)
await ev('dialog.querySelector("[data-sheet-tools] details").open=true')
await choose('[data-sheet-tools] select','Выключатель двухклавишный')
await ev('Array.from(dialog.querySelectorAll("[data-sheet-tools] button")).find(b=>b.textContent==="Применить свойства").click()')
assert.equal(await ev('dialog.querySelector(\'[data-fixture-symbol="Выключатель двухклавишный"]\').parentElement.getAttribute("transform")'),switchTransform)
assert.equal(await ev('dialog.querySelector(\'[data-fixture-glyph="Выключатель двухклавишный"] path:last-child\').parentElement.querySelectorAll("path").length'),2)
await clickVisible('[data-fixture-catalog="Выключатель"]')
await clickSheet(1,0.2)
await clickVisible('[data-fixture-catalog="Выключатель трёхклавишный"]')
await clickSheet(2.8,0.2)
assert.equal(await ev('dialog.querySelector(\'[data-fixture-symbol="Выключатель трёхклавишный"] [data-fixture-glyph]\').querySelectorAll("path").length'),3)
console.log('PASS one-, two- and three-key switches, typed symbols and change existing switch without moving it')
await clickVisible('[data-fixture-catalog="Светильник"]')
await clickSheet(2,1.5)
await clickVisible('[data-fixture-catalog="Бра"]')
await clickSheet(6,0.2)
assert.deepEqual(await ev('Array.from(dialog.querySelectorAll("[data-fixture-code]"),el=>el.textContent)'),['Р1','В2к-2','В3','В3к-4','СВ5','Б6'])
assert.ok(await ev('!dialog.querySelector("[data-fixture-rotate]")'))
await ev('dialog.querySelector(".work-board").scrollIntoView({block:"center"})')
const electricalImage=await call('Page.captureScreenshot',{format:'png'})
writeFileSync(join(folder,'electrical-symbols.png'),Buffer.from(electricalImage.data,'base64'))
console.log('PASS distinct power symbols, wall alignment, ceiling and wall luminaires, no rotation controls for points')
await choose('[data-sheet]','water')
await clickVisible('[data-fixture-catalog="Ванна"]')
await clickSheet(6,1.4)
assert.match(await ev('dialog.querySelector("[data-fixture-toolbar]").innerText'),/1700 × 700 мм/)
const bathFootprint=await ev(`(()=>{const rect=dialog.querySelector('[data-fixture-footprint]'),matrix=rect.getScreenCTM(),b=rect.getBoundingClientRect();return [b.width/matrix.a,b.height/matrix.d]})()`)
assert.ok(Math.abs(bathFootprint[0]-1.7)<.02&&Math.abs(bathFootprint[1]-.7)<.02,JSON.stringify(bathFootprint))
await ev('Array.from(dialog.querySelectorAll("[data-fixture-toolbar] button")).find(b=>b.textContent==="Удалить").click()')
await clickVisible('[data-fixture-catalog="Душевой поддон"]')
await clickSheet(2,1.4)
const shower=await ev('dialog.querySelector("[data-fixture]").dataset.fixture')
const showerSelector=JSON.stringify('[data-fixture="'+shower+'"]')
const dragPoints=await ev(`(()=>{const b=dialog.querySelector('.work-board');b.scrollIntoView({block:'center'});const matrix=b.getScreenCTM(),item=b.querySelector(${showerSelector}),center=item.transform.baseVal.getItem(0).matrix;return [[center.e,center.f],[2.5,1.8]].map(([x,y])=>{const p=new DOMPoint(x,y).matrixTransform(matrix);return [Math.round(p.x),Math.round(p.y)]})})()`)
await mouse('mousePressed',...dragPoints[0]);await mouse('mouseMoved',...dragPoints[1]);await mouse('mouseReleased',...dragPoints[1])
const showerMoved=await ev(`(()=>{const p=dialog.querySelector(${showerSelector}).transform.baseVal.getItem(0).matrix;return [p.e,p.f]})()`)
assert.ok(Math.abs(showerMoved[0]-2.5)<.06&&Math.abs(showerMoved[1]-1.8)<.06,JSON.stringify(showerMoved))
const rotationPoints=await ev(`(()=>{const b=dialog.querySelector('.work-board');b.scrollIntoView({block:'center'});const item=b.querySelector(${showerSelector}),h=item.querySelector('[data-fixture-rotate]').getBoundingClientRect(),m=item.transform.baseVal.getItem(0).matrix,c=new DOMPoint(m.e,m.f).matrixTransform(b.getScreenCTM()),x=h.x+h.width/2,y=h.y+h.height/2,dx=x-c.x,dy=y-c.y;return [[x,y],[c.x+(dx-dy)/Math.SQRT2,c.y+(dx+dy)/Math.SQRT2]].map(p=>p.map(Math.round))})()`)
await mouse('mousePressed',...rotationPoints[0]);await mouse('mouseMoved',...rotationPoints[1]);await mouse('mouseReleased',...rotationPoints[1])
const rotation=await ev(`dialog.querySelector(${showerSelector}).transform.baseVal.getItem(1).angle`)
assert.ok(Math.abs(rotation-45)<5,'rotation '+rotation)
const rightPoint=await ev(`(()=>{const b=dialog.querySelector('.work-board');b.scrollIntoView({block:'center'});const m=b.querySelector(${showerSelector}).transform.baseVal.getItem(0).matrix,p=new DOMPoint(m.e,m.f).matrixTransform(b.getScreenCTM());return [Math.round(p.x),Math.round(p.y)]})()`)
await call('Input.dispatchMouseEvent',{type:'mousePressed',x:rightPoint[0],y:rightPoint[1],button:'right',buttons:2,clickCount:1})
await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:rightPoint[0],y:rightPoint[1],button:'right',buttons:0,clickCount:1})
assert.ok(Math.abs(await ev(`dialog.querySelector(${showerSelector}).transform.baseVal.getItem(1).angle`)-rotation-90)<.01)
await ev('Array.from(dialog.querySelectorAll("[data-fixture-toolbar] button")).find(b=>b.textContent==="↶ 90°").click()')
assert.ok(Math.abs(await ev(`dialog.querySelector(${showerSelector}).transform.baseVal.getItem(1).angle`)-rotation)<.01)
await ev('dialog.querySelector("[data-fixture-toolbar]").scrollIntoView({block:"start"})')
const placementImage=await call('Page.captureScreenshot',{format:'png'})
writeFileSync(join(folder,'fixture-placement.png'),Buffer.from(placementImage.data,'base64'))
await choose('[data-sheet]','layout')
assert.equal(await ev('dialog.querySelectorAll("[data-fixture]").length'),7)
await choose('[data-sheet]','water')
await clickSheet(showerMoved[0],showerMoved[1])
console.log('PASS real catalog clicks place two electrical points in different rooms, move and rotate a shower, and show all items on the layout')
await choose('[name=fixture-offset-x]','1600')
await choose('[name=fixture-offset-y]','1300')
await ev('Array.from(dialog.querySelectorAll("[data-sheet-tools] button")).find(b=>b.textContent==="Применить свойства").click()')
assert.deepEqual(await ev(`(() => {
  const marker=dialog.querySelector('[data-fixture-origin="a|n0_0"]')
  const item=dialog.querySelector(${JSON.stringify('[data-fixture="'+shower+'"]')})
  const center=item.transform.baseVal.getItem(0).matrix
  return [Math.round((center.e-marker.cx.baseVal.value)*1000),Math.round((center.f-marker.cy.baseVal.value)*1000)]
})()`),[1600,1300])
console.log('PASS exact offsets from the marked inner corner move a free-standing fixture')
await choose('[data-sheet]','3d')
assert.equal(await ev('Boolean(dialog.querySelector('+JSON.stringify('[data-3d-fixture="'+shower+'"]')+'))'),true)
await choose('[data-sheet]','finish')
await clickVisible('[data-finish-preset="6"]')
await choose('[data-sheet-room]','b')
assert.deepEqual(await ev(`(()=>{const form=dialog.querySelector('[data-sheet-tools]');return ['Поверхность','Материал','Единица материала','Расход, л/м²','Цена упаковки, ₽'].map(name=>Array.from(form.querySelectorAll('label')).find(el=>el.firstChild.textContent===name).querySelector('input,select').value)})()`),['ceiling','Краска','л','',''])
await choose('[data-sheet]','3d')
await click('dialog form > button.primary')
await waitFor(`(async()=>{await syncCloud();const r=await cloudRequest('record?id='+encodeURIComponent('p:'+${JSON.stringify(projectId)}));const items=r.data.apartmentPlan.fixtures;return items.some(f=>f.id===${JSON.stringify(shower)}&&Math.abs(f.angle-45)<5)&&items.length===7&&items.filter(f=>f.sheet==='power').every(f=>f.angle===0)&&items.some(f=>f.name==='Выключатель двухклавишный'&&f.height===.9)&&items.some(f=>f.name==='Выключатель трёхклавишный'&&f.height===.9)})()`, 'Placed items did not persist')
await call('Network.enable')
await call('Network.setCacheDisabled',{cacheDisabled:true})
await call('Fetch.enable',{patterns:[{urlPattern:'*/planner.js'}]})
try{await signin('owner');assert.ok(delayedPlannerRequest,'Planner response was not delayed')}
finally{await call('Fetch.disable');await call('Network.setCacheDisabled',{cacheDisabled:false})}
console.log('PASS cabinet waits for the delayed planner script when reopening a saved project')
await click('[data-work-sheets]')
await choose('[data-sheet]','removal')
assert.match(await ev('dialog.innerText'),/Лист формируется автоматически из изменений варианта планировки/)
await ev('Array.from(dialog.querySelectorAll("button")).find(b=>b.textContent==="Сохранить листы и открыть редактор стен").click()')
assert.ok(await ev('Boolean(dialog.querySelector(".apartment-planner"))'))
await ev('dialog.close();openWorkSheets()')
await choose('[data-sheet]','3d')
assert.equal(await ev('Boolean(dialog.querySelector('+JSON.stringify('[data-3d-fixture="'+shower+'"]')+'))'),true)
await choose('[data-archive]','rev1')
assert.equal(await ev('Boolean(dialog.querySelector('+JSON.stringify('[data-3d-fixture="'+shower+'"]')+'))'),false)
await choose('[data-sheet]','water')
assert.equal(await ev('dialog.querySelectorAll("[data-fixture-catalog]").length'),0)
assert.match(await ev('dialog.innerText'),/Архивная ревизия доступна для просмотра/)
console.log('PASS plumbing models follow room, placement and selected revision')
await choose('[data-sheet]','quantities')
assert.match(await ev('dialog.innerText'),/Проверить на объекте/)
assert.match(await ev('dialog.innerText'),/П1 · С1\s+Измерить высоту от пола до подоконника/)
await click('button[aria-label^="Показать на плане П1"]')
assert.equal(await ev('document.querySelector("[data-sheet]").value'),'layout')
assert.equal(await ev('document.querySelector("[data-survey-mark]").dataset.surveyMark'),'П1')
assert.match(await ev('document.querySelector("[data-sheet-message]").textContent'),/подоконника/)
await ev('Array.from(dialog.querySelectorAll("button")).find(b=>b.textContent==="К списку обмеров").click()')
assert.match(await ev('document.activeElement.textContent'),/П1 · С1/)
await click('button[aria-label^="Показать на плане С3"]')
assert.equal(await ev('document.querySelector("[data-survey-mark]").dataset.surveyMark'),'С3')
assert.equal(await ev('document.querySelector("[data-archive]").value'),'rev1')
await choose('[data-archive]','')
assert.equal(await ev('document.querySelectorAll("[data-survey-mark]").length'),0)
await choose('[data-archive]','rev1')
console.log('PASS survey checklist highlights a window and wall in their selected revision')
await choose('[data-sheet]','elevation')
const windowGeometry=await ev(`(() => {
  const aperture=dialog.querySelector('[data-elevation-opening=win]')
  const wall=aperture.parentElement.querySelector('[data-elevation-face]')
  const plan=project().issuedAlbums.find(album=>album.id==='rev1').plan
  const panel=room3DGeometry(plan,plan.rooms[0]).panels.find(entry=>entry.cuts.some(c=>c.id==='win'))
  const cut=panel.cuts.find(c=>c.id==='win')
  const round = values => values.map(value=>Math.round(Number(value)*1000))
  return {
    wall:round([wall.getAttribute('width')]),
    elevation:round([aperture.getAttribute('x'),aperture.getAttribute('width'),aperture.getAttribute('height')]),
    volume:round([panel.start.x+cut.start,cut.end-cut.start,cut.head-cut.sill]),
    marker:aperture.nextElementSibling.textContent,
  }
})()`)
assert.deepEqual(windowGeometry,{wall:[3900],elevation:[500,1200,1300],volume:[500,1200,1300],marker:'П1'})
assert.match(await ev('dialog.querySelector("[data-elevation-opening=win]").closest("figure").innerText'),/слева 0.5 м, справа 2.2 м/)
console.log('PASS opening numbers, inside wall span and dimensions match on the elevation and in 3D')
const mounting=await ev(`(() => {
  const plan=structuredClone(project().issuedAlbums.find(album=>album.id==='rev1').plan)
  const socket=plan.fixtures.find(item=>item.id==='socket')
  Object.assign(socket,{from:socket.to,to:socket.from,offset:1.2})
  plan.wallWidths['n0_0|n4_0']=100
  const preview=document.createElement('div')
  drawElevations(preview,plan,plan.rooms[0],new Set(['n4_0|n4_3']))
  const marker=preview.querySelector('[data-elevation-fixture=socket]')
  return {
    point:['cx','cy'].map(attr=>Math.round(Number(marker.getAttribute(attr))*1000)),
    row:preview.querySelector('[aria-label="Монтажные привязки"] li').textContent,
    plan:sheetFixtureRows(plan,'power')[0].at(-1),
  }
})()`)
assert.deepEqual(mounting.point,[1800,2400])
assert.match(mounting.row,/Розетка · К1 · 1750 мм от левого и 1200 мм от правого внутреннего угла · 300 мм от пола до центра/)
assert.match(mounting.plan,/1750 мм от верхнего и 1200 мм от нижнего/)
assert.match(await ev('dialog.querySelector("[data-elevation-fixture=socket]").closest("figure").innerText'),/1800 мм от левого.*300 мм от пола/)
console.log('PASS wall fixture offsets agree between plan, elevation and reversed mounting anchor')
const availableTabs=async()=>await (await fetch(debug+'/json/list')).json()
async function printAlbum(checkPreview){
  const existing=new Set((await availableTabs()).map(tab=>tab.id))
  await click('[data-album-options] button')
  let pdfTab
  for(let attempt=0;attempt<30 && !pdfTab;attempt++){
    pdfTab=(await availableTabs()).find(tab=>!existing.has(tab.id)&&tab.type==='page')
    if(!pdfTab)await pause(100)
  }
  assert.ok(pdfTab,'Album preview did not open.')
  const pdfSocket=new WebSocket(pdfTab.webSocketDebuggerUrl)
  await new Promise((ok,fail)=>{pdfSocket.onopen=ok;pdfSocket.onerror=fail})
  function fromPreview(method,params){
    return new Promise((ok,fail)=>{
      const timeout=setTimeout(()=>fail(Error(method+' timed out in the album preview')),10000)
      pdfSocket.onmessage=event=>{
        const reply=JSON.parse(event.data)
        if(reply.id!==1)return
        clearTimeout(timeout)
        if(reply.error)fail(Error(reply.error.message))
        else ok(reply.result)
      }
      pdfSocket.send(JSON.stringify({id:1,method,params}))
    })
  }
  try{
    if(checkPreview){
      const expression=`Array.from(document.querySelectorAll('section:has(> table)'), section=>({
        heading:section.querySelector('h2')?.textContent,
        rows:Array.from(section.querySelectorAll('tr'),row=>row.innerText)
      }))`
      const {result,exceptionDetails}=await fromPreview('Runtime.evaluate',{expression,returnByValue:true})
      assert.equal(exceptionDetails,undefined)
      checkPreview(result.value)
    }
    const printed=await fromPreview('Page.printToPDF',{preferCSSPageSize:true,printBackground:true})
    return Buffer.from(printed.data,'base64')
  }finally{
    pdfSocket.close()
    await fetch(debug+'/json/close/'+pdfTab.id)
    await call('Page.bringToFront')
  }
}
await click('[data-album]')
await ev('document.querySelectorAll("[name=album-page]").forEach(input=>{input.checked=["survey","layout","power"].includes(input.value)})')
const pdf=await printAlbum(tables=>{
  const original=tables.find(table=>table.heading==='Исходный план · Проверить на объекте')
  assert.ok(original,'The original drawing is missing its field checks')
  assert.ok(original.rows.some(row=>/Исходная\s+С3\s+Измерить толщину стены/.test(row)))
  assert.ok(!original.rows.some(row=>row.includes('П1 · С1')))
  const checks=tables.find(table=>table.heading==='Итоговый план · Проверить на объекте')
  assert.ok(checks?.rows.some(row=>/Кухня\s+П1 · С1\s+Измерить высоту от пола до подоконника/.test(row)))
  const power=tables.find(table=>table.heading==='Электрика и освещение')
  assert.ok(power?.rows.some(row=>/Светильник.*У1.*2000 мм вправо, 1200 мм вниз/.test(row)))
})
console.log('PASS original and final PDFs list field measurements from their own drawings')
const pdfPath=join(folder,'control-album.pdf')
writeFileSync(pdfPath,pdf)
await ev('pinMap('+record+')')
await click('[data-next-plan]')
const root=(await call('DOM.getDocument')).root.nodeId
for(const field of ['attachment','album']){
 const {nodeId}=await call('DOM.querySelector',{nodeId:root,selector:'input[name='+field+']'})
 await call('DOM.setFileInputFiles',{nodeId,files:[pdfPath]})
}
await choose('input[name=sheet]','3')
await click('dialog form > button.primary')
for(let i=0;i<80;i++){await pause(100);if(await ev('!!document.querySelector("[data-plan-history]")'))break}
assert.equal(await ev('document.querySelectorAll("[data-plan-history] option").length'),2,await ev('document.querySelector("#toast").textContent'))
await signin('master')
await ev('refreshMarket()')
await ev('pinMap('+record+')')
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),0)
assert.match(await ev('dialog.innerText'),/Страница 3 из /)
const current=await ev('document.querySelector("[data-plan-history]").value')
assert.notEqual(current,uploaded.revisionKey)
const download=await ev('document.querySelector("a[href*=plan-album]").href')
assert.ok(download.includes(current))
const received=await fetch(download,{headers:{Cookie:'dev_account=master'}})
assert.equal(received.status,200)
assert.deepEqual(Buffer.from(await received.arrayBuffer()),readFileSync(pdfPath))
await click('[data-album-preview] summary')
await waitFor('Boolean(dialog.querySelector("[data-album-preview] canvas:not([hidden])"))','The PDF did not open in the master cabinet')
assert.ok(await ev('dialog.scrollWidth<=dialog.clientWidth+1'))
const pdfViewport='dialog.querySelector("[data-album-preview] .shared-viewport")'
const pdfZoom='dialog.querySelector("[data-album-preview] output").textContent'
await click('[data-album-preview] [data-zoom-in]')
await click('[data-album-preview] [data-zoom-in]')
assert.equal(await ev(pdfZoom),'200%')
const [pdfX,pdfY]=await ev(`(()=>{const viewport=${pdfViewport};viewport.scrollIntoView({block:'center'});
  const b=viewport.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()`)
const pdfFingers=(type,gap)=>call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
  {id:1,x:pdfX-gap,y:pdfY},{id:2,x:pdfX+gap,y:pdfY}
]})
await pdfFingers('touchStart',32)
await pdfFingers('touchMove',48)
await pdfFingers('touchEnd')
assert.equal(await ev(pdfZoom),'300%')
const beforePdfDrag=await ev(pdfViewport+'.scrollLeft')
await touch('touchStart',pdfX,pdfY)
for(let i=1;i<6;i++){await touch('touchMove',pdfX-i*14,pdfY);await pause(35)}
await touch('touchEnd')
await waitFor(pdfViewport+'.scrollLeft>'+String(beforePdfDrag+25),'The enlarged PDF did not pan')
assert.ok(await ev('dialog.scrollWidth<=dialog.clientWidth+1'))
await choose('[data-album-preview] select','2')
await waitFor('dialog.querySelector("[data-album-preview] canvas:not([hidden])")?.getAttribute("aria-label")?.startsWith("Страница 2 из ")',
  'The cabinet did not render the second PDF page')
assert.equal(await ev(pdfZoom),'100%')
console.log('PASS the master can zoom, pan and turn pages of the PDF without downloading it')

 // Exercise the real shared-plan and PDF dialogs at phone widths, not just
 // the landing page. Keep all intentional overflow inside the viewports.
const phoneSizes=[[320,640],[360,780],[390,844],[414,896],[780,360]]
const setPhoneSize=async(width,height)=>{
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true})
  await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
}
const mobileLayout=()=>ev(`(()=>{
  const plan=dialog.querySelector('.actual-plan')
  const preview=dialog.querySelector('[data-album-preview]')
  const canvas=preview.querySelector('canvas')
  const planViewport=plan.parentElement,pdfViewport=canvas.parentElement
  const controls=[...dialog.querySelectorAll('[data-plan-zoom] button,[data-album-preview] .shared-zoom button')]
  const inside=el=>{
    const rect=el.getBoundingClientRect(),outer=dialog.getBoundingClientRect()
    return rect.width>0&&rect.left>=outer.left-1&&rect.right<=outer.right+1
  }
  return {
    width:document.documentElement.clientWidth,
    dialogFits:dialog.scrollWidth<=dialog.clientWidth+1,
    planFits:inside(planViewport)&&planViewport.clientWidth>0,
    pdfFits:inside(pdfViewport)&&pdfViewport.clientWidth>0,
    controlsFit:controls.length===6&&controls.every(inside),
    touchTargets:controls.every(el=>{const r=el.getBoundingClientRect();return r.width>=43&&r.height>=43}),
    page:canvas.getAttribute('aria-label'),
    visible:!canvas.hidden&&canvas.width>0&&canvas.height>0,
    planZoom:dialog.querySelector('[data-plan-zoom] output').textContent,
    pdfZoom:preview.querySelector('output').textContent,
    planPan:planViewport.scrollWidth>planViewport.clientWidth+1,
    pdfPan:pdfViewport.scrollWidth>pdfViewport.clientWidth+1,
    revision:dialog.querySelector('[data-plan-history]').value
  }
})()`)
try {
  for(const [width,height] of phoneSizes){
    await setPhoneSize(width,height)
    await click('[data-plan-zoom] [data-zoom-reset]')
    await click('[data-album-preview] [data-zoom-reset]')
    const fitted=await mobileLayout()
    assert.equal(fitted.width,width,'unexpected mobile viewport '+JSON.stringify(fitted))
    assert.ok(fitted.dialogFits&&fitted.planFits&&fitted.pdfFits&&fitted.controlsFit&&fitted.touchTargets,
      'mobile layout '+width+'x'+height+' '+JSON.stringify(fitted))
    assert.ok(fitted.visible&&fitted.page?.startsWith('Страница 2 из '),JSON.stringify(fitted))
    assert.equal(fitted.revision,current)
    assert.equal(fitted.planZoom,'100%');assert.equal(fitted.pdfZoom,'100%')
    await click('[data-plan-zoom] [data-zoom-in]')
    await click('[data-album-preview] [data-zoom-in]')
    const enlarged=await mobileLayout()
    assert.equal(enlarged.planZoom,'150%');assert.equal(enlarged.pdfZoom,'150%')
    assert.ok(enlarged.planPan&&enlarged.pdfPan&&enlarged.dialogFits,
      'mobile zoom '+width+'x'+height+' '+JSON.stringify(enlarged))
    await click('[data-plan-zoom] [data-zoom-reset]')
    await click('[data-album-preview] [data-zoom-reset]')
  }
  // Closing a PDF and reopening it on the same revision must start at page
  // one, fitted, rather than keep stale zoom or a previous canvas.
  await click('[data-album-preview] [data-zoom-in]')
  await click('[data-album-preview] summary')
  await waitFor('!dialog.querySelector("[data-album-preview]").open','PDF preview did not close')
  await click('[data-album-preview] summary')
  await waitFor('dialog.querySelector("[data-album-preview] canvas:not([hidden])")?.getAttribute("aria-label")?.startsWith("Страница 1 из ")',
    'PDF preview did not reopen on page one')
  const reopened=await mobileLayout()
  assert.equal(reopened.pdfZoom,'100%')
  assert.equal(reopened.revision,current)
  assert.ok(reopened.visible&&reopened.dialogFits)
} finally {
  await setPhoneSize(360,780)
}
console.log('PASS mobile viewport matrix 320/360/390/414 and landscape 780x360, PDF close/reopen')

await choose('[data-plan-history]',uploaded.revisionKey)
await waitFor('dialog.innerText.includes("Архивная версия")','The archived sheet did not open')
assert.match(await ev('dialog.innerText'),/Архивная версия/)
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),2)
assert.equal(await ev('document.querySelectorAll("a[href*=plan-album]").length'),0)
assert.equal(await ev('document.querySelectorAll("[data-album-preview]").length'),0)
assert.match(await ev('dialog.innerText'),/Тест размера/)
assert.ok(await ev('dialog.scrollWidth<=dialog.clientWidth+1'))
await click('.actual-plan img')
assert.equal(await ev('document.querySelectorAll("dialog textarea").length'),0)
await choose('[data-plan-history]',current)
await waitFor('Boolean(dialog.querySelector("[data-album-preview]"))','The current sheet did not reopen')
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),0)
await ev('thread(requestRecord('+JSON.stringify(id)+'))')
const secondLink='[data-map-pin="'+secondPinId+'"]'
assert.equal(await ev('document.querySelector('+JSON.stringify(secondLink)+').dataset.mapVersion'),uploaded.revisionKey)
await click(secondLink)
await waitFor('document.activeElement?.dataset.jump === '+JSON.stringify(secondPinId),'Exact archived marker did not receive focus')
assert.match(await ev('dialog.innerText'),/Архивная версия/)
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),2)
assert.equal(await ev('document.querySelector("[data-jump][aria-current=location]").dataset.jump'),secondPinId)
console.log('PASS owner sent replacement PDF; master opened the exact archived pin from the discussion')
assert.equal(await ev('document.querySelectorAll("[data-plan-access]").length'),0)
await signin('owner');await ev('refreshMarket()')
await ev('pinMap('+record+',false,'+JSON.stringify(uploaded.revisionKey)+')')
const changeAccess=async(label)=>{
 await click('dialog details:has([data-plan-access]) summary')
 await click('[data-plan-access]')
 await waitFor('document.querySelector("[data-plan-access]")?.textContent === '+JSON.stringify(label),'Plan access did not change')
}
await changeAccess('Вернуть доступ мастеру')
assert.match(await ev('dialog.innerText'),/Доступ мастера закрыт/)
assert.equal(await ev('document.querySelectorAll("[data-jump]").length'),2)
const status=async path=>(await fetch(origin+'/api/work/'+path,{headers:{Cookie:'dev_account=master'}})).status
for(const path of ['plan?request='+id,'plan?request='+id+'&revision='+uploaded.revisionKey,'plan-album?request='+id+'&revision='+current])assert.equal(await status(path),403)
await changeAccess('Закрыть доступ мастеру')
assert.match(await ev('dialog.innerText'),/Доступ мастера открыт/)
assert.equal(await status('plan-album?request='+id+'&revision='+current),200)
assert.equal(await status('plan?request='+id+'&revision='+uploaded.revisionKey),200)
console.log('PASS owner revoked from archive, closed both plans and PDF, restored original links')

// Keep the demonstration project intact for the optional phone preview.
await ev(`(() => {
  dialog.close()
  const copy = structuredClone(project())
  copy.id = uid()
  copy.name = 'Проверка синхронизации листов'
  state.projects.push(copy)
  state.active = copy.id
  save()
})()`)
const syncProjectId = await ev('project().id')
const syncRecord = JSON.stringify('p:' + syncProjectId)
const getSyncRecord = 'cloudRequest("record?id=" + encodeURIComponent(' + syncRecord + '))'
await waitFor('(async () => { await syncCloud(); return (await ' + getSyncRecord +
  '.catch(() => null))?.data?.apartmentPlan.materials[0]?.price === 800 })()', 'Initial sheets did not sync')
await ev('openWorkSheets()')
await choose('[data-sheet]', 'finish')
const sheetButton = label => ev('Array.from(dialog.querySelectorAll("button")).find(b => b.textContent === ' +
  JSON.stringify(label) + ').click()')
await sheetButton('Изменить · Плитка')
await ev('Array.from(dialog.querySelectorAll("label")).find(label => label.textContent === "Цена упаковки, ₽").querySelector("input").value = "900"')
await sheetButton('Применить изменения')
await ev(`(async () => {
  const remote = await ${getSyncRecord}
  remote.data.apartmentPlan.rooms[0].height = 3.2
  await cloudRequest('record', { id: ${syncRecord}, version: remote.version, data: remote.data })
  await syncCloud()
})()`)
assert.equal(await ev('project().apartmentPlan.rooms[0].height'), 2.7)
await sheetButton('Сохранить листы')
const conflictCopy = 'state.projects.find(p => p.name === "Проверка синхронизации листов · копия с устройства")'
await waitFor('(async () => { await syncCloud(); return Boolean(' + conflictCopy + ') })()', 'No copy for conflicting sheet edits')
assert.equal(await ev('project().apartmentPlan.rooms[0].height'), 3.2)
assert.equal(await ev('project().apartmentPlan.materials[0].price'), 800)
assert.equal(await ev(conflictCopy + '.apartmentPlan.rooms[0].height'), 2.7)
const copyId = await ev(conflictCopy + '.id')
const copyRecord = JSON.stringify('p:' + copyId)
await waitFor('(async () => { await syncCloud(); return (await cloudRequest("record?id=" + encodeURIComponent(' +
  copyRecord + ')).catch(() => null))?.data?.apartmentPlan.materials[0]?.price === 900 })()', 'Copy with sheet edits did not sync')
console.log('PASS concurrent geometry and sheet edits both persisted on the server')

await call('Network.enable')
const connection = { latency:0, downloadThroughput:-1, uploadThroughput:-1 }
await call('Network.emulateNetworkConditions', { ...connection, offline:true })
try {
  await ev('openApartmentPlanner()')
  await choose('[name=planner-height]', '3.3')
  await click('dialog form > button.primary')
  await waitFor('!dialog.open && document.querySelector("#cloud-status").textContent.includes("ожидают синхронизации")',
    'Offline edit was not queued')
  assert.equal(await ev('readCabinet(cacheKey).then(cache => cache.state.projects.find(p => p.id === ' +
    JSON.stringify(syncProjectId) + ').apartmentPlan.rooms[0].height)'), 3.3)
} finally {
  await call('Network.emulateNetworkConditions', { ...connection, offline:false })
}
await waitFor(getSyncRecord + '.then(record => record.data?.apartmentPlan.rooms[0].height === 3.3).catch(() => false)',
  'Plan did not sync automatically after reconnecting')
console.log('PASS offline plan edit persisted locally and reached the server automatically on reconnect')

// A second, distinct offline edit must survive actual destruction of the tab.
// Do not reconnect or call syncCloud in the old tab before closing it.
const recoveryPath='work/record?id='+encodeURIComponent('p:'+syncProjectId)
const beforeRestart=await api('owner',recoveryPath)
assert.equal(beforeRestart.data.apartmentPlan.rooms[0].height,3.3)
await waitFor(`(async()=>{
  const cache=await readCabinet(cacheKey)
  return !cloud.running && cache?.meta?.[${syncRecord}]?.version===${beforeRestart.version}
})()`,'The preceding server version was not saved to IndexedDB')
const originalDeviceKey=await ev('cacheKey')
const originalProjectIds=await ev('state.projects.map(p=>p.id).sort()')
let pendingProject
await call('Network.emulateNetworkConditions',{...connection,offline:true})
try {
  await ev('openApartmentPlanner()')
  await choose('[name=planner-height]','3.4')
  await click('dialog form > button.primary')
  await waitFor('!dialog.open && document.querySelector("#cloud-status").textContent.includes("ожидают синхронизации")',
    'The second offline edit was not queued')
  const cached=await ev(`(async()=>{
    const cache=await readCabinet(cacheKey)
    return {project:cache.state.projects.find(p=>p.id===${JSON.stringify(syncProjectId)}),
      version:cache.meta[${syncRecord}]?.version,active:cache.state.active}
  })()`)
  pendingProject=cached.project
  assert.equal(cached.active,syncProjectId)
  assert.equal(cached.version,beforeRestart.version)
  assert.equal(pendingProject.apartmentPlan.rooms[0].height,3.4)
  assert.deepEqual(pendingProject.issuedAlbums,beforeRestart.data.issuedAlbums)
  assert.deepEqual(await api('owner',recoveryPath),beforeRestart,'Offline changes unexpectedly reached the server')
  assert.equal(await ev('navigator.onLine'),false)
  await replacePilotTab()
} catch(error) {
  // Restore the connection only on a failed scenario, for cleanup.
  await call('Network.emulateNetworkConditions',{...connection,offline:false}).catch(()=>{})
  throw error
}
// New target has a new JS realm and no offline emulation. The server must
// still contain the old revision until normal workspace startup restores IDB.
assert.deepEqual(await api('owner',recoveryPath),beforeRestart)
await call('Runtime.enable')
await call('Network.enable')
await call('Emulation.setDeviceMetricsOverride',{width:360,height:780,deviceScaleFactor:1,mobile:true})
await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
await signin('owner')
assert.equal(await ev('navigator.onLine'),true)
assert.equal(await ev('cacheKey'),originalDeviceKey)
assert.equal(await ev('state.active'),syncProjectId)
await waitFor(getSyncRecord+'.then(record=>record.data?.apartmentPlan.rooms[0].height===3.4).catch(()=>false)',
  'The new tab did not automatically recover and upload the pending edit')
const recovered=await api('owner',recoveryPath)
assert.equal(recovered.version,beforeRestart.version+1)
assert.deepEqual(recovered.data,pendingProject)
assert.deepEqual(await ev('project()'),pendingProject)
assert.deepEqual(await ev('state.projects.map(p=>p.id).sort()'),originalProjectIds)
await waitFor(`(async()=>{
  const cache=await readCabinet(cacheKey)
  return !cloud.running && cache?.meta?.[${syncRecord}]?.version===${recovered.version}
})()`,'The recovered server version was not saved to IndexedDB')
console.log('PASS closed offline tab restored saved edit in a new tab, synced once and preserved archives')


await ev(`(() => {
  const album = project().issuedAlbums[0]
  album.date = '2026-12-01T10:00:00.000Z'
  delete album.workRows
  openPlanBackup()
})()`)
await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder})
await click('[data-download-plan]')
let backupFile
for(let attempt=0;attempt<150 && !backupFile;attempt++){
  backupFile=readdirSync(folder).find(name=>name.endsWith(' — план.json'))
  if(!backupFile)await pause(100)
}
assert.ok(backupFile,'Plan backup download is missing')
const backupContents=readFileSync(join(folder,backupFile))
const backup=JSON.parse(backupContents.toString('utf8'))
assert.equal(backup.albums[0].workRows,undefined)
// Chromium can still touch its download after the completed file appears.
const backupPath=join(folder,'legacy-backup-import.json')
writeFileSync(backupPath,backupContents)
const backupRoot=(await call('DOM.getDocument')).root.nodeId
const backupInput=(await call('DOM.querySelector',{nodeId:backupRoot,selector:'dialog [name=backup]'})).nodeId
await call('DOM.setFileInputFiles',{nodeId:backupInput,files:[backupPath]})
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().issuedAlbums.length === 2','Could not restore a legacy plan backup')
assert.equal(await ev('readPlanVariants(project())[0].id'),'base')
assert.equal(await ev('project().apartmentPlan.rooms[0].height'),3.4)
const restoredArchive=await ev('project().issuedAlbums.at(-1).id')
await ev('openWorkSheets()')
await choose('[data-archive]',restoredArchive)
await choose('[data-sheet]','quantities')
assert.match(await ev('dialog.innerText'),/Для этой ревизии смета работ не была сохранена/)
assert.match(await ev('dialog.innerText'),/Кухня/)
await ev('dialog.close()')
console.log('PASS downloaded and restored legacy backup with a revision without work prices')

const originalRates=(await api('owner','board')).rates
const {rateVersion:issuedPriceVersion}=await api('owner','board/rates',{rates:{'1:2':12500}})
await ev(`(() => {
  project().jobs = [{id:'rate-qa',trade:1,rooms:['Кухня'],req:[],volumes:{}}]
  state.rateCards ||= {}
  state.rateCards[state.user.id] = {'1:2':12500}
})()`)
await ev('refreshMarket()')
const laminateInput='dialog.querySelector("[name=v2]")'
async function setLaminateVolume(value){
  await ev(`(()=>{const input=${laminateInput};input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
}
await ev('volumesForm("rate-qa")')
const originalAutomaticVolume=Number(await ev(laminateInput+'.placeholder'))
assert.ok(originalAutomaticVolume>10)
await setLaminateVolume('10')
assert.match(await ev('dialog.querySelector("#volume-source-2").textContent'),/Введено вручную.*По обмерам/)
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().jobs[0].volumes[2]===10','Manual work quantity did not save')
await ev('openWorkSheets()')
await choose('[data-sheet]','quantities')
const laminateRow='Array.from(dialog.querySelectorAll("tr")).find(row=>row.cells[2]?.textContent==="Уложить ламинат")'
const laminatePrice='Array.from(('+laminateRow+').cells).slice(4,7).map(cell=>cell.textContent)'
assert.deepEqual(await ev(laminatePrice),['10','125','1250'])
await click('[data-issue]')
const ratedRevision=await ev('document.querySelector("[data-archive]").value')
assert.ok(ratedRevision)
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().issuedAlbums.at(-1)?.id === '+JSON.stringify(ratedRevision),'Could not save priced revision')
assert.equal(await ev('checkPlanBackup(JSON.parse(JSON.stringify(makePlanBackup(project())))).albums.at(-1).rateVersion'),issuedPriceVersion)

const beforeWallMove=await ev('project().apartmentPlan')
await ev(`(() => {
  const plan=project().apartmentPlan,wall=plan.openings.find(item=>item.id==='door')
  for(const room of plan.rooms){
    for(const point of room.points)if(point.node===wall.from || point.node===wall.to)point.x+=.25
  }
  plannerCheckRoomOverlap(plan)
  plannerCheckOpenings(plan.rooms,plan.openings,plan)
  volumesForm('rate-qa')
})()`)
const movedAutomaticVolume=Number(await ev(laminateInput+'.placeholder'))
assert.equal(Number((movedAutomaticVolume-originalAutomaticVolume).toFixed(3)),.75)
assert.equal(await ev(laminateInput+'.value'),'10')
assert.match(await ev('dialog.querySelector("#volume-source-2").textContent'),/Введено вручную.*По обмерам/)
await setLaminateVolume('')
assert.equal(await ev('dialog.querySelector("#volume-source-2").textContent'),'По обмерам')
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().jobs[0].volumes[2]===undefined','The manual quantity did not clear')
await ev('openWorkSheets()')
await choose('[data-sheet]','quantities')
assert.deepEqual(await ev(laminatePrice),[String(movedAutomaticVolume),'125',String(Math.round(movedAutomaticVolume*12500)/100)])
await choose('[data-archive]',ratedRevision)
assert.deepEqual(await ev(laminatePrice),['10','125','1250'])
await ev('dialog.close(); project().apartmentPlan='+JSON.stringify(beforeWallMove)+'; volumesForm("rate-qa")')
await setLaminateVolume('10')
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().jobs[0].volumes[2]===10','Could not restore the pilot quantity')
console.log('PASS geometry recalculates automatic work volumes; the manual value survives until cleared and the archive stays fixed')

const {rateVersion:draftPriceVersion}=await api('owner','board/rates',{rates:{}})
assert.equal(draftPriceVersion,issuedPriceVersion+1)
await ev('refreshMarket()')
assert.deepEqual(await ev(`(() => {
  const rows = [{label:'Уложить ламинат',unit:'м²',qty:10,rateKey:'1:2'}]
  return [[],[{rate:12500}]].map(prior => {
    const form = document.createElement('template')
    form.innerHTML = estimateFields(rows,1,prior)
    return form.content.querySelector('[name=rate0]').value
  })
})()`),['','125'])
await ev('openWorkSheets()')
await choose('[data-sheet]','quantities')
const priceVersion='Number(Array.from(dialog.querySelectorAll("tr")).find(row=>row.cells[0]?.textContent==="Облачный прайс работ").cells[1].textContent)'
assert.equal(await ev(priceVersion),draftPriceVersion)
assert.deepEqual(await ev(laminatePrice),['10','—','—'])
await choose('[data-archive]',ratedRevision)
assert.equal(await ev(priceVersion),issuedPriceVersion)
assert.deepEqual(await ev(laminatePrice),['10','125','1250'])
await click('[data-xlsx]')
let priceWorkbook
for(let attempt=0;attempt<150 && !priceWorkbook;attempt++){
  priceWorkbook=readdirSync(folder).find(name=>name.endsWith('.xlsx'))
  if(!priceWorkbook)await pause(100)
}
assert.ok(priceWorkbook,'Price workbook download is missing')
assert.ok(readFileSync(join(folder,priceWorkbook)).includes(Buffer.from('Облачный прайс работ')))
await click('[data-album]')
await ev('document.querySelectorAll("[name=album-page]").forEach(input=>{input.checked=input.value==="quantities"})')
writeFileSync(join(folder,'estimate-version.pdf'),await printAlbum())
await ev('dialog.close(); delete state.rateCards[state.user.id]')
await api('owner','board/rates',{rates:originalRates})
await ev('refreshMarket()')
console.log('PASS archived price version survived live rate removal, backup and exports')

await api('owner','board/rates',{rates:{'1:0':10000,'1:1':20000,'1:2':12500}})
const originalProviders=await ev('state.providers')
await ev(`(() => {
  const provider = {...state.user,skills:[1],city:project().city,periods:[],days:0,rating:0}
  state.providers = [...state.providers.filter(p=>p.id!==provider.id),provider]
})()`)
await ev('ratesForm()')
await choose('[name="rate:1:0"]','110')
await choose('[name="rate:1:2"]','135')
const otherRates={'1:0':10000,'1:2':15000}
await api('owner','board/rates',{rates:otherRates})
await click('dialog form > button.primary')
await waitFor('dialog.querySelector("[data-rate-review]")?.hidden === false','Stale rate card was not rejected')
assert.deepEqual((await api('owner','board')).rates,otherRates)
await click('[data-rate-refresh] button')
await waitFor('dialog.querySelector("[data-rate-refresh]")?.hidden === true','Could not review the current rate card')
assert.deepEqual(await ev('["1:0","1:1","1:2"].map(key=>dialog.querySelector("form").elements.namedItem("rate:"+key).value)'),
  ['110','','135'])
assert.match(await ev('dialog.querySelector("[data-rate-differences]").textContent'),/Уложить ламинат.*150 ₽/)
await click('dialog form > button.primary')
await waitFor('!dialog.open','Reviewed rate card did not save')
assert.deepEqual((await api('owner','board')).rates,{'1:0':11000,'1:2':13500})
await ev('state.providers = '+JSON.stringify(originalProviders)+'; delete state.rateCards[state.user.id]; save()')
await api('owner','board/rates',{rates:originalRates})
await ev('refreshMarket()')
console.log('PASS two rate editors: remote deletion and local edits survived explicit conflict review')

await ev(`(() => {
  project().jobs[0].volumes[2] = 18
  project().apartmentPlan.rooms[0].height = 3.9
  publishForm('rate-qa')
})()`)
const publicationNote='Проверка передачи объёма из ревизии'
await click('.scope-rooms summary')
assert.match(await ev('dialog.innerText'),/высота 3,9 м/)
await choose('[name=scope]',ratedRevision)
await click('.scope-rooms summary')
assert.match(await ev('dialog.innerText'),/высота 3,4 м/)
await click('[name=confirmRooms]')
await choose('[name=note]',publicationNote)
await click('dialog form > button.primary')
await waitFor('!dialog.open','Could not publish using a saved revision')
const scopedRequest=(await api('owner','board')).mine.find(row=>row.description===publicationNote)
assert.ok(scopedRequest)
const offeredScope=(await api('master','board')).available.find(row=>row.id===scopedRequest.id)
assert.equal(JSON.parse(offeredScope.plan_revision).id,ratedRevision)
assert.equal(JSON.parse(offeredScope.measured).find(room=>room.name==='Кухня').height,3.4)
assert.deepEqual(JSON.parse(offeredScope.quantities).find(row=>row.label==='Уложить ламинат'),
  {label:'Уложить ламинат',unit:'м²',qty:10})
await api('owner','board/close',{request:scopedRequest.id})
console.log('PASS request used an archived room and 10 m2, while draft held 18 m2 and a different height')

await api('second-master','board/profile',profileData({name:'Второй мастер пилота'}))
const directMaker=(await api('master','board')).profile.public_id
const nextMaker=(await api('second-master','board')).profile.public_id
await ev('(async()=>{await syncCloud();await refreshMarket();await loadDirectory()})()')
const invite=maker=>ev('requestOffer('+JSON.stringify('rate-qa|board-'+maker)+')')
await invite(directMaker)
await choose('[name=scope]',ratedRevision)
await click('dialog .scope-rooms summary')
assert.match(await ev('dialog.innerText'),/высота 3,4 м/)
await click('[name=confirmRooms]')
await click('dialog form > button.primary')
await waitFor('!dialog.querySelector("#request-geometry")','Direct request did not leave confirmation form')
const directRequest=(await api('owner','board')).mine.find(row=>row.job==='rate-qa' && row.status==='open')
assert.equal(JSON.parse(directRequest.plan_revision).id,ratedRevision)
assert.equal(JSON.parse(directRequest.quantities)[2].qty,10)
assert.ok((await api('master','board')).invitations.some(row=>row.request_id===directRequest.id))
assert.ok(!(await api('second-master','board')).available.some(row=>row.id===directRequest.id))
await invite(nextMaker)
assert.match(await ev('dialog.innerText'),/Приглашение к открытой заявке/)
assert.equal(await ev('dialog.querySelector("[name=scope]")===null'),true)
await ev('Array.from(dialog.querySelectorAll("summary")).find(summary=>summary.textContent==="Опубликованные объёмы работ").click()')
assert.match(await ev('dialog.innerText'),/Уложить ламинат · 10 м²/)
await click('[name=confirmRooms]')
await click('dialog form > button.primary')
await waitFor('!dialog.querySelector("#request-geometry")','Second direct invitation was not sent')
const invitee=await api('second-master','board')
assert.ok(invitee.invitations.some(row=>row.request_id===directRequest.id))
assert.equal(JSON.parse(invitee.available.find(row=>row.id===directRequest.id).quantities)[2].qty,10)
await api('owner','board/close',{request:directRequest.id})
console.log('PASS two direct invitations use the selected revision and reuse the exact same request')

const legacyMeasureState=await ev('({measures:project().measures ?? null,jobs:project().jobs})')
await ev(`(() => {
  const projectData=project()
  const measurement=measuredRoom({name:'кухня',mode:'rectangle',width:4,depth:3.5,height:2.8,openings:[]})
  projectData.measures=[{...measurement,id:'legacy-room'}]
  projectData.jobs.push({id:'legacy-room-names',trade:1,rooms:[' КУХНЯ ','Кухня'],req:[]})
  volumesForm('legacy-room-names')
})()`)
assert.equal(await ev(laminateInput+'.placeholder'),'14')
assert.match(await ev('dialog.innerText'),/кухня \(ручной обмер\)/)
await ev('dialog.close(); openWorkSheets()')
await choose('[data-sheet]','quantities')
assert.match(await ev(`Array.from(dialog.querySelectorAll('tr')).find(row=>
  row.cells[1]?.textContent===' КУХНЯ , Кухня' && row.cells[2]?.textContent==='Уложить ламинат').innerText`),/14.*Ручной обмер/s)
await ev('dialog.close(); publishForm("legacy-room-names")')
assert.match(await ev('dialog.querySelector(".scope-rooms").textContent'),/высота 2,8 м/)
await click('[name=confirmRooms]')
await choose('[name=note]','Проверка старого ручного обмера')
await click('dialog form > button.primary')
await waitFor('!dialog.open','Could not publish using a legacy manual measurement')
const legacyRequest=(await api('owner','board')).mine.find(row=>row.job==='legacy-room-names')
const legacyMaster=(await api('master','board')).available.find(row=>row.id===legacyRequest.id)
assert.deepEqual(JSON.parse(legacyMaster.measured).map(room=>[room.name,room.metrics.floor]),[['кухня',14]])
assert.equal(JSON.parse(legacyMaster.quantities)[2].qty,14)
await api('owner','board/close',{request:legacyRequest.id})
await ev(`(()=>{const original=${JSON.stringify(legacyMeasureState)};
  if(original.measures===null)delete project().measures
  else project().measures=original.measures
  project().jobs=original.jobs;save();render()
})()`)
console.log('PASS legacy room name variants resolve to one manual measurement in the estimate and published request')

const doorProjectId=await ev('project().id')
await ev('dialog.close(); openApartmentPlanner()')
async function selectDoor(){
  const [x,y]=await ev(`(() => {
    dialog.querySelector('.planner-board').scrollIntoView({block:'center'})
    const door=dialog.querySelector('[data-opening-id=door]')
    const point=new DOMPoint(.45,0).matrixTransform(door.getScreenCTM())
    return [point.x,point.y]
  })()`)
  await mouse('mousePressed',x,y)
  await mouse('mouseReleased',x,y)
}
const editorDoorPath='dialog.querySelector("[data-opening-id=door] .planner-door").getAttribute("d")'
await selectDoor()
assert.deepEqual(await ev('Array.from(dialog.querySelector("[name=opening-swing]").options,option=>option.textContent)'),
  ['В «Кухня»','В «Спальня»'])
assert.deepEqual(await ev('Array.from(dialog.querySelector("[name=opening-hinge]").options,option=>option.textContent)'),
  ['Сверху на плане','Снизу на плане'])
const doorShapes=new Set()
for(const hinge of ['from','to']){
  for(const swing of ['1','-1']){
    await choose('[name=opening-hinge]',hinge)
    await choose('[name=opening-swing]',swing)
    await click('[data-update-opening]')
    const shape=await ev(editorDoorPath)
    assert.ok(shape.startsWith((hinge==='from'?'M0':'M0.9')+' 0 V'+(swing==='1'?'0.9':'-0.9')))
    doorShapes.add(shape)
  }
}
assert.equal(doorShapes.size,4)
const lastDoorPath=await ev(editorDoorPath)
await ev('Array.from(dialog.querySelectorAll("[data-room-list] button")).find(b=>b.querySelector("span").textContent==="Спальня").click()')
await selectDoor()
assert.equal(await ev('dialog.querySelector("[name=opening-swing]").value'),'1')
assert.equal(await ev(editorDoorPath),lastDoorPath)
await choose('[name=opening-hinge]','from')
await click('dialog form > button.primary')
await waitFor('!dialog.open && project().apartmentPlan.openings.find(item=>item.id==="door").hinge==="from"','Door hinge did not save directly from the form')
await ev('syncCloud()')
await waitFor(`cloudRequest('record?id='+encodeURIComponent('p:'+${JSON.stringify(doorProjectId)}))
  .then(record=>record.data?.apartmentPlan.openings.some(item=>item.id==='door' && item.hinge==='from' && item.swing===-1))
  .catch(()=>false)`, 'Door orientation did not reach the server')
const beforeDoorReload=await ev('performance.timeOrigin')
await signin('owner')
await waitFor(`performance.timeOrigin!==${beforeDoorReload} && cloud.ready && !cloud.running`,'Workspace did not reload')
await ev('state.active='+JSON.stringify(doorProjectId)+'; page="project"; render()')
await ev('openApartmentPlanner()')
await selectDoor()
assert.equal(await ev('dialog.querySelector("[name=opening-hinge]").value'),'from')
const savedDoorPath='M0 0 V-0.9 A0.9 0.9 0 0 1 0.9 0'
assert.equal(await ev(editorDoorPath),savedDoorPath)
await ev('dialog.close(); openWorkSheets()')
assert.equal(await ev('dialog.querySelector("[data-door-path=door]").getAttribute("d")'),savedDoorPath)
await choose('[data-sheet]','3d')
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-door=door]"))'),false)
await choose('[data-sheet-room]','b')
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-door=door]"))'),true)
await choose('[data-archive]','rev1')
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-door=door]"))'),false)
await choose('[data-sheet-room]','a')
assert.equal(await ev('Boolean(dialog.querySelector("[data-3d-door=door]"))'),true)
await ev('dialog.close()')
console.log('PASS four door swings, direct save and reload, 2D and 3D agree across rooms and revisions')

await ev('state.projects = state.projects.filter(p => p.id !== ' + JSON.stringify(syncProjectId) +
  ' && p.id !== ' + JSON.stringify(copyId) + '); state.active = ' + JSON.stringify(projectId) + '; save()')

// Use a separate request so the downloadable phone pilot keeps its original current sheet.
await api('move-master','board/profile',profileData())
await api('move-owner','board/publish',requestData({title:'Контроль переноса отметки'}))
const moveId=(await api('move-master','board')).available.find(row=>row.title==='Контроль переноса отметки').id
await api('move-master','board/offer',offerData({request:moveId}))
await api('move-owner','board/accept',{request:moveId,offer:(await api('move-master','board')).sent[0].offer_id})
const movePath='work/plan?request='+moveId
const movePlan={request:moveId,data:uploaded.data}
await api('move-owner','work/plan',{...movePlan,revisionTitle:'До переноса'})
const moveBefore=await api('move-owner',movePath)
await signin('move-master')
await ev('pinMap('+JSON.stringify({id:moveId,title:'Контроль переноса отметки'})+')')
await ev('document.querySelector(".actual-plan").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))')
await choose('dialog [name=room]','Кухня')
await choose('dialog [name=note]','Сверить положение окна')
const moveRoot=(await call('DOM.getDocument')).root.nodeId
const moveFile=(await call('DOM.querySelector',{nodeId:moveRoot,selector:'dialog [name=attachments]'})).nodeId
await call('DOM.setFileInputFiles',{nodeId:moveFile,files:[photoPath]})
await api('move-owner','work/plan',{...movePlan,previousRevision:moveBefore.revisionKey,revisionTitle:'После переноса'})
const moveAfter=await api('move-owner',movePath)
await click('dialog form > button.primary')
await waitFor('document.querySelector("[data-pin-relocate]")?.hidden === false','No way to relocate a stale pin')
assert.equal(await ev('getComputedStyle(dialog.querySelector("form > button.primary")).display'),'none')
await click('[data-new-pin-location]')
await waitFor('Boolean(document.querySelector("[data-pin-cancel]"))','Current sheet did not open')
assert.match(await ev('dialog.innerText'),/После переноса/)
await click('[data-pin-cancel]')
assert.equal(await ev('dialog.querySelector("[name=note]").value'),'Сверить положение окна')
await click('[data-new-pin-location]')
await waitFor('Boolean(document.querySelector("[data-pin-cancel]"))','Could not reopen the current sheet')
await ev(`(async () => {
  const image = dialog.querySelector('.actual-plan img')
  await image.decode()
  const box = image.getBoundingClientRect()
  image.dispatchEvent(new MouseEvent('click', { bubbles:true,
    clientX:box.left + box.width * .28, clientY:box.top + box.height * .6 }))
})()`)
assert.equal(await ev('dialog.querySelector("[name=room]").value'),'Кухня')
assert.equal(await ev('dialog.querySelector("[name=note]").value'),'Сверить положение окна')
assert.equal(await ev('dialog.querySelector("[name=attachments]").files[0].name'),'survey-photo.png')
assert.notEqual(await ev('getComputedStyle(dialog.querySelector("form > button.primary")).display'),'none')
await click('dialog form > button.primary')
await waitFor(showingThread+' && dialog.innerText.includes("Сверить положение окна")','Relocated pin did not send')
const moved=(await api('move-owner','board')).events.filter(e=>e.request_id===moveId && e.kind==='pin')
assert.equal(moved.length,1)
assert.equal(moved[0].extra.revisionKey,moveAfter.revisionKey)
assert.ok(Math.abs(moved[0].extra.x-.28)<.015 && Math.abs(moved[0].extra.y-.6)<.015)
assert.equal(moved[0].extra.files[0].name,'survey-photo.png')
assert.equal(moved[0].note,'Сверить положение окна')
console.log('PASS replaced plan: form text and photo survived choosing a new coordinate, one pin on the new revision')
await signin('owner')
if(process.argv.includes('--elevation')){
  await ev('state.active='+JSON.stringify(projectId)+'; openWorkSheets()')
  await choose('[data-archive]','rev1')
  await click('[data-album]')
  await ev(`(() => {
    document.querySelectorAll('[name=album-page]').forEach(input=>{input.checked=input.value==='elevation'})
    document.querySelectorAll('[name=album-wall]').forEach(input=>{
      input.checked=input.dataset.elevationRoom==='a' && ['n0_0|n4_0','n4_0|n4_3'].includes(input.value)
    })
  })()`)
  writeFileSync(join(folder,'control-elevation.pdf'),await printAlbum())
  await ev('dialog.close()')
}
function stage7LoadProject(cols,rows,revisions,underlay){
  const plan={version:3,rooms:[],openings:[],wallWidths:{},fixtures:[],materials:[]}
  const node=(x,y)=>({x,y,node:'n'+x+'_'+y})
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const i=row*cols+col,x=col*4,y=row*3,id='room_'+i
    const points=[node(x,y),node(x+4,y),node(x+4,y+3),node(x,y+3)]
    const room={id,name:'Помещение '+(i+1),height:2.7,closed:true,points,
      finishTextures:{floor:i%2?'wood':'tile'}}
    plan.rooms.push(room)
    for(let k=0;k<4;k++)plan.wallWidths[plannerWallKey(points[k],points[(k+1)%4])]=100
    if(col<cols-1)plan.openings.push({id:'door_'+i,kind:'door',from:points[1].node,to:points[2].node,offset:.55,w:.9,h:2.1,inside:1,swing:1,hinge:'from'})
    if(row===0)plan.openings.push({id:'window_'+i,kind:'window',from:points[0].node,to:points[1].node,offset:1,w:1.2,h:1.3,sill:.85,inside:1,swing:1})
    const add=(suffix,sheet,name,dx,dy,w,d,height)=>plan.fixtures.push({
      id:'f_'+i+'_'+suffix,room:id,from:points[0].node,sheet,name,dx,dy,w,d,height,angle:0,group:''})
    add('table','furniture','Стол',.9,.8,1.2,.7,.75)
    add('closet','furniture','Шкаф',.8,2.4,1.2,.6,2.2)
    add('cabinet','furniture','Тумба',2.1,2.4,.5,.45,.55)
    add('shower','water','Душевой поддон',3.2,2.2,.9,.9,.15)
    add('light','power','Светильник',2,1.5,.3,.3,2.5)
    plan.materials.push({id:'mat_'+i,room:id,surface:'floor',name:'Плитка',unit:'м²',zone:0,usage:1,waste:10,pack:1.5,price:800})
  }
  if(underlay)plan.underlay={x:0,y:0,width:cols*4,ratio:4/3,data:underlay}
  const base=compactSheetPlan(plan)
  const p={id:'perf_'+cols+'_'+rows,name:'Контроль нагрузки '+cols+'×'+rows,type:'Квартира',city:'Владивосток',
    area:cols*rows*12,notes:'',jobs:[],files:[],apartmentPlan:plan,surveyPlan:base,issuedAlbums:[]}
  for(let i=0;i<revisions;i++){
    const archived=structuredClone(base)
    archived.rooms[0].height=2.7+i*.01
    p.issuedAlbums.push({id:'rev_'+i,title:'Ревизия '+(i+1),date:'2026-12-01T10:00:00Z',plan:archived,base:structuredClone(base)})
  }
  return p
}
// Deterministic synthetic load, isolated from the owner's projects and from
// the optional demonstration data. Measure the actual attached SVG renderers,
// not CDP round-trip time or a mock DOM.
const perfCases=[{cols:3,rows:2,revisions:2},{cols:5,rows:4,revisions:5},{cols:10,rows:6,revisions:12}]
const perfReport={format:1,viewport:{width:1440,height:900},sampleCount:3,softBudgetMs:2000,
  localOnly:true,cases:[]}
const perfAccount='stage7-load'
const perfOwner=(await api(perfAccount,'work/index')).owner
const perfWrite=async body=>{
  const response=await fetch(origin+'/api/work/record',{method:'POST',
    headers:{Origin:origin,Cookie:'dev_account='+perfAccount,'Content-Type':'application/json','X-Workspace':perfOwner},
    body:JSON.stringify(body)})
  assert.equal(response.status,200,await response.clone().text())
  return response.json()
}
const perfBlob=recordId=>{
  const db=new DatabaseSync(join(folder,'.local','dev.sqlite'),{readOnly:true})
  try{return db.prepare('SELECT version,blob FROM workspace_records WHERE owner=? AND id=?').get(perfAccount,recordId)}
  finally{db.close()}
}
const perfMedian=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]
const perfMs=n=>Math.round(n*100)/100
await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
try{
  for(const spec of perfCases){
    const fixture=await ev('(()=>{const build='+stage7LoadProject.toString()+';'+
      'const c=document.createElement("canvas");c.width=1200;c.height=900;const ctx=c.getContext("2d");'+
      'ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.strokeStyle="#b9c3c0";'+
      'for(let x=0;x<c.width;x+=24){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,c.height);ctx.stroke()}'+
      'for(let y=0;y<c.height;y+=24){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(c.width,y);ctx.stroke()}'+
      'globalThis.stage7PerfProject=build('+spec.cols+','+spec.rows+','+spec.revisions+',c.toDataURL("image/jpeg",.85));'+
      'return globalThis.stage7PerfProject})()')
    const recordId='p:'+fixture.id,plan=fixture.apartmentPlan
    const backupBytes=await ev('new TextEncoder().encode(JSON.stringify(makePlanBackup(stage7PerfProject))).length')
    const projectBytes=Buffer.byteLength(JSON.stringify(fixture))
    const body={id:recordId,version:0,data:fixture},serialized=JSON.stringify(body)
    const samples=[]
    for(let sample=0;sample<3;sample++){
      samples.push(await ev("(()=>{\n        const p=stage7PerfProject,plan=p.apartmentPlan,room=plan.rooms[0]\n        const host=document.createElement('section')\n        host.style.cssText='position:fixed;left:-2000px;top:0;width:1000px;height:700px;overflow:auto;pointer-events:none'\n        document.body.append(host)\n        const measure=(name,fn)=>{const start=performance.now(),value=fn();return {name,ms:performance.now()-start,value}}\n        const measureSvg=svg=>{svg.getBBox();return svg.querySelectorAll('*').length}\n        try{\n          const diagnostic=measure('diagnostics',()=>sheetLayoutDiagnostics(plan))\n          const problems=Object.values(diagnostic.value).reduce((n,list)=>n+list.length,0)\n          const layout=measure('layout2d',()=>{\n            const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')\n            svg.setAttribute('width','1000');svg.setAttribute('height','600');host.append(svg)\n            drawWorkSheet(svg,plan,plan,'layout',{showConflicts:true,collisionPairs:diagnostic.value.collisions,boundaryIssues:diagnostic.value.boundary})\n            return measureSvg(svg)\n          })\n          host.replaceChildren()\n          const scene=measure('room3d',()=>{\n            drawSheet3D(host,plan,room.id,false,()=>{},diagnostic.value)\n            return measureSvg(host.querySelector('svg'))\n          })\n          const whole=measure('whole3d',()=>{\n            const view=host.querySelector('select');view.value='apartment';view.onchange()\n            return measureSvg(host.querySelector('svg'))\n          })\n          const floors=host.querySelectorAll('[data-3d-floor]').length\n          const models=new Set([...host.querySelectorAll('[data-3d-fixture]')].map(n=>n.getAttribute('data-3d-fixture'))).size\n          const angle=host.querySelector('input[type=range]')\n          const rotate=measure('rotation3d',()=>{\n            angle.value='90'\n            // Changing view invokes the same synchronous draw at the new angle;\n            // this measures rendering, not the scheduling latency of rAF.\n            host.querySelector('select').onchange()\n            return measureSvg(host.querySelector('svg'))\n          })\n          host.replaceChildren()\n          const elevations=measure('elevations',()=>{\n            drawElevations(host,plan,room)\n            return [...host.querySelectorAll('svg')].reduce((n,svg)=>n+measureSvg(svg),0)\n          })\n          const elevationCount=host.querySelectorAll('svg').length\n          const backup=measure('backupValidate',()=>{\n            const restored=checkPlanBackup(JSON.parse(JSON.stringify(makePlanBackup(p))))\n            return restored.albums.length\n          })\n          const metrics=[diagnostic,layout,scene,whole,rotate,elevations,backup]\n          return {times:Object.fromEntries(metrics.map(m=>[m.name,m.ms])),problems,floors,models,elevationCount,\n            backupRevisions:backup.value,layoutNodes:layout.value,wholeNodes:whole.value}\n        }finally{host.remove()}\n      })()"))
    }
    const roomCount=spec.cols*spec.rows
    for(const result of samples){
      assert.equal(result.problems,0)
      assert.equal(result.floors,roomCount)
      assert.equal(result.models,roomCount*4)
      assert.equal(result.elevationCount,4)
      assert.equal(result.backupRevisions,spec.revisions)
      assert.ok(result.layoutNodes>roomCount && result.wholeNodes>roomCount)
      assert.ok(Object.values(result.times).every(n=>Number.isFinite(n)&&n>=0))
    }
    // Server's existing limits: 8,000,000 JSON string code units per record
    // request and 32 MiB for a backup import. Keep exact units in the report.
    assert.ok(serialized.length<=8e6,'Synthetic project exceeds current record limit')
    assert.ok(backupBytes<=32*1024*1024,'Synthetic backup exceeds import limit')
    const writeStart=performance.now()
    const saved=await perfWrite(body)
    const writeMs=performance.now()-writeStart
    assert.equal(saved.version,1)
    const readStart=performance.now()
    const restored=await api(perfAccount,'work/record?id='+encodeURIComponent(recordId))
    const readMs=performance.now()-readStart
    assert.equal(restored.version,1)
    assert.deepEqual(restored.data,fixture)
    const stored=perfBlob(recordId)
    assert.equal(stored.version,1)
    const blobPath=join(folder,'.local','bucket',stored.blob)
    const blobBytes=readFileSync(blobPath).length
    const metadataBytes=readFileSync(blobPath+'.meta.json').length
    assert.equal(blobBytes,projectBytes)
    const deleted=await perfWrite({id:recordId,version:1,data:null})
    assert.equal(deleted.version,2)
    assert.equal(perfBlob(recordId).blob,null)
    assert.throws(()=>readFileSync(blobPath),{code:'ENOENT'})
    assert.throws(()=>readFileSync(blobPath+'.meta.json'),{code:'ENOENT'})
    const times=Object.fromEntries(Object.keys(samples[0].times).map(key=>{
      const values=samples.map(s=>s.times[key])
      return [key,{samples:values.map(perfMs),median:perfMs(perfMedian(values)),max:perfMs(Math.max(...values))}]
    }))
    const result={rooms:roomCount,fixtures:plan.fixtures.length,openings:plan.openings.length,revisions:spec.revisions,
      projectBytes,backupBytes,requestBytes:Buffer.byteLength(serialized),requestCodeUnits:serialized.length,
      localBucketBlobBytes:blobBytes,localBucketMetadataBytes:metadataBytes,deletedBlob:true,
      layoutNodes:samples[0].layoutNodes,wholeNodes:samples[0].wholeNodes,times,localApiMs:{write:perfMs(writeMs),read:perfMs(readMs)},
      overSoftBudget:Object.keys(times).filter(key=>times[key].median>perfReport.softBudgetMs)}
    perfReport.cases.push(result)
    console.log('LOAD '+JSON.stringify(result))
    writeFileSync(join(folder,'stage7-load.json'),JSON.stringify(perfReport,null,2))
    await ev('delete globalThis.stage7PerfProject')
  }
}finally{
  await ev('delete globalThis.stage7PerfProject').catch(()=>{})
  await call('Emulation.setDeviceMetricsOverride',{width:360,height:780,deviceScaleFactor:1,mobile:true})
}
console.log('PASS stage 7 load matrix: 6/20/60 rooms, backup, exact storage bytes and cleanup')

assert.deepEqual(errors,[])
console.log('PASS mobile master, opt-out='+optOut+', outsider 403, revision only')
if(preview){
  const states=await ev('({owner:state, master:{...initial,user:{name:"Мастер пилота",role:"Мастер",id:"pilot-master"}}})')
  // Seed the two demonstration roles on a fresh phone. The HTTP preview uses only the test data.
  writeFileSync(join(folder,'dist','pilot-start.html'),
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>Пилот планировщика</title><p role="status">Открываем тестовую заявку…</p>'+
    '<script src="/pilot-start.js" defer></script>')
  writeFileSync(join(folder,'dist','pilot-start.js'), `
    const states=${JSON.stringify(states)}
    const role=new URLSearchParams(location.search).get('role')
    async function enter(){
      const response=await fetch('/api/work/index',{cache:'no-store'})
      if(!response.ok || !Object.hasOwn(states,role))throw Error('Сначала откройте ссылку входа для участника пилота.')
      const {owner}=await response.json()
      const key='remont-cloud:'+owner
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(states[role]))
      location.replace('/workspace.html?open=board')
    }
    enter().catch(error=>{document.querySelector('[role=status]').textContent=error.message})
  `)
}
previewReady=Boolean(preview)
}finally{
  ws.close()
  await stopServer(server)
  try { await fetch(debug+'/json/close/'+page.id).catch(()=>{}) }
  finally { console.log('Pilot files kept in '+folder) }
}
if(previewReady){
  server=startServer(host)
  try {
    origin=await serverAddress(server,host)
    console.log('Мастер · '+origin+'/__signin?as=master&return_to=%2Fpilot-start.html%3Frole%3Dmaster')
    console.log('Заказчик · '+origin+'/__signin?as=owner&return_to=%2Fpilot-start.html%3Frole%3Downer')
    console.log('Для остановки нажмите Ctrl+C.')
    await new Promise(resolve=>{
      process.once('SIGINT',()=>server.kill())
      process.once('SIGTERM',()=>server.kill())
      server.once('exit',resolve)
    })
  } finally { await stopServer(server) }
}
