import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const script=readFileSync(new URL('../dist/procurement.js',import.meta.url),'utf8')
function node(tag='div'){
  return {tag,children:[],textContent:'',hidden:false,disabled:false,
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=[...items]},
  }
}
function descendants(root){
  return [root,...root.children.flatMap(descendants)]
}
test('список ссылок выводит названия проекта и ревизии, различает ссылки и поддерживает старые записи',async()=>{
  const ids=['a'.repeat(64),'b'.repeat(64),'c'.repeat(64)]
  const common={project:'p1',revision:'r1',project_name:'Квартира <Лесная>',revision_title:'Ревизия 2 · Чистовая',
    created:'2026-12-17 01:00:00',expires:'2026-12-24 01:00:00',claimed:0}
  const shares=[{...common,id:ids[0]},{...common,id:ids[1],claimed:1},
    {...common,id:ids[2],project:'legacy-p',revision:'legacy-r',project_name:null,revision_title:null}]
  const elements=Object.fromEntries(['title','status','content','open','signin'].map(id=>['procurement-'+id,node()]))
  const calls=[]
  runInNewContext(script,{
    document:{getElementById:id=>elements[id],createElement:tag=>node(tag)},
    location:{hash:''},sessionStorage:{getItem:()=>null,removeItem(){},setItem(){}},
    fetch:async(path,init)=>{
      calls.push({path,init})
      if(path.endsWith('-revoke')){
        const id=JSON.parse(init.body).id
        shares.splice(shares.findIndex(row=>row.id===id),1)
      }
      return {ok:true,json:async()=>({owner:'owner-tag',shares})}
    }
  })
  await elements['procurement-open'].onclick()
  const content=elements['procurement-content']
  const all=descendants(content)
  assert.deepEqual(all.filter(n=>n.tag==='h2').map(n=>n.textContent),['Квартира <Лесная>','Квартира <Лесная>','Объект legacy-p'])
  assert.equal(all.filter(n=>n.textContent==='Ревизия 2 · Чистовая').length,2)
  assert.ok(all.some(n=>n.textContent==='Ревизия legacy-r'))
  assert.ok(all.some(n=>n.textContent.includes('Старая ссылка: название не сохранялось')))
  assert.ok(all.some(n=>n.textContent.includes('Ссылка '+ids[0].slice(0,12))))
  assert.ok(all.some(n=>n.textContent.includes('Ссылка '+ids[1].slice(0,12))))
  const second=content.children[1].children.find(n=>n.tag==='button')
  await second.onclick()
  assert.equal(JSON.parse(calls.find(c=>c.path.endsWith('-revoke')).init.body).id,ids[1])
  assert.equal(content.children.length,2)
  assert.ok(!descendants(content).some(n=>n.textContent.includes('Ссылка '+ids[1].slice(0,12))))
})
