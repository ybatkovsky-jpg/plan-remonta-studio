// The secret is kept in the URL fragment (not sent in HTTP URLs or referrers).
(() => {
  const el=id=>document.getElementById('procurement-'+id)
  const status=el('status'), content=el('content'), open=el('open'), signin=el('signin')
  const validToken=value=>/^[a-f0-9]{64}$/.test(value||'')
  let token='', generation=0
  // Only restore after an explicit sign-in attempt in the same tab.
  try{
    if(!location.hash && sessionStorage.getItem('procurement-signin-pending')==='yes'){
      const saved=sessionStorage.getItem('procurement-token')
      if(validToken(saved)){
        history.replaceState(null,'','#'+saved)
      }
    }
    sessionStorage.removeItem('procurement-signin-pending');sessionStorage.removeItem('procurement-token')
  }catch{}
  const say=message=>{status.textContent=message}
  const text=(tag,value,parent=content)=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node}
  function button(label,fn,parent=content){
    const b=text('button',label,parent);b.type='button';b.className='button'
    const view=generation
    b.onclick=async()=>{b.disabled=true;try{await fn(view)}catch(error){if(view===generation)say(error.message)}finally{b.disabled=false}}
    return b
  }
  async function api(path,body,owner,view=generation){
    const response=await fetch('/api/work/procurement-'+path,{cache:'no-store',
      ...(body?{method:'POST',headers:{'Content-Type':'application/json',...(owner?{'X-Workspace':owner}:{})},body:JSON.stringify(body)}:{})})
    const data=await response.json()
    if(view!==generation)return null
    if(!response.ok){
      if(response.status===401)signin.hidden=false
      throw Error(data.error||'Запрос не выполнен.')
    }
    signin.hidden=true
    return data
  }
  signin.onclick=()=>{try{if(token){sessionStorage.setItem('procurement-token',token);sessionStorage.setItem('procurement-signin-pending','yes')}}catch{}}
  function table(headers,rows){
    const t=document.createElement('table');t.className='work-table'
    const head=t.createTHead().insertRow()
    for(const name of headers)text('th',name,head)
    const body=t.createTBody()
    for(const values of rows){const row=body.insertRow();for(const value of values)text('td',String(value),row)}
    content.append(t)
  }
  async function load(view){
    content.replaceChildren()
    if(token){
      const data=await api('read',{token},null,view)
      if(view!==generation)return
      const headers=['Материал','Ед.','В упаковке','Упаковок','К закупке']
      const rows=data.rows.map(r=>[r.name,r.unit,r.pack,r.packs,Number((r.pack*r.packs).toPrecision(12))])
      say('Спецификация доступна до '+data.expires+' UTC. Для ответа свяжитесь с отправителем.')
      table(headers,rows)
      button('Скачать XLSX',()=>downloadSheetWorkbook([{name:'Запрос поставщику',headers,rows}],'Запрос материалов'))
    }else{
      const data=await api('list',null,null,view)
      if(view!==generation)return
      say(data.shares.length?'Действующие ссылки. Отзыв закрывает дальнейший доступ, но не удаляет уже скачанные файлы.':'Действующих ссылок нет.')
      for(const row of data.shares){
        const section=text('section','')
        text('h2',row.project_name||'Объект '+row.project,section)
        text('p',row.revision_title||'Ревизия '+row.revision,section)
        text('p','Ссылка '+row.id.slice(0,12)+' · создана '+row.created+' UTC · '+(row.claimed?'Получатель закреплён':'Ещё не открыта')+' · до '+row.expires+' UTC',section)
        if(!row.project_name||!row.revision_title)text('p','Старая ссылка: название не сохранялось. Идентификаторы показаны для сверки.',section)
        button('Отозвать ссылку',async view=>{await api('revoke',{id:row.id},data.owner,view);if(view===generation)await load(view)},section)
      }
    }
  }
  function showCurrentLink(){
    generation++
    const fragment=location.hash.slice(1)
    token=validToken(fragment)?fragment:''
    content.replaceChildren()
    signin.hidden=true
    open.disabled=false
    open.hidden=Boolean(fragment && !token)
    el('title').textContent=token?'Спецификация для поставщика':'Мои ссылки поставщикам'
    open.textContent=token?'Открыть спецификацию и закрепить доступ':'Показать действующие ссылки'
    say(open.hidden?'Некорректная ссылка. Запросите новую у отправителя.':token?
      'Войдите под своим аккаунтом. При первом открытии ссылка закрепится за ним. Если после входа ссылка не восстановилась, откройте исходную ссылку ещё раз.':
      'Откройте список для управления ранее созданными ссылками.')
  }
  open.onclick=async()=>{
    const view=generation
    open.disabled=true
    try{await load(view)}catch(error){if(view===generation)say(error.message)}finally{if(view===generation)open.disabled=false}
  }
  window.addEventListener('hashchange',showCurrentLink)
  showCurrentLink()
})()
