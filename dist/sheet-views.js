// Old surveys may have no measured sill. Mark the fallback explicitly.
function wallApertures(plan,room,a,b){
  const length=length2d(a,b)
  return plan.openings.filter(o=>plannerWallKey(a,b)===[o.from,o.to].sort().join('|')).map(o=>{
    const start=o.from===a.node?o.offset:length-o.offset-o.w
    const sill=o.kind==='window'?(o.sill??Math.min(.9,room.height-o.h)):0
    return {id:o.id,start,end:start+o.w,sill,head:sill+o.h,kind:o.kind,surveyNote:o.surveyNote||'',estimated:o.kind==='window' && o.sill==null}
  }).sort((u,v)=>u.start-v.start)
}
// a and b follow the wall numbering convention on the plan (left to right, or top to bottom).
function roomOpeningOffsets(plan,room,face,a,b){
  const {start,end}=plannerFaceInterval(face,a,b)
  const cuts=wallApertures(plan,room,a,b).map(cut=>{
    const before=cut.start-start,after=end-cut.end
    const fits=before>=-1e-8 && after>=-1e-8
    return {...cut, fits, before:fits?rnd(Math.max(0,before)):null, after:fits?rnd(Math.max(0,after)):null}
  })
  return {start,end,cuts}
}
function drawElevations(stage,plan,room,selectedWalls){
  const wallNumbers=new Map([...wallInventory(plan).keys()].map((key,i)=>[key,i+1]))
  const openingNumbers=new Map(plan.openings.map((opening,i)=>[opening.id,'П'+(i+1)]))
  const faces=plannerRoomFaces(room,plan.wallWidths,plan.wallSides)
  room.points.forEach((start,i)=>{
    if(selectedWalls && !selectedWalls.has(faces[i].key))return
    const end=room.points[(i+1)%room.points.length]
    const [a,b]=(start.x<end.x || start.x===end.x && start.y<end.y)?[start,end]:[end,start]
    const length=length2d(a,b),h=room.height
    const figure=document.createElement('figure'),caption=document.createElement('figcaption')
    caption.textContent=room.name+' · Стена С'+wallNumbers.get(plannerWallKey(a,b))+' · по контуру '+rnd(length)+' м · внутренняя грань '+rnd(faces[i].length)+' м · высота '+h+' м'
    const adjacent=[faces[(i+faces.length-1)%faces.length],faces[i],faces[(i+1)%faces.length]]
    const missing=adjacent.filter(face=>!plan.wallWidths?.[face.key]).map(face=>'С'+wallNumbers.get(face.key))
    if(missing.length)caption.append(' · Для '+missing.join(', ')+' в расчёте принято 0 мм')
    figure.append(caption);stage.append(figure)
    const svg=plannerSvg(figure,'svg',{viewBox:[-.2,-.2,length+.4,h+.4].join(' '),'aria-label':caption.textContent,class:'wall-elevation'})
    const face=faces[i]
    const {start:x1,end:x2,cuts}=roomOpeningOffsets(plan,room,face,a,b)
    const left=Math.min(0,x1)-.2,right=Math.max(length,x2)+.2
    svg.setAttribute('viewBox',[left,-.43,right-left,h+.63].join(' '))
    plannerSvg(svg,'path',{d:'M'+x1+' -.09v-.12H'+x2+'v.12',fill:'none',stroke:'#416756','stroke-width':.018})
    plannerSvg(svg,'text',{x:(x1+x2)/2,y:-.25,'font-size':.12,'text-anchor':'middle'}).textContent=rnd(face.length)+' м внутри'
    plannerSvg(svg,'rect',{x:x1,width:x2-x1,height:h,fill:roomSurfaceColor(room,'walls','#ecebe3'),
      stroke:'#516056','stroke-width':.025,'data-elevation-face':''})
    for(const c of cuts){
      const code=openingNumbers.get(c.id)
      plannerSvg(svg,'rect',{x:c.start,y:h-c.head,width:c.end-c.start,height:c.head-c.sill,
        fill:c.kind==='door'?'white':'#cfe8ed',stroke:'#486167','stroke-width':.025,'data-elevation-opening':c.id})
      plannerSvg(svg,'text',{x:(c.start+c.end)/2,y:h-(c.head+c.sill)/2,fill:'#233f36',
        'font-size':.14,'font-family':'Arial, sans-serif',
        'text-anchor':'middle','dominant-baseline':'central'}).textContent=code
    }
    const mounts=document.createElement('ul')
    mounts.setAttribute('aria-label','Монтажные привязки')
    const mm=value=>Math.round(Math.max(0,value)*1000)
    for(const [index,f] of (plan.fixtures||[]).entries()){
      if(f.room!==room.id||!f.to||plannerWallKey(a,b)!==[f.from,f.to].sort().join('|')||!sheetPosition(plan,f))continue
      const {before,after}=fixtureWallAxis({a,b},face,f)
      const x=x1+before,y=h-f.height,number=String(fixtureDisplayCode(f,index))
      const radius=Math.max(.095,number.length*.043+.025)
      plannerSvg(svg,'circle',{cx:x,cy:y,r:radius,fill:'#8e461e','data-elevation-fixture':f.id})
      plannerSvg(svg,'text',{x,y,fill:'#fff','font-size':.11,'font-family':'Arial, sans-serif',
        'text-anchor':'middle','dominant-baseline':'central'}).textContent=number
      const item=document.createElement('li')
      item.textContent=number+'. '+f.name+(f.group?' · '+f.group:'')+' · '+mm(before)+' мм от левого и '+mm(after)+
        ' мм от правого внутреннего угла · '+mm(f.height)+' мм от пола до центра'
      mounts.append(item)
    }
    for(const c of cuts){
      const size=document.createElement('p')
      size.textContent=openingNumbers.get(c.id)+' · '+(c.kind==='door'?'Дверь':'Окно')+' · '+rnd(c.end-c.start)+' × '+rnd(c.head-c.sill)+' м'+(c.kind==='window'?' · подоконник '+rnd(c.sill)+' м'+(c.estimated?' (условно)':''):'')
      const offsets=document.createElement('p')
      offsets.textContent=c.fits?'От внутренних углов до ближайшего края проёма: слева '+c.before+' м, справа '+c.after+' м (по развёртке).':'Проём выходит за внутренний угол. Проверьте отступ и толщину примыкающей стены.'
      figure.append(size,offsets)
      if(c.surveyNote){const note=document.createElement('p');note.textContent=c.surveyNote;figure.append(note)}
    }
    if(mounts.childElementCount)figure.append(mounts)
    const finish=(plan.materials||[]).filter(m=>m.room===room.id&&m.surface==='walls').map(m=>m.name)
    if(finish.length)caption.append(' · '+finish.join(', '))
  })
}
function room3DGeometry(plan,room){
  const walls=plannerRoomFaces(room,plan.wallWidths,plan.wallSides)
  const ring=walls.flatMap((wall,i)=>wall.cornerReturn
    ? [walls[(i+walls.length-1)%walls.length].end,wall.start] : [wall.start])
  const panels=[], doors=[], closedDoors=[]
  const winding=plannerWinding(room.points)
  const openings=new Map(plan.openings.map(o=>[o.id,o]))
  walls.forEach((wall,i)=>{
    const a=room.points[i],b=room.points[(i+1)%walls.length]
    const offsets=roomOpeningOffsets(plan,room,wall,a,b)
    const cuts=offsets.cuts.map(c=>({...c,start:c.start-offsets.start,end:c.end-offsets.start}))
    panels.push({start:wall.start,end:wall.end,cuts})
    for(const cut of cuts){
      if(cut.kind!=='door' || !cut.fits)continue
      const door=openings.get(cut.id), forward=door.from===a.node
      const dx=(wall.end.x-wall.start.x)/wall.length, dy=(wall.end.y-wall.start.y)/wall.length
      const hingeAtEnd=(door.hinge==='to')===forward
      const offset=hingeAtEnd?cut.end:cut.start
      const x=wall.start.x+dx*offset, y=wall.start.y+dy*offset
      const closedX=x+dx*door.w*(hingeAtEnd?-1:1),closedY=y+dy*door.w*(hingeAtEnd?-1:1)
      const closed={id:door.id,points:[[x,y,0],[closedX,closedY,0],[closedX,closedY,cut.head],[x,y,cut.head]]}
      closedDoors.push(closed)
      if(plannerDoorSide(door)*(forward?1:-1)!==winding)continue
      const tipX=x-dy*winding*door.w, tipY=y+dx*winding*door.w
      doors.push({id:door.id,points:[[x,y,0],[tipX,tipY,0],[tipX,tipY,cut.head],[x,y,cut.head]],closedPoints:closed.points})
    }
    if(wall.cornerReturn)panels.push({start:walls[(i+walls.length-1)%walls.length].end,end:wall.start,cuts:[]})
  })
  return {ring,panels,doors,closedDoors}
}
// Original models assembled from prisms in normalized coordinates.
// Each item's plan dimensions, height and rotation set the actual model bounds.
function fixtureModelParts(name) {
  const part=(x1,y1,z1,x2,y2,z2,color)=>({x1,y1,z1,x2,y2,z2,color})
  const wood='#a27c58', dark='#635448', fabric='#7e9c92', light='#b8cec5', linen='#f6efdb'
  const ceramic='#fafbfc', basin='#ccdce2'
  const rim=(bottom,z,inset)=>[
    part(0,0,bottom,1,inset,z,ceramic),part(0,1-inset,bottom,1,1,z,ceramic),
    part(0,inset,bottom,inset,1-inset,z,ceramic),part(1-inset,inset,bottom,1,1-inset,z,ceramic),
  ]
  switch(name){
    case 'Стол':
      return [
        part(0,0,.92,1,1,1,wood),
        ...[.04,.83].flatMap(x=>[.05,.82].map(y=>part(x,y,0,x+.13,y+.13,.92,dark))),
      ]
    case 'Кровать':
      return [
        part(0,0,0,1,1,.42,wood),part(.035,.08,.42,.965,1,.7,linen),
        part(0,0,.42,1,.08,1,wood),
        part(.08,.11,.7,.46,.32,.82,'#e1d8bd'),part(.54,.11,.7,.92,.32,.82,'#e1d8bd'),
        part(.035,.37,.7,.965,1,.74,light),
      ]
    case 'Диван':
      return [
        part(0,0,0,1,1,.4,fabric),part(0,0,.4,1,.21,1,fabric),
        part(0,.21,.4,.14,1,.81,fabric),part(.86,.21,.4,1,1,.81,fabric),
        part(.14,.21,.4,.493,1,.56,light),part(.507,.21,.4,.86,1,.56,light),
      ]
    case 'Шкаф':
      return [
        part(0,0,0,1,.95,1,wood),
        part(.015,.95,.07,.49,1,.975,'#c7a781'),part(.51,.95,.07,.985,1,.975,'#c7a781'),
        part(.43,.98,.44,.465,1,.59,dark),part(.535,.98,.44,.57,1,.59,dark),
      ]
    case 'Стул':
      return [part(0,0,.47,1,1,.56,wood),part(.06,.02,.56,.94,.13,1,wood),
        ...[.07,.8].flatMap(x=>[.07,.8].map(y=>part(x,y,0,x+.13,y+.13,.47,dark)))]
    case 'Комод':
      return [part(0,0,0,1,.94,1,wood),...[[.05,.34],[.36,.65],[.67,.96]].flatMap(([z1,z2])=>[
        part(.03,.94,z1,.97,1,z2,'#c7a781'),part(.4,.985,(z1+z2)/2-.025,.6,1,(z1+z2)/2+.025,dark)])]
    case 'Тумба':
      return [part(0,0,0,1,.94,1,wood),part(.035,.94,.07,.965,1,.64,'#c7a781'),
        part(.035,.94,.68,.965,1,.95,'#c7a781'),part(.43,.98,.8,.57,1,.85,dark)]
    case 'Кухонный модуль':
      return [part(0,.02,0,1,.94,.94,wood),part(0,0,.94,1,1,1,'#d7d4cb'),
        part(.02,.94,.08,.49,1,.91,'#b8cec5'),part(.51,.94,.08,.98,1,.91,'#b8cec5'),
        part(.42,.98,.76,.48,1,.88,dark),part(.52,.98,.76,.58,1,.88,dark)]
    case 'Ванна':
      return [part(0,0,0,1,1,.43,basin),...rim(.43,1,.12)]
    case 'Душевой поддон':
      return [part(0,0,0,1,1,.5,basin),...rim(.5,1,.08)]
    case 'Раковина':
      return [part(.32,.23,0,.68,.77,.78,ceramic),part(0,0,.78,1,1,.86,basin),...rim(.86,1,.15)]
    case 'Унитаз':
      return [
        part(.19,.28,0,.81,.87,.58,ceramic),part(0,0,.34,1,.26,1,ceramic),
        part(0,.26,.4,1,1,.64,basin),
        part(0,.26,.64,1,.37,.7,ceramic),part(0,.87,.64,1,1,.7,ceramic),
        part(0,.37,.64,.15,.87,.7,ceramic),part(.85,.37,.64,1,.87,.7,ceramic),
      ]
    default:
      return [part(0,0,0,1,1,1,light)]
  }
}

function fixtureModelFaces(item, center) {
  const angle=item.angle*Math.PI/180, cos=Math.cos(angle), sin=Math.sin(angle)
  const point=(u,v,z)=>{
    const x=(u-.5)*item.w, y=(v-.5)*item.d
    return [center.x+x*cos-y*sin,center.y+x*sin+y*cos,z*item.height]
  }
  return fixtureModelParts(item.name).flatMap(({x1,y1,z1,x2,y2,z2,color})=>{
    const corners=[[x1,y1],[x2,y1],[x2,y2],[x1,y2]]
    const top=corners.map(([x,y])=>point(x,y,z2))
    const sides=corners.map(([x,y],i)=>{
      const next=(i+1)%corners.length
      return {points:[point(x,y,z1),point(...corners[next],z1),top[next],top[i]],color}
    })
    return [...sides,{points:top,color}]
  })
}
// Visual-only presets; neutral preserves the existing palette. These are not a lighting calculation.
const previewLightModes=Object.freeze({
  neutral:{label:'Нейтральный',rgb:[1,1,1]},
  warm:{label:'Тёплый',rgb:[1.08,.94,.76]},
  evening:{label:'Приглушённый',rgb:[.66,.72,.83]},
})
function roomPreviewLight(room){
  return Object.hasOwn(previewLightModes,room?.previewLight)?room.previewLight:'neutral'
}
function previewLightColor(color,mode){
  if(mode==='neutral'||!/^#[0-9a-f]{6}$/i.test(color)||!Object.hasOwn(previewLightModes,mode))return color
  const rgb=previewLightModes[mode].rgb
  return '#'+rgb.map((factor,i)=>Math.min(255,Math.round(parseInt(color.slice(1+i*2,3+i*2),16)*factor)).toString(16).padStart(2,'0')).join('')
}
// A luminaire is shown as a mounting-plane marker at its exact plan position and height, not a photometric source.
function fixtureLightFace(plan,item){
  if(item.sheet!=='power'||!['Светильник','Бра'].includes(item.name)||!Number.isFinite(item.w)||item.w<=0||
    !Number.isFinite(item.d)||item.d<=0||!Number.isFinite(item.angle)||!Number.isFinite(item.height)||item.height<0)return null
  const center=sheetPosition(plan,item)
  if(!center)return null
  if(item.name==='Бра'){
    const pose=fixtureDrawingPose(plan,item)
    if(!item.to)return null
    const rad=pose.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad),shift=pose.inset+.015
    const points=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>[
      center.x+u*item.w*cos-shift*sin,center.y+u*item.w*sin+shift*cos,item.height+v*item.d])
    return {points,color:'#f9edb4',light:item.id}
  }
  const rad=item.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad)
  const points=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>{
    const x=u*item.w,y=v*item.d
    return [center.x+x*cos-y*sin,center.y+x*sin+y*cos,item.height]
  })
  return {points,color:'#f9edb4',light:item.id}
}
// Original procedural preview patterns; no downloaded assets or external requests.
const previewTextures=Object.freeze({solid:'Однотонная',wood:'Дерево',tile:'Плитка',concrete:'Бетон'})
let previewTextureScene=0
function roomPreviewTexture(room,surface){
  const value=room?.finishTextures?.[surface]
  return Object.hasOwn(roomColorDefaults,surface) && typeof value==='string' && Object.hasOwn(previewTextures,value)?value:'solid'
}
// Deliberately schematic screen-plane patterns, not perspective UV or measured laying plans.
function previewTextureFill(defs,id,texture,color,interior){
  const size=interior?.16:.36
  const pattern=plannerSvg(defs,'pattern',{id,patternUnits:'userSpaceOnUse',width:size,height:size,viewBox:'0 0 100 100'})
  plannerSvg(pattern,'rect',{width:100,height:100,fill:color})
  if(texture==='wood'){
    plannerSvg(pattern,'path',{d:'M0 0H100 M0 50H100 M30 0V50 M75 50V100',fill:'none',stroke:'#34251b','stroke-width':2,'stroke-opacity':.38})
    plannerSvg(pattern,'path',{d:'M0 18Q25 12 50 18T100 18 M0 74Q25 80 50 74T100 74',fill:'none',stroke:'#34251b','stroke-width':1.4,'stroke-opacity':.23})
  }else if(texture==='tile'){
    plannerSvg(pattern,'path',{d:'M0 0H100 M0 0V100 M0 100H100 M100 0V100',fill:'none',stroke:'#404040','stroke-width':4,'stroke-opacity':.38})
  }else if(texture==='concrete'){
    for(const [cx,cy,r] of [[11,18,2],[36,68,3],[57,27,1.8],[84,84,2.4],[91,9,1.6],[15,92,1.5]])
      plannerSvg(pattern,'circle',{cx,cy,r,fill:'#434343','fill-opacity':.25})
  }
  return 'url(#'+id+')'
}
// Zoom is a view-only operation around the centre of the fitted projection.
function previewZoomBox(box,percent){
  const n=Number(percent),zoom=Number.isFinite(n)?Math.min(300,Math.max(50,n))/100:1
  const [x,y,w,h]=box, width=w/zoom,height=h/zoom
  return [x+(w-width)/2,y+(h-height)/2,width,height]
}
// Camera movement is local to the view, never part of a plan or revision.
function cameraPointSegmentDistance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy
  const t=len?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len)):0
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)
}
function cameraClearance(point,ring){
  return Math.min(...ring.map((a,i)=>cameraPointSegmentDistance(point,a,ring[(i+1)%ring.length])))
}
function previewCameraStart(ring){
  const center=ring.reduce((p,a)=>({x:p.x+a.x/ring.length,y:p.y+a.y/ring.length}),{x:0,y:0})
  if(sheetPointInside(center,ring)&&cameraClearance(center,ring)>1e-8)return center
  const ys=[...new Set(ring.map(p=>p.y))].sort((a,b)=>a-b)
  let best=null,clearance=0
  for(let i=1;i<ys.length;i++){
    const y=(ys[i-1]+ys[i])/2
    const hits=ring.flatMap((p,j)=>{const q=ring[(j+1)%ring.length];return (p.y>y)!==(q.y>y)?[p.x+(y-p.y)*(q.x-p.x)/(q.y-p.y)]:[]}).sort((a,b)=>a-b)
    for(let j=1;j<hits.length;j+=2){
      const point={x:(hits[j-1]+hits[j])/2,y},distance=cameraClearance(point,ring)
      if(distance>clearance&&sheetPointInside(point,ring)){best=point;clearance=distance}
    }
  }
  return best
}
function previewCameraStep(ring,point,degrees,direction){
  const vectors={forward:[0,1],back:[0,-1],left:[-1,0],right:[1,0]}
  if(!point||!Number.isFinite(degrees)||!Object.hasOwn(vectors,direction)||!sheetPointInside(point,ring))return null
  const [side,forward]=vectors[direction],rad=degrees*Math.PI/180
  const next={x:point.x+.25*(side*Math.cos(rad)+forward*Math.sin(rad)),
    y:point.y+.25*(-side*Math.sin(rad)+forward*Math.cos(rad))}
  if(!sheetPointInside(next,ring))return null
  const margin=Math.min(.05,cameraClearance(point,ring))
  if(margin<=1e-8||cameraClearance(next,ring)+1e-9<margin)return null
  // Endpoints alone do not suffice in concave rooms.
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
  for(const [i,a] of ring.entries()){
    const b=ring[(i+1)%ring.length]
    if(cross(point,next,a)*cross(point,next,b)<0&&cross(a,b,point)*cross(a,b,next)<0)return null
    if(Math.min(cameraPointSegmentDistance(a,point,next),cameraPointSegmentDistance(b,point,next))+1e-9<margin)return null
  }
  return next
}
// Navigation uses conservative, rotated floor footprints, not mesh collision.
// A low item remains a walking obstacle even when the eye is above it.
function previewCameraObstacles(plan,roomId){
  return (plan.fixtures||[]).flatMap(item=>{
    if(item.room!==roomId || (item.sheet!=='furniture' && !(item.sheet==='water' && plumbingModels.has(item.name))))return []
    if(!Number.isFinite(item.w)||item.w<=0||!Number.isFinite(item.d)||item.d<=0||!Number.isFinite(item.angle))return []
    const center=sheetPosition(plan,item)
    if(!center||!Number.isFinite(center.x)||!Number.isFinite(center.y))return []
    const rad=item.angle*Math.PI/180
    return [{center,cos:Math.cos(rad),sin:Math.sin(rad),halfW:item.w/2+.05,halfD:item.d/2+.05,name:item.name}]
  })
}
function previewObstacleHit(obstacle,from,to){
  const local=p=>{
    const x=p.x-obstacle.center.x,y=p.y-obstacle.center.y
    return [x*obstacle.cos+y*obstacle.sin,-x*obstacle.sin+y*obstacle.cos]
  }
  const a=local(from),b=local(to),half=[obstacle.halfW,obstacle.halfD]
  let enter=0,exit=1
  for(let i=0;i<2;i++){
    const d=b[i]-a[i],limit=half[i]+1e-9
    if(Math.abs(d)<1e-12){if(Math.abs(a[i])>limit)return false;continue}
    const first=(-limit-a[i])/d,last=(limit-a[i])/d
    enter=Math.max(enter,Math.min(first,last));exit=Math.min(exit,Math.max(first,last))
    if(enter>exit)return false
  }
  return true
}
function previewCameraFreeStart(ring,obstacles){
  const preferred=previewCameraStart(ring)
  if(!preferred)return null
  const free=p=>!obstacles.some(o=>previewObstacleHit(o,p,p))
  if(free(preferred))return preferred
  // Bounded search, only needed when the usual starting point is occupied.
  // Search cell centres in order of distance from the original start.
  const xs=ring.map(p=>p.x),ys=ring.map(p=>p.y)
  const left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top
  const cols=Math.min(40,Math.max(1,Math.ceil(width/.1))),rows=Math.min(40,Math.max(1,Math.ceil(height/.1)))
  const candidates=[],margin=Math.min(.05,cameraClearance(preferred,ring))
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const p={x:left+(x+.5)*width/cols,y:top+(y+.5)*height/rows}
    if(sheetPointInside(p,ring)&&cameraClearance(p,ring)+1e-9>=margin)
      candidates.push({p,d:(p.x-preferred.x)**2+(p.y-preferred.y)**2})
  }
  candidates.sort((a,b)=>a.d-b.d)
  return candidates.find(({p})=>free(p))?.p||null
}
// A portal exists only for a valid door on one shared wall between two closed rooms.
// Use the actual inner wall faces (including asymmetric wall placement).
function previewDoorPortals(plan,roomId){
  const result=[]
  for(const [index,door] of plan.openings.entries()){
    if(door.kind!=='door'||![door.w,door.h,door.offset].every(Number.isFinite)||door.w<=.1||door.h<=.1||door.offset<0)continue
    const attached=plannerWallRooms(plan.rooms,door)
    if(attached.length!==2)continue
    const source=attached.find(r=>r.id===roomId),target=attached.find(r=>r.id!==roomId)
    if(!source||!target||door.h>Math.min(source.height,target.height)+1e-8)continue
    const a=source.points.find(p=>p.node===door.from),b=source.points.find(p=>p.node===door.to)
    const len=length2d(a,b)
    if(!(len>0)||door.offset+door.w>len+1e-8)continue
    if(attached.some(r=>[a,b].some(p=>{const q=r.points.find(n=>n.node===p.node);return !q||length2d(p,q)>1e-8})))continue
    const bounds=plannerOpeningBounds(plan,attached,a,b)
    if(door.offset<bounds.start-1e-8||door.offset+door.w>bounds.end+1e-8)continue
    const dx=(b.x-a.x)/len,dy=(b.y-a.y)/len,key=plannerWallKey(a,b)
    const mid={x:a.x+dx*(door.offset+door.w/2),y:a.y+dy*(door.offset+door.w/2)}
    const side=r=>{
      const face=plannerRoomFaces(r,plan.wallWidths,plan.wallSides).find(f=>f.key===key)
      const normal={x:-dy*plannerOpeningRoomSide(r,r.points.findIndex(p=>p.node===a.node),r.points.findIndex(p=>p.node===b.node)),
        y:dx*plannerOpeningRoomSide(r,r.points.findIndex(p=>p.node===a.node),r.points.findIndex(p=>p.node===b.node))}
      const shift=(face.start.x-mid.x)*normal.x+(face.start.y-mid.y)*normal.y
      const boundary={x:mid.x+normal.x*shift,y:mid.y+normal.y*shift}
      return {ring:room3DGeometry(plan,r).ring,face,normal,boundary,point:{x:boundary.x+normal.x*.15,y:boundary.y+normal.y*.15}}
    }
    const from=side(source),to=side(target)
    if(from.normal.x*to.normal.x+from.normal.y*to.normal.y>-.999999)continue
    if((from.boundary.x-to.boundary.x)*from.normal.x+(from.boundary.y-to.boundary.y)*from.normal.y< -1e-8)continue
    if(![from,to].every(s=>sheetPointInside(s.point,s.ring)&&cameraClearance(s.point,s.ring)>=.05-1e-8))continue
    result.push({id:door.id,index:index+1,target:target.id,name:target.name,head:door.h,width:door.w,from,to})
  }
  return result
}
function previewPortalSegmentClear(a,b,side,skipFace=false){
  const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)
  const same=(p,q)=>length2d(p,q)<1e-7
  for(const [i,p] of side.ring.entries()){
    const q=side.ring[(i+1)%side.ring.length]
    if(skipFace&&((same(p,side.face.start)&&same(q,side.face.end))||(same(q,side.face.start)&&same(p,side.face.end))))continue
    if(cross(a,b,p)*cross(a,b,q)<0&&cross(p,q,a)*cross(p,q,b)<0)return false
    if(Math.min(cameraPointSegmentDistance(p,a,b),cameraPointSegmentDistance(q,a,b),
      cameraPointSegmentDistance(a,p,q),cameraPointSegmentDistance(b,p,q))<.05-1e-8)return false
  }
  return true
}
function previewDoorPassage(portal,camera,eye,sourceObstacles,targetObstacles){
  if(!camera||!sheetPointInside(camera,portal.from.ring)||length2d(camera,portal.from.point)>.6+1e-8)return {issue:'Подойдите к центру дверного проёма.'}
  if(!Number.isFinite(eye)||eye+.05>portal.head+1e-8)return {issue:'Опустите камеру ниже дверного проёма.'}
  const a=portal.from.point,b=portal.to.point
  if(!previewPortalSegmentClear(camera,a,portal.from)||
    !previewPortalSegmentClear(a,b,portal.from,true)||!previewPortalSegmentClear(a,b,portal.to,true))
    return {issue:'Путь к дверному проёму перекрыт стеной.'}
  const hit=[...sourceObstacles,...targetObstacles].find(o=>previewObstacleHit(o,camera,a)||previewObstacleHit(o,a,b))
  if(hit)return {issue:'Препятствие: '+hit.name+'.'}
  return {point:b}
}
// Clip world-space faces against the viewing cone of BOTH inner doorway faces.
// Each test is a linear half-space: the ray from the eye must intersect the
// rectangular opening at both planes. No adjacent geometry can escape that cone.
function previewClipHalfSpace(points,distance){
  const result=[]
  for(const [i,p] of points.entries()){
    const q=points[(i+1)%points.length],a=distance(p),b=distance(q)
    if(a>=0)result.push(p)
    if((a>=0)!==(b>=0)){
      const t=a/(a-b)
      result.push(p.map((value,j)=>value+(q[j]-value)*t))
    }
  }
  return result
}
function previewPortalClip(portal,camera,eye){
  if(!camera||!Number.isFinite(eye))return null
  const n=portal.to.normal,t={x:-n.y,y:n.x}
  const depth=p=>(p[0]-camera.x)*n.x+(p[1]-camera.y)*n.y
  const lateral=p=>(p[0]-camera.x)*t.x+(p[1]-camera.y)*t.y
  const planes=[]
  for(const side of [portal.from,portal.to]){
    const center=side.boundary
    const d=(center.x-camera.x)*n.x+(center.y-camera.y)*n.y
    if(d<=1e-8)return null
    const offset=(camera.x-center.x)*t.x+(camera.y-center.y)*t.y
    planes.push(p=>depth(p)-d,
      p=>(portal.width/2-offset)*depth(p)-d*lateral(p),
      p=>(portal.width/2+offset)*depth(p)+d*lateral(p),
      p=>(portal.head-eye)*depth(p)-d*(p[2]-eye),
      p=>eye*depth(p)+d*(p[2]-eye))
  }
  return points=>{
    let clipped=points
    for(const plane of planes){
      clipped=previewClipHalfSpace(clipped,plane)
      if(clipped.length<3)return []
    }
    return clipped
  }
}
// Door leaves use the same hinge and swing as the drawing. A thin rectangular
// obstacle is expanded by 5 cm for the camera, just like furniture.
function previewDoorLeafObstacle(leaf){
  const [a,b]=leaf.points,dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
  if(!(len>0))return null
  return {name:'дверь',center:{x:(a[0]+b[0])/2,y:(a[1]+b[1])/2},cos:dx/len,sin:dy/len,halfW:len/2+.05,halfD:.07}
}
function previewSceneLeaves(scene,closedIds){
  return [...scene.doors.filter(d=>!closedIds.has(d.id)),...(scene.closedDoors||[]).filter(d=>closedIds.has(d.id))]
}
// Distance to the entire 90-degree swing sector, not only its two end states.
function previewDoorSweepHit(leaf,camera){
  if(!leaf||!camera)return false
  const [h,o]=leaf.points,[,c]=leaf.closedPoints
  const len=Math.hypot(o[0]-h[0],o[1]-h[1])
  if(!(len>0))return false
  const dx=camera.x-h[0],dy=camera.y-h[1]
  const x=(dx*(c[0]-h[0])+dy*(c[1]-h[1]))/len
  const y=(dx*(o[0]-h[0])+dy*(o[1]-h[1]))/len
  const p={x,y},origin={x:0,y:0}
  const distance=x>=0&&y>=0?Math.max(0,Math.hypot(x,y)-len):
    Math.min(cameraPointSegmentDistance(p,origin,{x:len,y:0}),cameraPointSegmentDistance(p,origin,{x:0,y:len}))
  return distance<=.07+1e-9
}
// Test the entire quarter-disc against the rotated fixture footprint. Expand
// the rectangle by half the assumed 4 cm leaf thickness (conservative corners).
// Clipping first to the positive quadrant avoids treating the whole circle as
// the swept area. The nearest point on the clipped polygon detects even a
// thin obstacle crossing the arc with no vertices inside the disc.
function previewDoorFixtureHit(leaf,item,center){
  if(!leaf||!center||![item.w,item.d,item.height,item.angle,center.x,center.y].every(Number.isFinite)||
    item.w<=0||item.d<=0||item.height<=0)return false
  const [h,o]=leaf.points,[,c]=leaf.closedPoints
  if(!(leaf.points[2][2]>0))return false
  const len=Math.hypot(o[0]-h[0],o[1]-h[1])
  if(!(len>0))return false
  const rad=item.angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad)
  const w=item.w/2+.02,d=item.d/2+.02
  let polygon=[[-w,-d],[w,-d],[w,d],[-w,d]].map(([u,v])=>{
    const x=center.x+u*cos-v*sin-h[0],y=center.y+u*sin+v*cos-h[1]
    return [(x*(c[0]-h[0])+y*(c[1]-h[1]))/len,(x*(o[0]-h[0])+y*(o[1]-h[1]))/len]
  })
  for(const axis of [0,1]){
    polygon=previewClipHalfSpace(polygon,p=>p[axis])
    if(!polygon.length)return false
  }
  const origin={x:0,y:0}
  const points=polygon.map(([x,y])=>({x,y}))
  if(points.length>=3&&sheetPointInside(origin,points))return true
  return points.some((p,i)=>cameraPointSegmentDistance(origin,p,points[(i+1)%points.length])<=len+1e-8)
}
function previewDoorFixtureConflict(plan,leaf,roomIds){
  if(!leaf)return null
  return (plan.fixtures||[]).find(item=>{
    if(!roomIds.includes(item.room)||(item.sheet!=='furniture'&&!(item.sheet==='water'&&plumbingModels.has(item.name))))return false
    return previewDoorFixtureHit(leaf,item,sheetPosition(plan,item))
  })||null
}
// Share the exact door eligibility and first obstruction with the 3D viewer.
function sheetDoorConflicts(plan,geometryFor){
  const cache=new Map()
  const geometry=geometryFor|| (id=>{
    if(!cache.has(id))cache.set(id,room3DGeometry(plan,plan.rooms.find(r=>r.id===id)))
    return cache.get(id)
  })
  const conflicts=[]
  for(const [index,door] of plan.openings.entries()){
    if(door.kind!=='door')continue
    const attached=plannerWallRooms(plan.rooms,door)
    if(attached.length!==2)continue
    const geometries=attached.map(r=>geometry(r.id))
    if(!geometries.every(g=>g.closedDoors.some(d=>d.id===door.id)))continue
    const leaf=geometries.flatMap(g=>g.doors).find(d=>d.id===door.id)
    const fixture=previewDoorFixtureConflict(plan,leaf,attached.map(r=>r.id))
    if(fixture)conflicts.push({door:door.id,number:index+1,rooms:attached.map(r=>r.name),fixture})
  }
  return conflicts
}
function sheetLayoutDiagnostics(plan){
  return {placement:sheetPlacementIssues(plan),collisions:sheetFixtureCollisions(plan),
    boundary:sheetFixtureBoundaryIssues(plan),doors:sheetDoorConflicts(plan)}
}
// Positive pitch looks upwards; rotate in camera space before near-plane clipping.
function previewEyeBounds(height){
  return {min:Math.min(.5,height*.25),max:Math.min(2,height*.9),initial:Math.min(1.6,height*.65)}
}
function previewCameraValue(value,min,max,fallback){
  const n=Number(value)
  return value===''||!Number.isFinite(n)?fallback:Math.max(min,Math.min(max,n))
}
function previewCameraLocal([x,y,z],camera,eye,cos,sin,pitchCos,pitchSin){
  const side=(x-camera.x)*cos-(y-camera.y)*sin
  const depth=(x-camera.x)*sin+(y-camera.y)*cos
  const down=eye-z
  return [side,down*pitchCos+depth*pitchSin,depth*pitchCos-down*pitchSin]
}
function drawSheet3D(stage,plan,roomId,editable=false,onRoomChange=()=>{},diagnostics=null){
  let room=plan.rooms.find(r=>r.id===roomId)
  const label=document.createElement('label'),angle=document.createElement('input')
  angle.type='range';angle.min='-180';angle.max='180';angle.value='35'
  label.textContent='Поворот вида';label.append(angle);stage.append(label)
  const viewLabel=document.createElement('label'),view=document.createElement('select')
  viewLabel.textContent='Камера';view.add(new Option('Сверху со снятыми стенами','overview'));view.add(new Option('Изнутри помещения','inside'))
  if(plan.rooms.filter(entry=>entry.closed).length>1)view.add(new Option('Вся квартира без стен','apartment'))
  viewLabel.append(view);stage.append(viewLabel)
  const zoomLabel=document.createElement('label'),zoom=document.createElement('input'),zoomValue=document.createElement('output')
  zoomLabel.textContent='Масштаб вида';zoom.type='range';zoom.min='50';zoom.max='300';zoom.step='10';zoom.value='100'
  zoom.setAttribute('aria-label','Масштаб вида')
  zoomLabel.append(zoom,zoomValue);stage.append(zoomLabel)
  const reset=document.createElement('button')
  reset.type='button';reset.className='button';reset.textContent='Сбросить поворот и масштаб';stage.append(reset)
  const lightLabel=document.createElement('label'),lights=document.createElement('input')
  lights.type='checkbox';lights.checked=true;lightLabel.append(lights,document.createTextNode('Показать светильники'));stage.append(lightLabel)
  const lightNote=document.createElement('p');stage.append(lightNote)
  const finishControls=[]
  if(editable){
    const settings=document.createElement('details'),summary=document.createElement('summary')
    summary.textContent='Цвет отделки комнаты';settings.append(summary)
    const lightingLabel=document.createElement('label'),lighting=document.createElement('select')
    lightingLabel.textContent='Освещение (визуальный режим)'
    for(const [key,preset] of Object.entries(previewLightModes))lighting.add(new Option(preset.label,key))
    lighting.value=roomPreviewLight(room)
    finishControls.push(()=>{lighting.value=roomPreviewLight(room)})
    lighting.onchange=()=>{room.previewLight=lighting.value;draw()}
    lightingLabel.append(lighting);settings.append(lightingLabel)
    for(const surface of Object.keys(roomColorDefaults)){
      const label=document.createElement('label'),input=document.createElement('input')
      label.textContent=sheetSurfaces[surface];input.type='color';input.value=roomSurfaceColor(room,surface)
      finishControls.push(()=>{input.value=roomSurfaceColor(room,surface)})
      input.oninput=()=>{room.finishColors={...room.finishColors,[surface]:input.value};draw()}
      label.append(input);settings.append(label)
      const textureLabel=document.createElement('label'),texture=document.createElement('select')
      textureLabel.textContent='Текстура: '+sheetSurfaces[surface]
      texture.setAttribute('aria-label',textureLabel.textContent)
      for(const [key,name] of Object.entries(previewTextures))texture.add(new Option(name,key))
      texture.value=roomPreviewTexture(room,surface)
      finishControls.push(()=>{texture.value=roomPreviewTexture(room,surface)})
      texture.onchange=()=>{
        if(!Object.hasOwn(previewTextures,texture.value))return
        room.finishTextures={...room.finishTextures,[surface]:texture.value};draw()
      }
      textureLabel.append(texture);settings.append(textureLabel)
    }
    stage.append(settings)
  }
  const note=document.createElement('p');note.textContent='Для окон без обмера высота подоконника условная.';stage.append(note)
  const svg=plannerSvg(stage,'svg',{class:'work-board','aria-label':'Объёмный вид · '+room.name})
  const texturePrefix='preview-texture-'+(++previewTextureScene)+'-'
  let textureDefs=null
  let fittedBox=null
  function applyZoom(){
    zoomValue.textContent=zoom.value+' %'
    zoom.setAttribute('aria-valuetext',zoom.value+' %')
    if(fittedBox)svg.setAttribute('viewBox',previewZoomBox(fittedBox,zoom.value).join(' '))
  }
  const closedDoorIds=new Set()
  const geometryByRoom=new Map()
  function geometryFor(id){
    if(!geometryByRoom.has(id))geometryByRoom.set(id,room3DGeometry(plan,plan.rooms.find(r=>r.id===id)))
    return geometryByRoom.get(id)
  }
  // Do not start a walk-through with a leaf already intersecting furniture.
  // Compute once per shared door, including doors reached later in this session.
  const doorConflicts=new Map()
  for(const conflict of (diagnostics?.doors||sheetDoorConflicts(plan,geometryFor))){
    doorConflicts.set(conflict.door,conflict.fixture);closedDoorIds.add(conflict.door)
  }
  function obstaclesFor(id){
    return [...previewCameraObstacles(plan,id),...previewSceneLeaves(geometryFor(id),closedDoorIds).map(previewDoorLeafObstacle).filter(Boolean)]
  }
  let {ring,panels,doors,closedDoors}=geometryFor(roomId)
  let cameraObstacles=obstaclesFor(roomId)
  let cameraStart=previewCameraFreeStart(ring,cameraObstacles)
  let camera=cameraStart
  const movement=document.createElement('fieldset'),movementLegend=document.createElement('legend')
  movementLegend.textContent='Перемещение внутри комнаты';movement.append(movementLegend)
  const movementStatus=document.createElement('p');movementStatus.setAttribute('role','status')
  const movementButtons=[]
  function moveButton(label,fn){
    const button=document.createElement('button');button.type='button';button.className='button';button.textContent=label
    button.onclick=fn;movement.append(button);movementButtons.push(button)
  }
  function positionText(){
    if(!camera)return 'Не найдена свободная начальная позиция камеры. Проверьте расстановку мебели и сантехники.'
    return 'Смещение от начальной точки: X '+Math.round((camera.x-cameraStart.x)*100)+' см, Y '+Math.round((camera.y-cameraStart.y)*100)+' см.'
  }
  for(const [direction,label] of [['forward','Вперёд'],['back','Назад'],['left','Влево'],['right','Вправо']]){
    moveButton(label,()=>{
      if(view.value!=='inside'||!camera)return
      const next=previewCameraStep(ring,camera,Number(angle.value),direction)
      if(!next){movementStatus.textContent='Стена или граница помещения. '+positionText();return}
      const obstacle=cameraObstacles.find(o=>previewObstacleHit(o,camera,next))
      if(obstacle){movementStatus.textContent='Препятствие: '+obstacle.name+'. '+positionText();return}
      camera=next;movementStatus.textContent=positionText();draw()
    })
  }
  moveButton('Вернуть камеру в начальную точку',()=>{
    if(view.value!=='inside')return
    camera=cameraStart;movementStatus.textContent=positionText();draw()
  })
  movementStatus.textContent=positionText();movement.append(movementStatus);stage.append(movement)
  for(const button of movementButtons)button.disabled=!cameraStart
  const vertical=document.createElement('fieldset'),verticalLegend=document.createElement('legend')
  verticalLegend.textContent='Высота и наклон камеры';vertical.append(verticalLegend)
  let eyeBounds=previewEyeBounds(room.height)
  function verticalSlider(name,min,max,step,value){
    const label=document.createElement('label'),input=document.createElement('input'),output=document.createElement('output')
    label.textContent=name;input.type='range';input.min=String(min);input.max=String(max)
    input.step=String(step);input.value=String(value);input.setAttribute('aria-label',name)
    label.append(input,output);vertical.append(label)
    return {input,output}
  }
  const heightControl=verticalSlider('Высота камеры, м',eyeBounds.min,eyeBounds.max,'any',eyeBounds.initial)
  const pitchControl=verticalSlider('Вертикальный угол обзора, °',-45,45,1,0)
  const resetVertical=document.createElement('button')
  resetVertical.type='button';resetVertical.className='button';resetVertical.textContent='Сбросить высоту и наклон'
  vertical.append(resetVertical);stage.append(vertical)
  for(const control of [heightControl.input,pitchControl.input,resetVertical])control.disabled=!cameraStart
  let winding=plannerWinding(ring)
  let activeScene={room,ring,doors,closedDoors,zones:sheetFinishZones(plan,room)}
  const passagePanel=document.createElement('fieldset'),passageLegend=document.createElement('legend'),passageList=document.createElement('div')
  passageLegend.textContent='Переход через дверь';passagePanel.append(passageLegend,passageList);stage.append(passagePanel)
  let portals=[]
  function refreshPortals(){
    portals=previewDoorPortals(plan,roomId)
    passageList.replaceChildren()
    const hint=document.createElement('p');hint.textContent=portals.length?'Подойдите к проёму (не далее 60 см от точки входа), затем выберите дверь.':'Нет подходящих дверей в смежные помещения.'
    passageList.append(hint)
    for(const portal of portals){
      const button=document.createElement('button');button.type='button';button.className='button'
      button.textContent='Через П'+portal.index+' в '+portal.name
      button.onclick=()=>{
        if(view.value!=='inside'||!camera)return
        if(closedDoorIds.has(portal.id)){movementStatus.textContent='Дверь закрыта. '+positionText();return}
        const destination=plan.rooms.find(r=>r.id===portal.target)
        const obstacles=obstaclesFor(destination.id)
        const eye=previewCameraValue(heightControl.input.value,eyeBounds.min,eyeBounds.max,eyeBounds.initial)
        const passage=previewDoorPassage(portal,camera,eye,cameraObstacles,obstacles)
        if(passage.issue){movementStatus.textContent=passage.issue+' '+positionText();return}
        room=destination;roomId=room.id
        ;({ring,panels,doors,closedDoors}=geometryFor(roomId))
        cameraObstacles=obstacles;cameraStart=passage.point;camera=cameraStart
        winding=plannerWinding(ring);activeScene={room,ring,doors,closedDoors,zones:sheetFinishZones(plan,room)}
        eyeBounds=previewEyeBounds(room.height)
        heightControl.input.min=String(eyeBounds.min);heightControl.input.max=String(eyeBounds.max)
        heightControl.input.value=String(previewCameraValue(eye,eyeBounds.min,eyeBounds.max,eyeBounds.initial))
        for(const sync of finishControls)sync()
        refreshPortals();onRoomChange(roomId)
        movementStatus.textContent='Переход выполнен: '+room.name+'. '+positionText();draw()
      }
      passageList.append(button)
      const toggle=document.createElement('button');toggle.type='button';toggle.className='button'
      toggle.setAttribute('data-door-toggle',portal.id)
      function syncToggle(){
        const closed=closedDoorIds.has(portal.id)
        toggle.textContent=(closed?'Открыть':'Закрыть')+' П'+portal.index+' · '+portal.name
        toggle.setAttribute('aria-pressed',String(closed))
        const conflict=doorConflicts.get(portal.id)
        if(conflict)toggle.setAttribute('title','Створке мешает: '+conflict.name)
      }
      syncToggle()
      // The swing owner may be on either side of the partition.
      const leaf=[...geometryFor(roomId).doors,...geometryFor(portal.target).doors].find(d=>d.id===portal.id)
      toggle.disabled=!leaf||!camera
      toggle.onclick=()=>{
        if(view.value!=='inside'||!camera||!leaf)return
        const conflict=doorConflicts.get(portal.id)
        if(conflict){
          movementStatus.textContent='Створке мешает: '+conflict.name+'. '+positionText();return
        }
        if(previewDoorSweepHit(leaf,camera)){
          movementStatus.textContent='Камера в зоне поворота створки. Отойдите от двери. '+positionText();return
        }
        const closed=!closedDoorIds.has(portal.id)
        if(closed)closedDoorIds.add(portal.id);else closedDoorIds.delete(portal.id)
        cameraObstacles=obstaclesFor(roomId)
        if(cameraObstacles.some(o=>previewObstacleHit(o,camera,camera))){
          if(closed)closedDoorIds.delete(portal.id);else closedDoorIds.add(portal.id)
          cameraObstacles=obstaclesFor(roomId)
          movementStatus.textContent='Камера слишком близко к створке. '+positionText();return
        }
        // A reset must never place the camera inside a newly positioned leaf.
        if(cameraObstacles.some(o=>previewObstacleHit(o,cameraStart,cameraStart)))cameraStart=camera
        syncToggle()
        movementStatus.textContent=(closed?'Дверь закрыта. ':'Дверь открыта. ')+positionText();draw()
      }
      passageList.append(toggle)
    }
  }
  refreshPortals()
  let apartment
  const fixturesByRoom=new Map(), fixtureFacesByRoom=new Map(), lightsByRoom=new Map()
  for(const item of plan.fixtures||[]){
    const light=fixtureLightFace(plan,item)
    if(light){if(!lightsByRoom.has(item.room))lightsByRoom.set(item.room,[]);lightsByRoom.get(item.room).push(light)}
    if(item.sheet!=='furniture' && !(item.sheet==='water' && plumbingModels.has(item.name)))continue
    if(!fixturesByRoom.has(item.room))fixturesByRoom.set(item.room,[])
    fixturesByRoom.get(item.room).push(item)
  }
  function modelsInRoom(id){
    if(!fixtureFacesByRoom.has(id))fixtureFacesByRoom.set(id,(fixturesByRoom.get(id)||[]).flatMap(item=>{
      const position=sheetPosition(plan,item)
      return position?fixtureModelFaces(item,position).map(panel=>({...panel,fixture:item.id})):[]
    }))
    return fixtureFacesByRoom.get(id)
  }
  const legend=document.createElement('ul')
  legend.setAttribute('aria-label','Зоны отделки')
  stage.append(legend)
  const collisionPairs=diagnostics?.collisions||sheetFixtureCollisions(plan),collisionIds=sheetCollisionIds(collisionPairs)
  const boundaryIssues=diagnostics?.boundary||sheetFixtureBoundaryIssues(plan),boundaryIds=new Set(boundaryIssues.map(issue=>issue.id))
  // The working-sheet shell owns the unified panel. Keep standalone rendering
  // compatible with callers which have no shell or navigation callback.
  if(!diagnostics){
    renderFixtureCollisionList(stage,plan,collisionPairs)
    renderFixtureBoundaryList(stage,plan,boundaryIssues)
  }
  function draw(){
    const rad=angle.value*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad)
    const faces=[],interior=view.value==='inside',whole=view.value==='apartment'
    if(whole && !apartment){
      apartment=plan.rooms.filter(entry=>entry.closed).map(entry=>entry.id===roomId?activeScene:{
        room:entry,...geometryFor(entry.id),zones:sheetFinishZones(plan,entry),
      })
    }
    const scenes=whole?apartment:[activeScene]
    svg.setAttribute('aria-label',whole?'Объёмный вид всей квартиры':'Объёмный вид · '+room.name)
    note.hidden=whole
    lightNote.textContent=(whole?'Для каждой комнаты используется её сохранённый режим.':'Освещение: '+previewLightModes[roomPreviewLight(room)].label+'.')+
      ' Цветовой предпросмотр, не светотехнический расчёт. Маркеры светильников показывают монтажные отметки. Текстуры условные, без масштаба укладки.'
    movement.hidden=!interior
    vertical.hidden=!interior
    passagePanel.hidden=!interior
    const eye=previewCameraValue(heightControl.input.value,eyeBounds.min,eyeBounds.max,eyeBounds.initial)
    const pitch=previewCameraValue(pitchControl.input.value,-45,45,0)
    const pitchRad=pitch*Math.PI/180,pitchCos=Math.cos(pitchRad),pitchSin=Math.sin(pitchRad)
    heightControl.output.textContent=eye.toFixed(2)+' м'
    heightControl.input.setAttribute('aria-valuetext',heightControl.output.textContent)
    pitchControl.output.textContent=pitch+'°'
    pitchControl.input.setAttribute('aria-valuetext',pitchControl.output.textContent)
    let portalClip=null,portalId=null
    function face(points,fill,detail={},sceneRoom=room){
      if(portalClip){points=portalClip(points);if(points.length<3)return;detail={...detail,portal:portalId}}
      if(!detail.light)fill=previewLightColor(fill,roomPreviewLight(sceneRoom))
      const texture=detail.surface?roomPreviewTexture(sceneRoom,detail.surface):'solid'
      detail={...detail,texture}
      if(interior){
        if(!camera)return
        const local=points.map(point=>previewCameraLocal(point,camera,eye,cos,sin,pitchCos,pitchSin))
        const clipped=[]
        local.forEach((p,i)=>{
          const q=local[(i+1)%local.length],near=.06
          if(p[2]>=near)clipped.push(p)
          if((p[2]>=near)!==(q[2]>=near)){
            const t=(near-p[2])/(q[2]-p[2]);clipped.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t,near])
          }
        })
        if(clipped.length>=3)faces.push({projected:clipped.map(([x,y,z])=>[x/z,y/z]),fill,...detail,depth:-clipped.reduce((n,p)=>n+p[2],0)/clipped.length})
        return
      }
      const projected=points.map(([x,y,z])=>[x*cos-y*sin,(x*sin+y*cos)*.52-z*.85,(x*sin+y*cos)*.85+z*.52])
      faces.push({projected,fill,...detail,depth:projected.reduce((n,p)=>n+p[2],0)/points.length})
    }
    const surfaces=interior?['floor','ceiling']:['floor']
    function drawSurfaces(scene){
      for(const surface of surfaces){
        const z=surface==='floor'?0:scene.room.height
        face(scene.ring.map(p=>[p.x,p.y,z]),roomSurfaceColor(scene.room,surface),
          {surface,...(surface==='floor'?{floor:scene.room.id}:{})},scene.room)
        for(const {x,y,w,d,color,id} of scene.zones.filter(zone=>zone.surface===surface)){
          face([[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],color,{zone:id},scene.room)
        }
      }
    }
    for(const scene of scenes)drawSurfaces(scene)
    const surfaceCount=faces.length
    const visibleZones=new Set(faces.map(panel=>panel.zone).filter(Boolean))
    legend.replaceChildren()
    legend.hidden=!visibleZones.size
    for(const scene of scenes){
      for(const zone of scene.zones.filter(zone=>visibleZones.has(zone.id))){
        const item=document.createElement('li'), swatch=document.createElement('span')
        swatch.setAttribute('aria-hidden','true')
        swatch.style.cssText='display:inline-block;width:.8em;height:.8em;margin-inline-end:.4em;border:1px solid currentColor'
        swatch.style.backgroundColor=previewLightColor(zone.color,roomPreviewLight(scene.room))
        item.append(swatch, (whole?scene.room.name+' · ':'')+sheetSurfaces[zone.surface]+' · '+zone.name+' · '+rnd(zone.w*zone.d)+' м²')
        legend.append(item)
      }
    }
    function wallPanels(a,b,cuts,sceneRoom=room){
      if(!interior&&((b.y-a.y)*sin-(b.x-a.x)*cos)*winding>0)return
      const len=length2d(a,b)
      if(!(len>0))return
      const pt=(d,z)=>[a.x+(b.x-a.x)*d/len,a.y+(b.y-a.y)*d/len,z]
      const panel=(start,end,bot,top)=>{if(end>start&&top>bot)face([pt(start,bot),pt(end,bot),pt(end,top),pt(start,top)],roomSurfaceColor(sceneRoom,'walls'),{surface:'walls'},sceneRoom)}
      let start=0
      for(const o of cuts){
        const left=Math.max(0,o.start),right=Math.min(len,o.end)
        if(right<=left)continue
        panel(start,left,0,sceneRoom.height);panel(left,right,0,o.sill);panel(left,right,o.head,sceneRoom.height);start=right
      }
      panel(start,len,0,sceneRoom.height)
    }
    if(!whole)for(const panel of panels)wallPanels(panel.start,panel.end,panel.cuts)
    function drawObjects(scene){
      for(const door of previewSceneLeaves(scene,closedDoorIds))face(door.points,'#b68b65',{door:door.id,doorState:closedDoorIds.has(door.id)?'closed':'open'},scene.room)
      for(const model of modelsInRoom(scene.room.id))face(model.points,model.color,{fixture:model.fixture},scene.room)
      if(lights.checked)for(const light of lightsByRoom.get(scene.room.id)||[])face(light.points,light.color,{light:light.light},scene.room)
    }
    for(const scene of scenes)drawObjects(scene)
    // Only one doorway deep. Render each clipped neighbor behind the local
    // walls and objects, so the existing open door leaf can occlude the view.
    const neighborFaces=[]
    if(interior&&camera)for(const portal of portals){
      if(closedDoorIds.has(portal.id))continue
      portalClip=previewPortalClip(portal,camera,eye)
      if(!portalClip)continue
      portalId=portal.id
      const target=plan.rooms.find(r=>r.id===portal.target)
      const scene={room:target,...geometryFor(target.id),zones:sheetFinishZones(plan,target)}
      const start=faces.length
      drawSurfaces(scene)
      const surfaceEnd=faces.length
      for(const panel of scene.panels)wallPanels(panel.start,panel.end,panel.cuts,target)
      drawObjects(scene)
      const localBackgrounds=faces.splice(start,surfaceEnd-start)
      neighborFaces.push(...localBackgrounds,...faces.splice(start).sort((a,b)=>a.depth-b.depth))
      portalClip=null;portalId=null
    }
    if(interior)fittedBox=[-1.2,-.75,2.4,1.5]
    else {
      let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
      for(const f of faces)for(const [x,y] of f.projected){
        left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)
      }
      fittedBox=[left-.3,top-.3,right-left+.6,bottom-top+.6]
    }
    applyZoom()
    const backgrounds=faces.splice(0,surfaceCount)
    const ordered=backgrounds.concat(neighborFaces,faces.sort((a,b)=>a.depth-b.depth))
    // Keep polygon indices stable and remove old definitions before reusing them.
    if(textureDefs){svg.lastElementChild.remove();textureDefs=null}
    const fills=new Map()
    for(const [index,f] of ordered.entries()){
      const polygon=svg.children[index]||plannerSvg(svg,'polygon',{stroke:'#58675c','stroke-width':.016})
      polygon.setAttribute('points',f.projected.map(([x,y])=>x+','+y).join(' '))
      let fill=f.fill
      if(f.texture!=='solid'){
        const key=JSON.stringify([f.texture,f.fill])
        if(!fills.has(key)){
          if(!textureDefs)textureDefs=document.createElementNS('http://www.w3.org/2000/svg','defs')
          fills.set(key,previewTextureFill(textureDefs,texturePrefix+fills.size,f.texture,f.fill,interior))
        }
        fill=fills.get(key)
      }
      if(polygon.getAttribute('fill')!==fill)polygon.setAttribute('fill',fill)
      const conflict=collisionIds.has(f.fixture),outside=boundaryIds.has(f.fixture)
      polygon.setAttribute('stroke',outside?'#a34e00':conflict?'#b42318':'#58675c')
      polygon.setAttribute('stroke-width',(conflict||outside)?.035:.016)
      setMarker(polygon,'data-3d-conflict',conflict?f.fixture:null)
      setMarker(polygon,'data-3d-boundary',outside?f.fixture:null)
      setMarker(polygon,'data-3d-texture',f.texture==='solid'?null:f.texture)
      setMarker(polygon,'data-3d-surface',f.surface)
      setMarker(polygon,'data-finish-zone',f.zone)
      setMarker(polygon,'data-3d-fixture',f.fixture)
      setMarker(polygon,'data-3d-door',f.door)
      setMarker(polygon,'data-3d-door-state',f.doorState)
      setMarker(polygon,'data-3d-floor',f.floor)
      setMarker(polygon,'data-3d-light',f.light)
      setMarker(polygon,'data-3d-portal',f.portal)
    }
    while(svg.childElementCount>ordered.length)svg.lastElementChild.remove()
    if(textureDefs)svg.append(textureDefs)
  }
  function setMarker(polygon,name,value){
    const previous=polygon.getAttribute(name)
    if(value && value!==previous)polygon.setAttribute(name,value)
    if(!value && previous!==null)polygon.removeAttribute(name)
  }
  let pendingFrame=null
  function queueDraw(){
    if(pendingFrame!==null)return
    pendingFrame=requestAnimationFrame(()=>{
      pendingFrame=null
      if(svg.isConnected)draw()
    })
  }
  angle.oninput=queueDraw
  heightControl.input.oninput=pitchControl.input.oninput=()=>{if(view.value==='inside')queueDraw()}
  resetVertical.onclick=()=>{
    if(view.value!=='inside')return
    heightControl.input.value=String(eyeBounds.initial);pitchControl.input.value='0';draw()
  }
  zoom.oninput=applyZoom
  reset.onclick=()=>{angle.value='35';zoom.value='100';draw()}
  view.onchange=draw;lights.onchange=draw;draw()
}
