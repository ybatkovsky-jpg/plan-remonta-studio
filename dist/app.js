const cities = ['Владивосток','Хабаровск','Москва','Санкт-Петербург','Екатеринбург','Казань','Новосибирск','Краснодар'];
const trades = [['◫','Стяжка пола','Черновые работы'],['▤','Укладка ламината','Чистовая отделка'],['≋','Тёплый пол','Инженерные системы'],['▧','Штукатурка стен','Черновые работы'],['ϟ','Электрика','Инженерные системы'],['⌘','Инженерные системы','Инженерные системы'],['▱','Натяжные потолки','Чистовая отделка'],['▦','Плитка','Чистовая отделка'],['♧','Сантехника','Инженерные системы'],['❄','Кондиционирование','Инженерные системы'],['≋','Вентиляция','Инженерные системы'],['✎','Дизайн интерьера','Проектирование']];
const people = [
  {id:'m1', name:'Алексей Орлов', city:cities[0], skills:[0,1,3,7], rating:9.8, days:2, review:'Ровная стяжка, аккуратно сдал объект в срок.',color:'#8c765f'},
  {id:'m2', name:'Дмитрий Волков',city:cities[0],skills:[2,4,5,8,9,10],rating:9.6,days:4,review:'Заранее согласовал схему и показал результат.',color:'#667e7b'},
  {id:'m3', name:'Анна Белова',city:cities[0],skills:[6,11,7,1],rating:9.9,days:5,review:'Учла наши пожелания и предложила несколько вариантов.',color:'#9b8662'},
  {id:'m4', name:'Илья Соколов',city:cities[0],skills:[0,3,4,8],rating:9.4,days:7,review:'Работа выполнена аккуратно, оставил чистый объект.',color:'#6e7c63'},
  {id:'m5', name:'Мария Лебедева',city:cities[1],skills:[11,0,1,3,6,7],rating:9.7,days:3,review:'Хорошо спланировала последовательность работ.',color:'#9b8662'},
  {id:'m6', name:'Михаил Романов',city:cities[1],skills:[2,4,5,8,9,10],rating:9.6,days:4,review:'Все этапы согласованы заранее.',color:'#667e7b'},
  {id:'m7', name:'Никита Котов',city:cities[2],skills:[0,1,3,4,6,7,8],rating:9.8,days:2,review:'Понятная смета и чистая работа.',color:'#6e7c63'}
];
const plan = ['Обычный','Стандарт','Премиум'];
const limits = [1,3,5];
const demo = {id:'demo',name:'Квартира на Светланской',city:cities[0],type:'Квартира',area:68,notes:'',files:[],jobs:[{id:'a',trade:0,rooms:[],req:[]},{id:'b',trade:4,rooms:[],req:[]},{id:'c',trade:7,rooms:[],req:[]} ]};
const initial = {projects:[demo],active:'demo',user:{name:'Демо-профиль',role:'Заказчик',id:'local'}, providers:[],tier:0};
let state; try {state=JSON.parse(localStorage.getItem('remont-1'))||initial;} catch {state=initial;}
let page='project', room='', tradeFilter='', minRating='', dayFilter='', timer;
const content=document.querySelector('#content'), dialog=document.querySelector('#dialog');
const project=()=>state.projects.find(p=>p.id===state.active);
const esc=(x='')=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const uid=()=>crypto.randomUUID();
const all=()=>[...people,...state.providers].map(m=>{const ratings=state.projects.flatMap(p=>p.jobs).filter(j=>j.provider===m.id&&j.review).map(j=>j.review.rating);if(m.rating)ratings.push(m.rating);return {...m,rating:ratings.length?ratings.reduce((sum,n)=>sum+n,0)/ratings.length:0,demo:people.some(p=>p.id===m.id)};});
const who=id=>all().find(p=>p.id===id);
const day=(n=0)=>{const d=new Date();d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const fmt=date=>new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
const first=m=>m.available||day(m.days);
const busy=(id,date,except)=>state.projects.some(p=>p.jobs.some(j=>j.id!==except&&j.provider===id&&j.date===date));
function candidates(p,trade='',rating=0,date=''){
 return all().filter(m=>m.city===p.city&&(trade===''||m.skills.includes(Number(trade)))&&m.rating>=Number(rating||0)&&(!date||(first(m)<=date&&!busy(m.id,date)))).sort((a,b)=>b.rating-a.rating);
}
function toast(message){const t=document.querySelector('#toast');t.textContent=message;t.style.display='block';clearTimeout(timer);timer=setTimeout(()=>t.style.display='none',3600)}
function save(){try{localStorage.setItem('remont-1',JSON.stringify(state));return true;}catch{toast('Не удалось сохранить данные. Уменьшите размер файлов.');return false;}}
function finish(message){if(!save())throw Error('Не удалось сохранить данные. Уменьшите размер файлов.');dialog.close();render();if(message)toast(message);}
const nav=[['project','▣','Мои проекты'],['work','▤','Виды работ'],['people','♙','Специалисты'],['schedule','▦','Календарь'],['docs','▧','Документы']];
const btn=(label,attr,cls='')=>'<button type="button" class="button '+cls+'" '+attr+'>'+label+'</button>';
const icon=x=>'<span class="icon" aria-hidden="true">'+x+'</span>';
const initials=n=>n.split(/\s+/).slice(0,2).map(x=>x[0]).join('');
const title=(label,desc='')=>'<div class="topline"><div><h1>'+label+'</h1>'+ (desc?'<p class="muted">'+desc+'</p>':'')+'</div></div>';
const info=m=>m.rating?'★ '+m.rating.toFixed(1)+' / 10':'Новый профиль';
function iso(){
  const rooms=[['Кухня',0,0,4,3,'#516e5f'],['Гостиная',4,0,9,3,'#627b69'],['Санузел',0,3,2.4,6,'#55736c'],['Прихожая',2.4,3,5.3,6,'#6c836d'],['Спальня',5.3,3,9,6,'#4e695e']];
  const pos=(x,y,z=0)=>[247+(x-y)*23,27+(x+y)*11-z];
  const poly=(a,fill)=>'<polygon points="'+a.map(t=>pos(...t).join(',')).join(' ')+'" fill="'+fill+'" stroke="#b3c9b0" stroke-width="1"/>';
  let result='<svg viewBox="25 0 510 210" aria-label="Интерактивная аксонометрическая схема квартиры">';
  result+=poly([[0,6],[9,6],[9,6,-11],[0,6,-11]],'#2b4a3e')+poly([[9,0],[9,6],[9,6,-11],[9,0,-11]],'#17392f');
  for(const [name,x,y,u,v,color] of rooms){
    const [tx,ty]=pos((x+u)/2,(y+v)/2);
    result+='<g tabindex="0" role="button" aria-label="'+name+'" data-room="'+name+'" class="'+(room===name?'selected':'')+'">'+
      poly([[x,y],[u,y],[u,v],[x,v]],color)+
      '<text x="'+tx+'" y="'+(ty+3)+'" text-anchor="middle" fill="#f3f5e8" font-size="12" font-weight="750" pointer-events="none">'+name+'</text></g>';
  }
  for(const [x,y,u,v] of [[0,0,9,0],[0,0,0,6],[4,0,4,2.3],[0,3,2.4,3],[2.4,3,2.4,5],[5.3,3.8,5.3,6],[6.3,3,9,3]])result+=poly([[x,y],[u,v],[u,v,21],[x,y,21]],'#90a58b').replace('<polygon','<polygon pointer-events="none"');
  return result+'</svg><footer>Типовая схема · выберите помещение</footer>';
}
function workRow(j){
 const [i,name,group]=trades[j.trade];
 const m=who(j.provider);
 return '<div class="work-row">'+icon(i)+'<div class="text"><h3>'+name+'</h3><span class="muted">'+esc(j.rooms.join(', ')||group)+(m?' · '+esc(m.name)+' · '+fmt(j.date):'')+'</span></div>'+btn(j.report?'Приёмка':m?'Открыть':'Подобрать','data-job="'+j.id+'"')+'</div>';
}
function personRow(m){
 return '<div class="specialist"><span class="avatar" style="background:'+m.color+';color:white">'+esc(initials(m.name))+'</span><div class="text"><h3>'+esc(m.name)+'</h3><span class="muted">'+trades[m.skills[0]][1]+' · '+info(m)+'</span></div>'+btn('Профиль','data-person="'+m.id+'"')+'</div>';
}
function dashboard(p){
 const assigned=p.jobs.filter(j=>j.provider).length;
 return '<div class="topline"><div><span class="eyebrow">Мой объект</span><h1>'+esc(p.name)+'</h1><p class="muted">'+esc(p.city)+' &nbsp;·&nbsp; '+esc(p.type)+' &nbsp;·&nbsp; '+p.area+' м²</p></div><div class="actions"><span class="tag">В работе</span><select id="projects" aria-label="Выбрать проект">'+state.projects.map(x=>'<option value="'+x.id+'" '+(x.id===p.id?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div></div>'+
 '<section class="hero"><div class="hero-copy"><span class="eyebrow">Интерактивный план</span><h2>Планируйте ремонт<br>по помещениям</h2><p>Выберите помещение на схеме или добавьте работы для всего объекта.</p>'+btn('Выбрать виды работ','data-modal="trades"','lime')+'</div><div class="drawing">'+iso()+'</div></section>'+
 '<div class="stats">'+[['▤',p.jobs.length,'Видов работ'],['♙',assigned,'Назначено мастеров'],['▦',p.jobs.filter(j=>j.accepted).length,'Принято работ']].map(([i,n,s])=>'<div class="card stat">'+icon(i)+'<div><strong>'+n+'</strong><small>'+s+'</small></div></div>').join('')+'</div>'+
 '<div class="columns"><section class="card"><div class="section-head"><div><h2>Работы по проекту</h2><p class="muted">Этапы ремонта и исполнители</p></div>'+btn('＋ Добавить','data-modal="trades"')+'</div>'+(p.jobs.map(workRow).join('')||'<p class="empty">Выберите работы для этого объекта.</p>')+'</section>'+
 '<section class="card"><div class="section-head"><div><h2>Специалисты в городе</h2><p class="muted">'+esc(p.city)+'</p></div></div>'+(candidates(p).slice(0,3).map(personRow).join('')||'<p class="empty">В этом городе пока нет специалистов.</p>')+btn('Все специалисты','data-page="people"')+'</section></div>';
}
function render(){
 const p=project();
 document.querySelector('#nav').innerHTML=nav.map(([key,i,n])=>'<button class="side-link '+(key===page?'active':'')+'" data-page="'+key+'"><span>'+i+'</span>'+n+'</button>').join('');
 document.querySelector('#crumb').textContent=nav.find(x=>x[0]===page)?.[2]||'Подписка';
 document.querySelector('#header-city').textContent=p?'⌖ '+p.city:'';
 document.querySelector('#initial').textContent=initials(state.user.name);
 document.querySelector('#profile-name').innerHTML=esc(state.user.name)+'<small>'+esc(state.user.role)+'</small>';
 if(page==='tariff'){
  content.innerHTML=title('Подписка','Лимит запросов коммерческих предложений на каждый вид работ.')+'<div class="grid">'+plan.map((label,i)=>'<section class="card '+(i===state.tier?'chosen':'')+'"><h2>'+label+'</h2><div class="subs">'+limits[i]+' КП</div><p class="muted">До '+limits[i]+' специалистов на каждый вид работ</p>'+btn(i===state.tier?'Активный тариф':'Выбрать в демо','data-tier="'+i+'"',i===state.tier?'':'primary')+'</section>').join('')+'</div>';return;
 }
 if(!p){content.innerHTML=title('Мои проекты')+btn('Создать объект','data-modal="new"','primary');return;}
 if(page==='project'){content.innerHTML=dashboard(p);return;}
 if(page==='work'){
  content.innerHTML=title('Виды работ',esc(p.name))+'<section class="card"><div class="actions">'+btn('＋ Добавить работы','data-modal="trades"','primary')+btn('Автоматический подбор','data-modal="auto"')+'</div>'+p.jobs.map(workRow).join('')+'</section>';return;
 }
 if(page==='people'){
  content.innerHTML=title('Специалисты',esc(p.city)+' · город выбранного объекта')+'<section class="card"><div class="tabs"><label>Вид работ<select id="tradefilter"><option value="">Все специальности</option>'+trades.map((t,i)=>'<option value="'+i+'" '+(String(i)===tradeFilter?'selected':'')+'>'+t[1]+'</option>').join('')+'</select></label><label>Рейтинг от<input id="ratingfilter" type="number" min="0" max="10" step=".1" value="'+esc(minRating)+'"></label><label>Свободен на дату<input type="date" id="dayfilter" value="'+esc(dayFilter)+'"></label></div>'+(candidates(p,tradeFilter,minRating,dayFilter).map(personRow).join('')||'<p class="empty">Подходящих исполнителей в городе пока нет.</p>')+'</section>';return;
 }
 if(page==='schedule'){
  const jobs=p.jobs.filter(j=>j.date).sort((a,b)=>a.date.localeCompare(b.date));
  content.innerHTML=title('Календарь работ',esc(p.name))+'<section class="card"><div class="actions">'+btn('Автоматический подбор','data-modal="auto"','primary')+'</div>'+(jobs.map(workRow).join('')||'<p class="empty">В календаре пока нет назначений.</p>')+'</section>';return;
 }
 content.innerHTML=title('Документы',esc(p.name))+'<div class="columns"><section class="card"><h2>Шаблоны для подписания</h2>'+['Договор подряда','Акт приёмки','Задание на ремонт'].map((l,i)=>'<div class="work-row">'+icon('▧')+'<div class="text"><h3>'+l+'</h3><span class="muted">Заполняется данными объекта</span></div>'+btn('Скачать','data-doc="'+i+'"')+'</div>').join('')+'</section><section class="card"><div class="section-head"><h2>Файлы объекта</h2>'+btn('＋ Загрузить','data-modal="files"')+'</div>'+fileLinks(p.files)+'<p class="muted">'+esc(p.notes)+'</p></section></div>';
}
const field=(label,markup)=>'<label>'+label+markup+'</label>';
const cityField=()=>field('Город<input name="city" list="cities" maxlength="70" required placeholder="Выберите или введите город">','<datalist id="cities">'+cities.map(c=>'<option>'+c+'</option>').join('')+'</datalist>');
const cityName=val=>cities.find(c=>c.toLowerCase()===val.trim().toLowerCase())||val.trim().toLocaleLowerCase('ru').replace(/(^|[ -])\p{L}/gu,c=>c.toLocaleUpperCase('ru'));
const input=(name,attr='')=>'<input name="'+name+'" '+attr+'>';
const options=(items)=>items.map((item,i)=>'<option value="'+i+'">'+item+'</option>').join('');
const checkboxes=(selected=[])=>'<div class="checks">'+trades.map((t,i)=>'<label class="check"><input type="checkbox" name="trade" value="'+i+'" '+(selected.includes(i)?'checked':'')+'>'+t[1]+'</label>').join('')+'</div>';
function show(heading,html,submit,label='Сохранить'){
 dialog.innerHTML='<div class="section-head"><h2>'+esc(heading)+'</h2>'+btn('×','data-close aria-label="Закрыть"')+'</div>'+(submit?'<form>'+html+'<button class="button primary">'+label+'</button></form>':html);
 if(submit)dialog.querySelector('form').onsubmit=async e=>{
  e.preventDefault();const button=e.target.querySelector('button:not([type])');button.disabled=true;
  const snapshot=JSON.stringify(state);
  try{await submit(new FormData(e.target));}catch(err){state=JSON.parse(snapshot);toast(err.message||'Не удалось выполнить действие.');}
  finally{button.disabled=false;}
 };
 if(!dialog.open)dialog.showModal();
}
async function uploads(f,key){
 const files=f.getAll(key).filter(x=>x.size);
 if(files.reduce((n,x)=>n+x.size,0)>2*1024*1024)throw Error('Для демо загрузите файлы общим размером до 2 МБ.');
 return Promise.all(files.map(file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve({name:file.name,data:reader.result});reader.onerror=reject;reader.readAsDataURL(file);
 })));
}
function fileLinks(files=[]){
 return files.length?'<div class="stack">'+files.map(f=>'<a class="button file" download="'+esc(f.name)+'" href="'+esc(f.data)+'">Скачать '+esc(f.name)+'</a>').join('')+'</div>':'<p class="empty">Файлов пока нет.</p>';
}
function requiredCity(f){const city=cityName(f.get('city'));if(!city)throw Error('Укажите город.');return city;}
function modal(key){
 const p=project();
 if(key==='new')return show('Новый объект',
  field('Название',input('name','required maxlength="95" placeholder="Например, квартира на Пушкинской"'))+cityField()+field('Тип объекта','<select name="type"><option>Квартира</option><option>Дом</option><option>Другое помещение</option></select>')+field('Площадь, м²',input('area','type="number" min="1" max="100000" required'))+field('Описание и пожелания','<textarea name="notes" rows="3"></textarea>')+field('План и материалы',input('files','type="file" multiple accept="image/*,.pdf,.dwg,.dxf"')),
  async f=>{const city=requiredCity(f),files=await uploads(f,'files'),id=uid();state.projects.push({id,name:f.get('name').trim(),city,type:f.get('type'),area:Number(f.get('area')),notes:f.get('notes'),files,jobs:[]});state.active=id;page='project';finish('Объект создан. Поиск исполнителей настроен на город '+city+'.');},'Создать объект');
 if(key==='profile'){
  const roles=['Заказчик','Мастер','Дизайнер'];
  show('Профиль участника',field('Имя',input('name','required maxlength="80" value="'+esc(state.user.name==='Демо-профиль'?'':state.user.name)+'"'))+field('Роль','<select name="role" id="role">'+roles.map(r=>'<option '+(r===state.user.role?'selected':'')+'>'+r+'</option>').join('')+'</select>')+'<div class="stack" id="provider-fields">'+cityField()+field('Свободен с',input('available','type="date" min="'+day()+'"'))+'<strong>Специализации</strong>'+checkboxes(state.providers.find(x=>x.id===state.user.id)?.skills)+field('Портфолио',input('portfolio','type="file" accept="image/*" multiple'))+'</div>',
    async f=>{const role=f.get('role'),name=f.get('name').trim(),id=state.user.id==='local'?uid():state.user.id;if(!name)throw Error('Укажите имя.');if(role!=='Заказчик'){
      const city=requiredCity(f),skills=f.getAll('trade').map(Number);if(!skills.length)throw Error('Выберите хотя бы одну специализацию.');
      const previous=state.providers.find(x=>x.id===id),files=await uploads(f,'portfolio');
      const profile={id,name,city,skills,rating:previous?.rating||0,days:0,available:f.get('available')||day(),portfolio:files.length?files:previous?.portfolio||[],color:'#4e7164'};
      state.providers=state.providers.filter(x=>x.id!==id).concat(profile);
    }
    state.user={id,name,role};finish('Профиль сохранён');},'Сохранить профиль');
  const role=dialog.querySelector('#role'), fields=dialog.querySelector('#provider-fields'), previous=state.providers.find(x=>x.id===state.user.id);
  if(previous){fields.querySelector('[name=city]').value=previous.city;fields.querySelector('[name=available]').value=previous.available;}
  role.onchange=()=>{fields.style.display=role.value==='Заказчик'?'none':'grid';fields.querySelector('[name=city]').required=role.value!=='Заказчик';if(role.value==='Дизайнер'&&!fields.querySelector('[name=trade]:checked'))fields.querySelector('[value="11"]').checked=true;};
  role.onchange();return;
 }
 if(key==='trades'){
  const selected=p.jobs.filter(j=>room?j.rooms.includes(room):!j.rooms.length).map(j=>j.trade);
  return show(room||'Работы по всему объекту',checkboxes(selected),f=>{
   for(const trade of f.getAll('trade').map(Number)){
    const existing=p.jobs.find(j=>j.trade===trade&&(!room?!j.rooms.length:j.rooms.includes(room)));
    if(!existing)p.jobs.push({id:uid(),trade,rooms:room?[room]:[],req:[]});
   }
   room='';finish('Виды работ сохранены');
  },'Добавить выбранные');
 }
 if(key==='files')return show('Файлы объекта',field('План и фотографии',input('files','type="file" multiple required accept="image/*,.pdf,.dwg,.dxf"')),async f=>{p.files.push(...await uploads(f,'files'));finish('Файлы добавлены');});
 if(key==='auto')return show('Автоматический подбор', '<p class="muted">Подберём исполнителей в городе '+esc(p.city)+' по рейтингу и назначим ближайшие свободные даты в порядке работ.</p>'+field('Начать не раньше',input('date','type="date" min="'+day()+'" value="'+day()+'" required'))+field('Минимальный рейтинг',input('rating','type="number" min="0" max="10" step=".1" value="0"')),
    f=>{let slots=0,cursor=f.get('date');for(const j of p.jobs.filter(j=>!j.provider)){
      const choices=candidates(p,j.trade,f.get('rating')).map(m=>{let date=[cursor,first(m)].sort().pop();while(busy(m.id,date))date=nextDay(date);return {m,date};}).sort((a,b)=>a.date.localeCompare(b.date)||b.m.rating-a.m.rating);
      if(choices.length){j.provider=choices[0].m.id;j.date=choices[0].date;cursor=nextDay(j.date);slots++;}
    }finish(slots?'Назначено работ: '+slots:'Свободных исполнителей для подбора нет.');},'Подобрать и назначить');
}
function nextDay(date){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
function person(id){
 const m=who(id),p=project();
 if(!m||m.city!==p.city)return;
 const recent=state.projects.flatMap(x=>x.jobs).filter(j=>j.provider===id&&j.review);
 const dates=[];for(let date=[first(m),day()].sort().pop(),i=0;i<30&&dates.length<5;i++,date=nextDay(date)){if(!busy(id,date))dates.push(fmt(date));}
 const portfolio=(m.portfolio||[]).map(f=>'<img class="portfolio" src="'+esc(f.data)+'" alt="'+esc(f.name)+'">').join('');
 show(m.name,'<div class="stack"><div class="row"><span class="tag">'+info(m)+'</span><span class="muted">'+esc(m.city)+(m.demo?' · Демо-профиль':'')+'</span></div><p>'+m.skills.map(t=>trades[t][1]).join(' · ')+'</p><h3>Ближайшие свободные даты</h3><div class="row">'+(dates.map(x=>'<span class="tag">'+x+'</span>').join('')||'Нет свободных дат')+'</div><h3>Портфолио</h3>'+ (portfolio||'<p class="muted">Фотографии ещё не загружены.</p>')+'<h3>Отзывы</h3>'+ (m.review?'<p class="muted">'+esc(m.review)+'</p>':'')+recent.map(j=>'<p>★ '+j.review.rating+' / 10 · '+esc(j.review.text)+'</p>').join('')+(!recent.length&&!m.review?'<p class="muted">Отзывов пока нет.</p>':'')+'</div>');
}
function job(id){
 const p=project(),j=p.jobs.find(x=>x.id===id);if(!j)return;
 const [,name]=trades[j.trade];
 const m=who(j.provider);
 if(j.report){
   const details='<p class="muted">Акт и фотографии · '+esc(m?.name||'')+'</p>'+fileLinks(j.report)+(j.review?'<p>★ '+j.review.rating+' / 10 · '+esc(j.review.text)+'</p>':'');
   if(state.user.role==='Заказчик'&&!j.accepted)return show(name,details+field('Оценка','<select name="rating">'+Array.from({length:10},(_,i)=>'<option value="'+(10-i)+'">'+(10-i)+' ★</option>').join('')+'</select>')+field('Отзыв','<textarea name="review" required maxlength="2500"></textarea>'),f=>{j.review={rating:Number(f.get('rating')),text:f.get('review').trim()};j.accepted=true;finish('Работа принята, отзыв опубликован');},'Принять и оценить');
   return show(name,details);
 }
 if(m){
   if(state.user.role==='Заказчик'||(!m.demo&&state.user.id!==m.id))return show(name,'<p>'+esc(m.name)+' · '+fmt(j.date)+'</p><p class="muted">Ожидает акта и фотографий от исполнителя.</p>');
   return show(name,'<p>'+esc(m.name)+' · '+fmt(j.date)+'</p>'+field('Акт выполненных работ',input('act','type="file" accept=".pdf,.doc,.docx,image/*" required'))+field('Фотографии результата',input('photos','type="file" accept="image/*" multiple required')),async f=>{j.report=[...await uploads(f,'act'),...await uploads(f,'photos')];finish('Материалы переданы на приёмку');},'Передать на приёмку');
 }
 const matches=candidates(p,j.trade);
 const entries=matches.map(x=>'<div class="specialist"><div class="text"><h3>'+esc(x.name)+'</h3><span class="muted">'+info(x)+' · с '+fmt(first(x))+'</span></div>'+btn('Отзывы','data-person="'+x.id+'"')+btn(j.req.includes(x.id)?'КП запрошено':'Запросить КП','data-request="'+j.id+'|'+x.id+'"')+'</div>').join('');
 const details='<p class="muted">'+esc(p.city)+' · Запросы КП '+j.req.length+' / '+limits[state.tier]+'</p>'+entries;
 if(!matches.length)return show(name,details+'<p class="empty">В этом городе пока нет специалистов по этим работам.</p>');
 show(name,details+field('Исполнитель','<select name="provider">'+matches.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')+'</select>')+field('Свободная дата',input('date','type="date" min="'+day()+'" required')),f=>{
  const provider=who(f.get('provider')),date=f.get('date');if(!provider||provider.city!==p.city||!provider.skills.includes(j.trade)||date<first(provider)||busy(provider.id,date))throw Error('На эту дату исполнитель недоступен. Выберите другую дату.');
  j.provider=provider.id;j.date=date;finish('Исполнитель назначен');
 },'Назначить');
 const picker=dialog.querySelector('[name=provider]'),date=dialog.querySelector('[name=date]');
 picker.onchange=()=>{let value=[first(who(picker.value)),day()].sort().pop();while(busy(picker.value,value))value=nextDay(value);date.min=value;date.value=value;};picker.onchange();
}
function requestOffer(value){
 const [jid,mid]=value.split('|'),p=project(),j=p.jobs.find(x=>x.id===jid);
 if(!j||!candidates(p,j.trade).some(m=>m.id===mid))return;
 if(j.req.includes(mid))return toast('Запрос уже добавлен');
 if(j.req.length>=limits[state.tier])return toast('Достигнут лимит запросов вашего тарифа');
 j.req.push(mid);if(save()){job(jid);toast('Запрос КП сохранён в демо');}
}
function download(index){
 const p=project(),heading=['Договор подряда','Акт приёмки','Задание на ремонт'][index];
 const lines=p.jobs.map(j=>trades[j.trade][1]+(j.rooms.length?' ('+j.rooms.join(', ')+')':'')+(j.provider?' — '+who(j.provider)?.name+', '+fmt(j.date):''));
 const text=[heading,'Образец для заполнения и подписания','Объект — '+p.name,p.city+' · '+p.type+' · '+p.area+' м²','Участник — '+state.user.name, 'Исполнители — '+[...new Set(p.jobs.map(j=>who(j.provider)?.name).filter(Boolean))].join(', '),'','Перечень работ',...lines,'',p.notes,'','Адрес объекта __________________','Стоимость __________________','Дата __________________','Заказчик __________________','Исполнитель __________________'].join('\r\n');
 const link=document.createElement('a');link.download=heading+'.txt';link.href=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
document.addEventListener('click',event=>{
 const target=event.target.closest('[data-page],[data-modal],[data-job],[data-person],[data-room],[data-close],[data-doc],[data-tier],[data-request]');
 if(!target)return;
 event.preventDefault();
 const d=target.dataset;
 if(d.close!==undefined)return dialog.close();
 if(d.page){page=d.page;room='';return render();}
 if(d.room){room=d.room;return modal('trades');}
 if(d.modal){if(d.modal==='trades')room='';return modal(d.modal);}
 if(d.job)return job(d.job);
 if(d.person)return person(d.person);
 if(d.doc!==undefined)return download(Number(d.doc));
 if(d.request)return requestOffer(d.request);
 if(d.tier!==undefined){state.tier=Number(d.tier);if(save()){render();toast('Демо-тариф обновлён');}}
});
document.addEventListener('keydown',e=>{if(e.target.dataset.room&&[' ','Enter'].includes(e.key)){e.preventDefault();room=e.target.dataset.room;modal('trades');}});
document.addEventListener('change',e=>{
 const {id,value}=e.target;
 if(id==='projects'){state.active=value;room='';tradeFilter='';minRating='';dayFilter='';save();}
 else if(id==='tradefilter')tradeFilter=value;
 else if(id==='ratingfilter')minRating=value;
 else if(id==='dayfilter')dayFilter=value;
 else return;
 render();document.getElementById(id)?.focus();
});
render();

