const passportLabels={fullName:'ФИО полностью',series:'Серия паспорта',number:'Номер паспорта',issuedBy:'Кем выдан',issueDate:'Дата выдачи',unit:'Код подразделения',residence:'Адрес регистрации'};
const passportKey=(role,id)=>'remont-passport:'+ (role==='Заказчик'?'customer':'provider')+':'+id;
function readPassport(role,id){
 try{return JSON.parse(sessionStorage.getItem(passportKey(role,id)))||{};}catch{return {};}
}
function passportForm(){
 const fields=Object.entries(passportLabels).map(([key,title])=>field(title,input('pp_'+key,key==='issueDate'?'type="date"':'maxlength="220" autocomplete="off"'))).join('');
 return '<details class="passport"><summary>Реквизиты для договора · по желанию</summary><p class="muted">Сведения используются в документах и хранятся в этой вкладке до её закрытия. Другие посетители их не видят.</p><div class="stack">'+fields+'</div></details>';
}
function fillPassport(role,id){const data=readPassport(role,id);for(const key of Object.keys(passportLabels))dialog.querySelector('[name=pp_'+key+']').value=data[key]||'';}
function writePassport(role,id,form){
 const data=Object.fromEntries(Object.keys(passportLabels).map(key=>[key,String(form.get('pp_'+key)||'').trim()]).filter(entry=>entry[1]));
 if(Object.keys(data).length)sessionStorage.setItem(passportKey(role,id),JSON.stringify(data));
 else sessionStorage.removeItem(passportKey(role,id));
}
const money=cents=>(cents/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
const jobLabel=j=>trades[j.trade][1]+(j.rooms.length?' ('+j.rooms.join(', ')+')':'');
function projectParties(p){
 const ids=new Set(p.jobs.flatMap(j=>[j.provider,...(j.req||[])].filter(Boolean)));
 return all().filter(m=>ids.has(m.id)&&m.city===p.city);
}
function offeredJobs(p,id){return p.jobs.filter(j=>j.provider===id||j.req?.includes(id));}
function quotePanel(p){
 const quotes=p.quotes||[];
 return '<section class="quote-panel"><h2>Коммерческие предложения</h2><p class="muted">Запишите полученное КП или укажите свою цену в роли исполнителя. Сумма переносится в договор по выбранным работам.</p>'+
 quotes.map(q=>'<p><strong>'+esc(who(q.provider)?.name||'Исполнитель')+'</strong> · '+money(q.cents)+'<br><small>'+esc(q.scope==='all'?'Все работы на дату КП':q.title)+'</small></p>').join('')+
 btn(state.user.role==='Заказчик'?'Внести полученное КП':'Оформить КП','data-modal="quote"')+'</section>';
}
function quoteForm(p){
 const parties=projectParties(p).filter(m=>state.user.role==='Заказчик'||m.id===state.user.id);
 if(!parties.length)return show('Коммерческое предложение','<p>Для оформления КП сначала запросите предложение у специалиста или назначьте его на работу.</p>');
 show('Коммерческое предложение',field('Исполнитель','<select name="maker">'+parties.map(m=>'<option value="'+m.id+'">'+esc(m.name)+'</option>').join('')+'</select>')+
 field('Объём работ','<select name="scope"></select>')+field('Сумма предложения, ₽',input('amount','type="number" step="0.01" min="0.01" max="99999999999" required'))+field('Номер или обозначение КП (по желанию)',input('ref','maxlength="90"')),f=>{
  const id=f.get('maker'),scope=f.get('scope'),eligible=offeredJobs(p,id);
  const jobs=scope==='all'?eligible:eligible.filter(j=>j.id===scope);
  if(!jobs.length||(scope==='all'&&jobs.length!==p.jobs.length))throw Error('Выберите работы этого исполнителя.');
  const cents=Math.round(Number(f.get('amount'))*100);
  if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Укажите положительную сумму.');
  const quote={provider:id,scope,jobs:jobs.map(j=>j.id),cents,ref:f.get('ref').trim(),date:day(),title:scope==='all'?'Все работы':jobLabel(jobs[0])};
  p.quotes=[...(p.quotes||[]).filter(q=>!(q.provider===id&&q.scope===scope)),quote];
  finish('КП сохранено');
 },'Сохранить КП');
 const maker=dialog.querySelector('[name=maker]'),scope=dialog.querySelector('[name=scope]');
 maker.onchange=()=>{const jobs=offeredJobs(p,maker.value);scope.innerHTML=(jobs.length===p.jobs.length?'<option value="all">Все работы объекта</option>':'')+jobs.map(j=>'<option value="'+esc(j.id)+'">'+esc(jobLabel(j))+'</option>').join('');};
 maker.onchange();
}
function contractJobs(p,id){
 if(!id)return p.jobs;
 const assigned=p.jobs.filter(j=>j.provider===id);
 return assigned.length?assigned:p.jobs.filter(j=>!j.provider&&j.req?.includes(id));
}
function priceFromOffers(p,id,jobs){
 if(!id||!jobs.length)return null;
 const quotes=(p.quotes||[]).filter(q=>q.provider===id);
 const whole=quotes.find(q=>q.scope==='all'&&q.jobs.length===jobs.length&&jobs.every(j=>q.jobs.includes(j.id)));
 if(whole)return {cents:whole.cents,refs:[whole.ref||whole.date]};
 const parts=jobs.map(j=>quotes.find(q=>q.scope===j.id));
 if(parts.some(q=>!q))return null;
 return {cents:parts.reduce((sum,q)=>sum+q.cents,0),refs:[...new Set(parts.map(q=>q.ref||q.date))]};
}
const docTitles=['Договор подряда','Акт приёмки','Задание на ремонт'];
function documentForm(index){
 const p=project(),parties=projectParties(p).filter(m=>contractJobs(p,m.id).length);
 const assigned=[...new Set(p.jobs.map(j=>j.provider).filter(Boolean))];
 const defaultId=assigned.length===1?assigned[0]:parties.length===1?parties[0].id:'';
 const picker='<select name="contractor" '+(parties.length?'required':'')+'><option value="">'+(parties.length?'Выберите исполнителя':'Заполнить при подписании')+'</option>'+parties.map(m=>'<option value="'+m.id+'" '+(m.id===defaultId?'selected':'')+'>'+esc(m.name)+'</option>').join('')+'</select>';
 show(docTitles[index],field('Исполнитель',picker)+field('Адрес объекта',input('address','maxlength="220" value="'+esc(p.address||'')+'" placeholder="Улица, дом, квартира"'))+'<p class="muted" id="doc-total"></p>',async f=>{
  const id=f.get('contractor'),jobs=contractJobs(p,id);
  const blob=await makeWordDocument(index,p,id,jobs,f.get('address').trim());
  p.address=f.get('address').trim();
  const link=document.createElement('a');link.download=docTitles[index]+'.docx';link.href=URL.createObjectURL(blob);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);finish('Документ Word сформирован');
 },'Скачать DOCX');
 const pickerEl=dialog.querySelector('[name=contractor]');
 pickerEl.onchange=()=>{const jobs=contractJobs(p,pickerEl.value),total=priceFromOffers(p,pickerEl.value,jobs);
 dialog.querySelector('#doc-total').textContent=total?'По КП: '+money(total.cents)+' · работ: '+jobs.length:'При отсутствии КП на весь выбранный объём сумму можно заполнить в Word.';};
 pickerEl.onchange();
}
async function makeWordDocument(index,p,id,jobs,address){
 const {Document,Packer,Paragraph,TextRun,HeadingLevel}=await import('./vendor/word.js');
 const blank='________________________', maker=id?who(id):null;
 const client=p.customer||state.customer||(state.user.role==='Заказчик'?state.user:null);
 const cl=client?readPassport('Заказчик',client.id):{},sp=maker?readPassport('Мастер',maker.id):{};
 const cname=cl.fullName||(client?.name==='Демо-профиль'?'':client?.name)||blank,sname=sp.fullName||maker?.name||blank;
 const head=text=>new Paragraph({text,heading:HeadingLevel.HEADING_2,keepNext:true,spacing:{before:150,after:55}});
 const para=text=>new Paragraph({children:[new TextRun(text)],spacing:{after:65}});
 const total=priceFromOffers(p,id,jobs);
 const fields=[new Paragraph({text:docTitles[index],heading:HeadingLevel.TITLE}),para('г. '+p.city+'     «____» ______________ 20____ г.'),para('Заказчик — '+cname+'. Исполнитель — '+sname+'.')];
 if(index===0)fields.push(para('Исполнитель обязуется выполнить перечисленные ниже работы на объекте, а заказчик — принять результат и оплатить работы на согласованных условиях.'));
 fields.push(head('Объект и состав работ'),para(p.name+'. '+p.type+', '+p.area+' м². Адрес: '+p.city+', '+(address||blank)+'.'));
 for(const j of jobs)fields.push(para('• '+jobLabel(j)+(j.date?' — '+j.date.split('-').reverse().join('.'):'')+'.'));
 if(p.notes)fields.push(para('Сведения об объекте: '+p.notes));
 if(index===0)fields.push(head('Цена, сроки и приёмка'),para('Цена договора: '+(total?money(total.cents):blank+' руб.')+'.'+(total?' Основание: КП '+total.refs.join(', ')+'.':'')),
 para('Начало работ: '+blank+'. Окончание: '+blank+'.'),para('Порядок оплаты и предоставления материалов: '+blank+'.'),para('По завершении стороны оформляют акт приёмки. Согласованные изменения объёма, цены и сроков фиксируются письменно.'));
 if(index===1)fields.push(para('Стоимость предъявленных к приёмке работ: '+(total?money(total.cents):blank+' руб.')+'.'),para('Замечания заказчика и сроки их устранения: '+blank+'.'));
 if(index===2)fields.push(para('Требования к материалам и результату работ: '+blank+'.'));
 fields.push(head('Реквизиты и подписи сторон'));
 for(const [role,name,details] of [['Заказчик',cname,cl],['Исполнитель',sname,sp]]){
  const issued=details.issueDate?.split('-').reverse().join('.');
  fields.push(new Paragraph({keepLines:true,children:[new TextRun({text:role+' — '+name,bold:true}),new TextRun({break:1,text:'Паспорт: '+(details.series||'____')+' '+(details.number||'______')+', выдан '+(details.issuedBy||blank)+', '+(issued||'__.__.____')+', код '+(details.unit||'___-___')+'.'}),new TextRun({break:1,text:'Адрес регистрации: '+(details.residence||blank)+'.'}),new TextRun({break:1,text:'Подпись ____________________'} )],spacing:{after:120}}));
 }
 const doc=new Document({creator:'План ремонта',title:docTitles[index],styles:{default:{document:{run:{font:'Times New Roman',size:24},paragraph:{spacing:{line:260}}},title:{run:{font:'Times New Roman',size:36,bold:true,color:'202020'}},heading2:{run:{font:'Times New Roman',size:28,bold:true,color:'202020'}}}},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1000,bottom:1000,left:1180,right:1000}}},children:fields}]});
 return Packer.toBlob(doc);
}
