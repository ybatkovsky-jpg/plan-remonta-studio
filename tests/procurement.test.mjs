import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/board.mjs'
import { fakeD1, ORIGIN } from './helpers.mjs'
const token='a'.repeat(64), other='b'.repeat(64)
const rows=[{name:'Смесь',unit:'кг',pack:25,packs:2,price:999,room:'секрет'}]
function setup(){
  const env={DB:fakeD1()}
  const invoke=(path,user,body,tag,origin=ORIGIN)=>worker.fetch(new Request(ORIGIN+'/api/work/procurement-'+path,{
    ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
    headers:{...(user?{'oai-authenticated-user-id':user}:{}),Origin:origin,'Content-Type':'application/json',...(tag?{'X-Workspace':tag}:{})}
  }),env)
  const owner=async user=>(await (await invoke('list',user)).json()).owner
  const payload={token,project:'p1',revision:'r1',rows}
  return {env,invoke,owner,payload}
}
test('закупочная ссылка: авторизация, неизменяемая спецификация, привязка получателя и отзыв',async()=>{
  const {env,invoke,owner,payload}=setup(), tag=await owner('customer'), outsider=await owner('other')
  assert.equal((await invoke('create',null,payload,tag)).status,401)
  assert.equal((await invoke('create','customer',payload)).status,403)
  assert.equal((await invoke('create','customer',payload,tag,'https://evil.example')).status,403)
  const create=await invoke('create','customer',payload,tag)
  assert.equal(create.status,200)
  const {id}=await create.json()
  assert.match(id,/^[a-f0-9]{64}$/);assert.notEqual(id,token)
  const stored=await env.DB.prepare('SELECT * FROM procurement_shares').first()
  assert.equal(stored.recipient,null)
  assert.doesNotMatch(stored.spec,/price|room|секрет|999/)
  assert.equal((await invoke('create','customer',payload,tag)).status,200)
  assert.equal((await invoke('create','customer',{...payload,rows:[{...rows[0],packs:3}]},tag)).status,409)
  assert.equal((await invoke('create','other',payload,outsider)).status,409)
  assert.equal((await invoke('read',null,{token})).status,401)
  assert.equal((await invoke('read','customer',{token})).status,200)
  assert.equal((await env.DB.prepare('SELECT recipient FROM procurement_shares').first()).recipient,null)
  const a=await Promise.all([invoke('read','supplier-a',{token}),invoke('read','supplier-b',{token})])
  assert.deepEqual(a.map(r=>r.status).sort(),[200,404])
  const winner=a[0].status===200?'supplier-a':'supplier-b'
  const result=await (await invoke('read',winner,{token})).json()
  assert.deepEqual(result.rows,[{name:'Смесь',unit:'кг',pack:25,packs:2}])
  assert.deepEqual((await (await invoke('list',winner)).json()).shares,[])
  const list=await (await invoke('list','customer')).json()
  assert.equal(list.shares[0].claimed,1)
  assert.equal(Object.hasOwn(list.shares[0],'recipient'),false)
  assert.equal((await invoke('revoke','other',{id},outsider)).status,404)
  assert.equal((await invoke('revoke','customer',{id},tag)).status,200)
  assert.equal((await invoke('read',winner,{token})).status,404)
  assert.equal((await invoke('read','customer',{token})).status,404)
  assert.equal((await invoke('create','customer',payload,tag)).status,409)
})
test('некорректные данные, истечение срока и лимит выдачи',async()=>{
  const {env,invoke,owner,payload}=setup(), tag=await owner('customer')
  for(const invalid of [[],[{...rows[0],unit:'x'}],[{...rows[0],packs:0}],[{...rows[0],pack:-1}], [rows[0],rows[0]]])
    assert.equal((await invoke('create','customer',{...payload,rows:invalid},tag)).status,400)
  assert.equal((await invoke('create','customer',{...payload,token:'bad'},tag)).status,400)
  assert.equal((await invoke('create','customer',{...payload,token:other},tag)).status,200)
  await env.DB.prepare("UPDATE procurement_shares SET expires=datetime('now','-1 day')").run()
  assert.equal((await invoke('read','supplier',{token:other})).status,404)
  for(let i=0;i<19;i++)assert.equal((await invoke('create','customer',{...payload,token:i.toString(16).padStart(64,'0')},tag)).status,200)
  assert.equal((await invoke('create','customer',payload,tag)).status,429)
  assert.equal((await invoke('create','customer',{...payload,token:'0'.repeat(64)},tag)).status,200)
})

test('названия объекта и ревизии доступны только владельцу; прежние ссылки остаются действующими',async()=>{
  const {invoke,owner,payload}=setup(),tag=await owner('customer')
  const named={...payload,projectName:'Квартира на Лесной',revisionTitle:'Ревизия 2 · Чистовая'}
  assert.equal((await invoke('create','customer',named,tag)).status,200)
  assert.equal((await invoke('create','customer',named,tag)).status,200)
  assert.equal((await invoke('create','customer',{...named,revisionTitle:'Другая'},tag)).status,409)
  assert.equal((await invoke('create','customer',{...named,token:other,projectName:' '},tag)).status,400)
  assert.equal((await invoke('create','customer',{...named,token:other,revisionTitle:'x'.repeat(251)},tag)).status,400)
  assert.equal((await invoke('create','customer',{...payload,token:other},tag)).status,200)
  const {shares}=await (await invoke('list','customer')).json()
  const current=shares.find(row=>row.project_name==='Квартира на Лесной')
  assert.equal(current.revision_title,'Ревизия 2 · Чистовая')
  assert.ok(shares.some(row=>row.project_name===null && row.revision_title===null))
  const supplier=await (await invoke('read','supplier',{token})).json()
  assert.deepEqual(Object.keys(supplier).sort(),['expires','rows'])
  assert.deepEqual((await (await invoke('list','supplier')).json()).shares,[])
  assert.equal((await invoke('revoke','customer',{id:current.id},tag)).status,200)
  assert.equal((await invoke('read','supplier',{token})).status,404)
  assert.equal((await invoke('read','another',{token:other})).status,200)
})
