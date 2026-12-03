const rnd=n=>Math.round((n+Number.EPSILON)*1000)/1000;
const length2d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function polygonStats(points,scale){
 if(points.length<3||!(scale>0))throw Error('Задайте масштаб и минимум три угла комнаты.');
 let area=0,perimeter=0;
 const side=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length];
  if(length2d(a,b)<.00001)throw Error('Две вершины совпадают.');
  for(let k=i+2;k<points.length;k++){
   if(i===0&&k===points.length-1)continue;
   const c=points[k],d=points[(k+1)%points.length];
   if(Math.min(a.x,b.x)<=Math.max(c.x,d.x)&&Math.min(c.x,d.x)<=Math.max(a.x,b.x)&&Math.min(a.y,b.y)<=Math.max(c.y,d.y)&&Math.min(c.y,d.y)<=Math.max(a.y,b.y)&&side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0)throw Error('Контур пересекает сам себя.');
  }
  area+=a.x*b.y-b.x*a.y;perimeter+=length2d(a,b);
 }
 area=Math.abs(area)/2*scale**2;if(area<.01)throw Error('Проверьте контур комнаты.');
 return {floor:area,perimeter:perimeter*scale};
}
function roomMetrics(floor,perimeter,height,openings){
 const deduction=openings.reduce((n,o)=>n+o.w*o.h*o.count,0),doors=openings.reduce((n,o)=>n+(o.kind==='door'?o.w*o.count:0),0);
 if(deduction>perimeter*height||doors>perimeter||openings.some(o=>o.h>height))throw Error('Проверьте размеры проёмов и высоту помещения.');
 return {floor:rnd(floor),ceiling:rnd(floor),perimeter:rnd(perimeter),walls:rnd(perimeter*height-deduction),baseboard:rnd(perimeter-doors)};
}
const numberField=(name,value='',min='.001')=>input(name,'type="number" step="any" min="'+min+'" value="'+esc(value)+'"');
function measureList(){
 const p=project(),rooms=p.measures||[];
 show('Обмеры помещений','<p>Для прямоугольной комнаты достаточно длины и ширины. Для сложной формы обведите внутренний контур на плане с известным размером.</p>'+btn('Добавить комнату','data-measure="add"','primary')+rooms.map(r=>'<div class="work-row"><div class="text"><h3>'+esc(r.name)+'</h3><small>Пол '+r.metrics.floor+' м² · Стены '+r.metrics.walls+' м²</small></div>'+btn('Обмер','data-measure="'+r.id+'"')+btn('Работы','data-room="'+esc(r.name)+'"')+'</div>').join(''));
}
function roomEditor(id){
 const p=project(),old=p.measures?.find(r=>r.id===id);
 let img=old?.image||p.planImages?.[old?.planId]||'',reference=structuredClone(old?.reference||[]),points=structuredClone(old?.points||[]),mode=old?.mode||'rectangle';
 const row=o=>'<div class="opening"><select aria-label="Тип проёма" name="kind"><option value="door">Дверь</option><option value="window" '+(o.kind==='window'?'selected':'')+'>Окно</option></select>'+field('Ширина, м',numberField('ow',o.w))+field('Высота, м',numberField('oh',o.h))+field('Количество',input('oc','type="number" min="1" step="1" value="'+(o.count||1)+'"'))+btn('Убрать','data-remove-opening')+'</div>';
 const imagePlans=(p.files||[]).filter(f=>/^data:(image\/(png|jpeg|webp)|application\/pdf);/i.test(f.data));
 show('Обмер комнаты',field('Помещение',input('name','list="room-names" required maxlength="70" value="'+esc(old?.name||'')+'"'))+'<datalist id="room-names">'+['Кухня','Гостиная','Спальня','Прихожая','Санузел'].map(n=>'<option>'+n+'</option>').join('')+'</datalist>'+
 field('Способ обмера','<select id="measure-mode"><option value="rectangle">Прямоугольник по размерам</option><option value="polygon">Обвести на плане</option></select>')+
 '<div id="rect-fields" class="checks">'+field('Длина, м',numberField('width',old?.width))+field('Ширина, м',numberField('depth',old?.depth))+'</div><div class="stack" id="poly-fields">'+
 field('План из файлов объекта','<select id="plan-source"><option value="">Выберите изображение</option>'+imagePlans.map((x,i)=>'<option value="'+i+'">'+esc(x.name)+'</option>').join('')+'</select>')+field('Или загрузите вид сверху (JPG, PNG, WebP, PDF)',input('plan','type="file" accept="image/jpeg,image/png,image/webp,application/pdf"'))+
 '<label id="pdf-page-field" hidden>Страница PDF<select id="pdf-page"></select></label>'+field('Известное расстояние между двумя точками, м',numberField('known',old?.known))+'<p class="muted" id="point-instruction"></p><label>Увеличение плана<select id="plan-zoom"><option value="1">100%</option><option value="2">200%</option><option value="3">300%</option></select></label><div class="trace-scroll"><svg id="trace" role="img" aria-label="Обводка плана"></svg></div><div class="actions">'+btn('Отменить точку','id="undo-point"')+btn('Задать масштаб заново','id="reset-scale"')+'</div></div>'+
 field('Высота стен, м',numberField('height',old?.height))+'<h3>Двери и окна</h3><div id="openings">'+(old?.openings||[]).map(row).join('')+'</div>'+btn('Добавить проём','id="add-opening"')+'<output id="measure-result"></output>',f=>{
  const name=f.get('name').trim();if(!name||p.measures?.some(r=>r.id!==id&&r.name.toLowerCase()===name.toLowerCase()))throw Error('Укажите уникальное название помещения.');
  const result=calculate(f);
  let planId=null;
  if(mode==='polygon'){p.planImages||={};planId=Object.keys(p.planImages).find(k=>p.planImages[k]===img)||uid();p.planImages[planId]=img;}
  const rec={planId,id:old?.id||uid(),name,mode,width:Number(f.get('width')),depth:Number(f.get('depth')),height:Number(f.get('height')),known:Number(f.get('known')),openings:result.openings,reference,points,metrics:result.metrics};
  p.measures=[...(p.measures||[]).filter(r=>r.id!==id),rec];
  if(old&&old.name!==name)for(const j of p.jobs)j.rooms=j.rooms.map(n=>n===old.name?name:n);
  finish('Обмер сохранён');measureList();
 },'Сохранить обмер');
 const form=dialog.querySelector('form'),svg=form.querySelector('#trace');
 form.querySelector('#plan-zoom').onchange=e=>{svg.style.width=(100*Number(e.target.value))+'%';svg.style.maxHeight='none';};
 function calculate(f){
  const h=Number(f.get('height'));if(!(h>0))throw Error('Укажите высоту помещения.');
  const openings=f.getAll('kind').map((kind,i)=>({kind,w:Number(f.getAll('ow')[i]),h:Number(f.getAll('oh')[i]),count:Number(f.getAll('oc')[i])}));
  if(openings.some(o=>o.w<=0||o.h<=0||!Number.isInteger(o.count)||o.count<1))throw Error('Заполните размеры проёмов.');
  let geometry;
  if(mode==='rectangle'){const w=Number(f.get('width')),d=Number(f.get('depth'));if(!(w>0&&d>0))throw Error('Укажите длину и ширину.');geometry={floor:w*d,perimeter:2*(w+d)};}
  else{if(reference.length!==2||length2d(...reference)<.001)throw Error('Отметьте две разные точки известного отрезка.');geometry=polygonStats(points,Number(f.get('known'))/length2d(...reference));}
  return {openings,metrics:roomMetrics(geometry.floor,geometry.perimeter,h,openings)};
 }
 function preview(){try{const m=calculate(new FormData(form)).metrics;form.querySelector('output').textContent='Пол и плоский потолок: '+m.floor+' м² · стены без проёмов: '+m.walls+' м² · периметр: '+m.perimeter+' м · плинтус: '+m.baseboard+' м';}catch(e){form.querySelector('output').textContent=e.message;}}
 function draw(){svg.innerHTML=(img?'<image href="'+esc(img)+'" width="100%" height="100%"/>':'')+'<polygon points="'+points.map(p=>p.x+','+p.y).join(' ')+'" fill="#56876644" stroke="#225944" vector-effect="non-scaling-stroke"/><polyline points="'+reference.map(p=>p.x+','+p.y).join(' ')+'" fill="none" stroke="#b53a19" vector-effect="non-scaling-stroke"/>'+[...reference,...points].map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="'+((svg.viewBox.baseVal.width||100)*.008)+'" fill="#df6129"/>').join('');form.querySelector('#point-instruction').textContent=reference.length<2?'Отметьте два конца известного отрезка.':'Обведите комнату по внутренним углам по порядку. Контур замкнётся автоматически.';preview();}
 async function setImage(data,reset){const image=new Image();image.src=data;await image.decode();img=data;svg.setAttribute('viewBox','0 0 '+image.naturalWidth+' '+image.naturalHeight);if(reset){points=[];reference=[];}draw();}
 svg.onclick=e=>{if(!img)return;const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());if(pos.x<0||pos.y<0||pos.x>svg.viewBox.baseVal.width||pos.y>svg.viewBox.baseVal.height)return;(reference.length<2?reference:points).push({x:pos.x,y:pos.y});draw();};
 form.querySelector('#undo-point').onclick=()=>{(points.length?points:reference).pop();draw();};
 form.querySelector('#reset-scale').onclick=()=>{reference=[];draw();};
 form.querySelector('#add-opening').onclick=()=>{form.querySelector('#openings').insertAdjacentHTML('beforeend',row({}));preview();};
 form.querySelector('#openings').onclick=e=>{if(e.target.matches('[data-remove-opening]')){e.target.closest('.opening').remove();preview();}};
 let pdfDoc=null,loadToken=0;
 const pageField=form.querySelector('#pdf-page-field'),pdfPages=form.querySelector('#pdf-page');
 pageField.style.display='none';
 async function renderPdfPage(){
  const token=++loadToken,page=await pdfDoc.getPage(Number(pdfPages.value)||1),unit=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(1900/unit.width,1900/unit.height)});
  const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
  await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;
  if(token===loadToken)await setImage(canvas.toDataURL('image/jpeg',.84),true);
 }
 async function loadPlan(data){
  const token=++loadToken;
  if(!data.startsWith('data:application/pdf;')){pdfDoc=null;pageField.style.display='none';return setImage(data,true);}
  const library=await import('./vendor/pdf.js');library.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf-worker.js',location.href).href;
  const pdf=await library.getDocument({data:Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0)),isEvalSupported:false,useSystemFonts:true}).promise;
  if(token!==loadToken)return;pdfDoc=pdf;pdfPages.innerHTML=Array.from({length:pdf.numPages},(_,i)=>'<option>'+(i+1)+'</option>').join('');
  pageField.style.display='grid';await renderPdfPage();
 }
 pdfPages.onchange=()=>renderPdfPage().catch(()=>toast('Не удалось открыть страницу PDF.'));
 form.querySelector('#plan-source').onchange=e=>{if(e.target.value!=='')loadPlan(imagePlans[e.target.value].data).catch(()=>toast('Не удалось открыть план. Попробуйте изображение без пароля.'));};
 form.elements.plan.onchange=async()=>{try{const file=form.elements.plan.files[0];if(!file)return;
  if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){const reader=new FileReader();reader.onload=()=>loadPlan(reader.result).catch(err=>toast('Ошибка PDF: '+err.message));reader.readAsDataURL(file);}
  else{const photos=await profileImages(new FormData(form),'plan',1600);if(photos.length)await loadPlan(photos[0].data);}
 }catch(e){toast(e.message);}};
 const selector=form.querySelector('#measure-mode');selector.value=mode;selector.onchange=()=>{mode=selector.value;form.querySelector('#rect-fields').style.display=mode==='rectangle'?'grid':'none';form.querySelector('#poly-fields').style.display=mode==='polygon'?'grid':'none';preview();};selector.onchange();form.addEventListener('input',preview);if(img)setImage(img,false);else draw();
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-measure]');if(el){if(el.dataset.measure==='list')measureList();else roomEditor(el.dataset.measure);}});
