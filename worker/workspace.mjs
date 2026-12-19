const send = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
function demand(test, status, error) {
  if (!test) throw Object.assign(new Error(error), { status })
}
const moneyByTier = ['500.00', '1490.00', '2900.00']
async function hashBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('')
}
const accountTag = user => hashBytes(new TextEncoder().encode(user))
async function webshop(env, method, path, order, body) {
  const headers = {
    Authorization: 'Basic ' + btoa(env.YOOKASSA_SHOP_ID + ':' + env.YOOKASSA_SECRET_KEY),
    'Content-Type': 'application/json',
  }
  if (order) headers['Idempotence-Key'] = order
  const response = await fetch('https://api.yookassa.ru/v3/payments' + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  demand(response.ok, 502, 'Платёжный сервис не подтвердил операцию. Попробуйте позже.')
  return response.json()
}
// The token is a capability: never store the raw token. A recipient is bound on the first explicit read.
const procurementUnits = new Set(['кг','г','л','м³','м²','м','шт.','компл.'])
function procurementPayload(value) {
  demand(Array.isArray(value) && value.length>0 && value.length<=100,400,'Запрос должен содержать от 1 до 100 позиций.')
  const seen=new Set()
  return value.map(row=>{
    demand(row && typeof row==='object' && !Array.isArray(row) &&
      typeof row.name==='string' && row.name.trim().length>0 && row.name.trim().length<=80 &&
      procurementUnits.has(row.unit) && Number.isFinite(row.pack) && row.pack>0 && row.pack<=1e8 &&
      Number.isSafeInteger(row.packs) && row.packs>0 && row.packs<=1e8 &&
      row.pack*row.packs<=1e12,400,'Проверьте материал, единицу и количество.')
    const {unit,pack,packs}=row,name=row.name.trim(),key=JSON.stringify([name,unit,pack])
    demand(!seen.has(key),400,'Объедините одинаковые позиции.')
    seen.add(key)
    return {name,unit,pack,packs}
  })
}
async function procurementToken(token) {
  demand(typeof token==='string' && /^[a-f0-9]{64}$/.test(token),400,'Некорректная ссылка.')
  return accountTag(token)
}
function procurementLabel(value,max) {
  // Older clients and existing links may not have display names.
  if(value==null)return null
  demand(typeof value==='string' && value.trim().length>0 && value.trim().length<=max && !/[\x00-\x1f\x7f]/.test(value),400,'Проверьте название объекта или ревизии.')
  return value.trim()
}
function procurementReference(value) {
  demand(typeof value==='string' && /^[a-zA-Z0-9_-]{1,120}$/.test(value),400,'Некорректная ревизия.')
  return value
}
export async function workspace(request, env) {
  try {
    const url = new URL(request.url),
      path = url.pathname.slice('/api/work/'.length),
      user = request.headers.get('oai-authenticated-user-id')
    demand(user, 401, 'Войдите в аккаунт.')
    const owner = await accountTag(user),
      sql = (s, ...a) => env.DB.prepare(s).bind(...a),
      get = (s, ...a) => sql(s, ...a).first(),
      list = async (s, ...a) => (await sql(s, ...a).all()).results
    const subscription = () =>
      get('SELECT tier,until FROM subscriptions WHERE owner=? AND until>CURRENT_TIMESTAMP', user)
    const billing = Boolean(
      env.YOOKASSA_SHOP_ID &&
      env.YOOKASSA_SECRET_KEY &&
      ['external', 'yookassa'].includes(env.YOOKASSA_RECEIPT_MODE) &&
      (env.YOOKASSA_RECEIPT_MODE !== 'yookassa' || /^([1-9]|1[0-2])$/.test(env.YOOKASSA_VAT_CODE || '')),
    )
    const rid = url.searchParams.get('request'),
      id = url.searchParams.get('id')
    const access = async (requestId, publicPeer) => {
      const r = await get(
        'SELECT r.*,o.maker AS selected FROM board_requests r LEFT JOIN board_offers o ON o.id=r.chosen WHERE r.id=?',
        requestId,
      )
      demand(r, 404, 'Заявка отсутствует.')
      const peer =
        r.owner === user
          ? publicPeer
            ? (await get('SELECT account FROM board_profiles WHERE public_id=?', publicPeer))?.account
            : r.selected
          : user
      const permitted =
        peer &&
        (await get(
          "SELECT p.account FROM board_profiles p WHERE p.account=? AND (p.account=? OR (?='open' AND p.city=? AND ? IN (SELECT value FROM json_each(p.skills)) AND (?=0 OR EXISTS(SELECT 1 FROM invitations WHERE request_id=? AND maker=p.account))))",
          peer,
          r.selected,
          r.status,
          r.city,
          r.trade,
          r.private,
          r.id,
        ))
      demand((r.owner === user || peer === user) && permitted, 403, 'Доступ к заявке ограничен.')
      return { r, peer }
    }
    if (request.method === 'GET') {
      if (path === 'procurement-list') {
        return send({owner,shares:await list('SELECT id,project,revision,project_name,revision_title,created,expires,recipient IS NOT NULL AS claimed FROM procurement_shares WHERE owner=? AND revoked=0 AND expires>CURRENT_TIMESTAMP ORDER BY created DESC,id',user)})
      }
      if (path === 'index')
        return send({
          owner,
          records: await list('SELECT id,version,blob IS NULL AS deleted FROM workspace_records WHERE owner=?', user),
          subscription: await subscription(),
          billing,
          pending:
            (
              await get(
                `SELECT id FROM purchases WHERE owner=? AND provider IS NOT NULL AND applied=0 AND created>datetime(\'now\',\'-7 days\') ORDER BY created DESC LIMIT 1`,
                user,
              )
            )?.id || null,
        })
      if (path === 'record') {
        const rec = await get('SELECT version,blob FROM workspace_records WHERE owner=? AND id=?', user, id)
        demand(rec?.blob, 404, 'Запись отсутствует.')
        const file = await env.BUCKET.get(rec.blob)
        demand(file, 503, 'Файл временно недоступен.')
        return send({ version: rec.version, data: JSON.parse(new TextDecoder().decode(await file.arrayBuffer())) })
      }
      if (path === 'directory') {
        // Настоящий рейтинг мастера — из принятых заказчиком работ (board_reviews).
        // Тексты отзывов уходят с рейтингом: их читают в карточке исполнителя, аккаунт заказчика не раскрывается.
        const data = await list(
          "SELECT p.public_id,p.name,p.skills,p.city,c.details,(SELECT ROUND(AVG(rating),1) FROM board_reviews WHERE master=p.account) AS rating,(SELECT COUNT(*) FROM board_reviews WHERE master=p.account) AS reviews,(SELECT json_group_array(json_object('rating',v.rating,'text',v.text,'date',substr(v.created,1,10),'title',q.title)) FROM board_reviews v JOIN board_requests q ON q.id=v.request_id WHERE v.master=p.account) AS reviews_json FROM board_profiles p LEFT JOIN professional_cards c ON c.owner=p.account WHERE p.city=? AND p.account<>? ORDER BY p.name",
          url.searchParams.get('city') || '',
          user,
        )
        return send(
          data.map(({ details, reviews_json, ...p }) => ({
            ...p,
            skills: JSON.parse(p.skills),
            ...JSON.parse(details || '{}'),
            reviewsList: JSON.parse(reviews_json || '[]'),
          })),
        )
      }
      if (path === 'portrait') {
        const card = await get(
          'SELECT c.album FROM professional_cards c JOIN board_profiles p ON p.account=c.owner WHERE p.public_id=?',
          id,
        )
        demand(card, 404, 'Фото отсутствует.')
        const n = url.searchParams.get('n') || '0'
        demand(/^\d{1,3}$/.test(n), 400, 'Проверьте изображение.')
        const blob = await env.BUCKET.get(card.album)
        demand(blob, 404, 'Фото отсутствует.')
        const data = JSON.parse(new TextDecoder().decode(await blob.arrayBuffer()))[Number(n)]
        demand(data, 404, 'Фото отсутствует.')
        return new Response(
          Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0)),
          {
            headers: {
              'Content-Type': 'image/jpeg',
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          },
        )
      }
      if (path === 'plan' || path === 'plan-album') {
        const { r } = await access(rid)
        demand(r.owner === user || r.selected === user, 403, 'План доступен назначенному мастеру.')
        const versions = await list(`SELECT blob,revision_title,1 AS current,0 AS id,shared_offer,access_version FROM request_plans WHERE request_id=?
          UNION ALL SELECT blob,revision_title,0 AS current,id,NULL,NULL FROM request_plan_history WHERE request_id=?
          ORDER BY current DESC,id DESC`,rid,rid)
        const current = versions[0]
        const shared = Boolean(current && r.chosen && current.shared_offer === r.chosen)
        demand(!current || r.owner === user || shared,403,'Заказчик закрыл доступ к плану и альбомам.')
        const revision = url.searchParams.get('revision')
        const rec = revision ? versions.find(row => row.blob === 'plans/' + revision) : versions[0]
        if (revision && !rec) return send({error:'Версия плана не найдена.'},404)
        if (!rec) return path === 'plan' ? send({ available: false }) : send({error:'Альбом отсутствует.'},404)
        if(path==='plan-album'){
          const pdf=await env.BUCKET.get(rec.blob+'.pdf')
          demand(pdf,404,'К плану не приложен PDF-альбом.')
          return new Response(pdf.body || await pdf.arrayBuffer(),{headers:{
            'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="album.pdf"',
            'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
          }})
        }
        const file = await env.BUCKET.get(rec.blob)
        demand(file, 404, 'Файл отсутствует.')
        const content = new TextDecoder().decode(await file.arrayBuffer())
        const sheet = content.startsWith('{') ? JSON.parse(content) : { data: content }
        const history = versions.map((row,i) => ({
          key:row.blob.split('/').pop(), title:row.revision_title, number:versions.length-i,
        }))
        return send({ available: true, ...sheet, revisionKey: rec.blob.split('/').pop(), history,
          planAccess: r.owner === user ? {shared, version:current.access_version} : undefined,
          canUpdate: r.owner === user && shared && r.status === 'accepted' && Boolean(rec.current) })
      }
      if (path === 'attachment') {
        const f = await get(
          `SELECT f.*,r.owner AS customer FROM message_files f JOIN board_requests r ON r.id=f.request_id JOIN board_events e ON e.request_id=f.request_id AND e.peer=f.peer AND EXISTS(SELECT 1 FROM json_each(e.extra,'$.files') WHERE json_extract(value,'$.id')=f.id) WHERE f.id=?`,
          id,
        )
        demand(f && (f.customer === user || f.peer === user), 404, 'Файл недоступен.')
        const blob = await env.BUCKET.get('attachments/' + f.id)
        demand(blob, 404, 'Файл недоступен.')
        const inline = url.searchParams.get('preview') === '1' && ['image/jpeg', 'image/png'].includes(f.mime)
        return new Response(await blob.arrayBuffer(), {
          headers: {
            'Content-Type': f.mime,
            'Content-Disposition':
              (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(f.name),
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      }
      return send({ error: 'Страница отсутствует' }, 404)
    }
    demand(request.method === 'POST' && request.headers.get('Origin') === url.origin, 403, 'Недопустимый источник.')
    if (request.headers.has('X-Workspace') && request.headers.get('X-Workspace') !== owner)
      return send({ error: 'Аккаунт изменился. Обновите страницу.' }, 403)
    if (path === 'upload') {
      const { peer } = await access(rid, url.searchParams.get('peer'))
      const uploadKey = url.searchParams.get('uploadKey')
      demand(uploadKey === null || /^[a-f0-9]{32}-[0-5]$/.test(uploadKey), 400, 'Откройте форму замечания заново.')
      const name = (url.searchParams.get('name') || 'Файл').slice(0, 160)
      const bytes = new Uint8Array(await request.arrayBuffer())
      demand(bytes.length > 0 && bytes.length <= 5 * 1024 * 1024, 400, 'Один файл может занимать до 5 МБ.')
      const sig = Array.from(bytes.slice(0, 8)).join(','),
        mime = sig.startsWith('255,216,255,')
          ? 'image/jpeg'
          : sig === '137,80,78,71,13,10,26,10'
            ? 'image/png'
            : sig.startsWith('37,80,68,70,45,')
              ? 'application/pdf'
              : null
      demand(mime, 400, 'Прикрепите PDF, PNG или JPEG.')
      const key = uploadKey ? await accountTag(JSON.stringify(['attachment', user, rid, peer, uploadKey, name, await hashBytes(bytes)]))
        : crypto.randomUUID()
      const blobPath = 'attachments/' + key
      if (!uploadKey) await env.BUCKET.put(blobPath, bytes)
      try {
        const saved = await sql(
          'INSERT INTO message_files(id,owner,request_id,peer,name,mime) VALUES(?,?,?,?,?,?)' +
            (uploadKey ? ' ON CONFLICT(id) DO NOTHING' : ''),
          key,
          user,
          rid,
          peer,
          name,
          mime,
        ).run()
        // A retry can recover a reserved file if storage failed after the database write.
        if (uploadKey && (saved.meta.changes || !await env.BUCKET.get(blobPath))) await env.BUCKET.put(blobPath, bytes)
      } catch (error) {
        if (!uploadKey) await env.BUCKET.delete(blobPath)
        if (error.message.includes('discussion-file-limit')) return send({ error: 'До 120 файлов в сутки.' }, 429)
        throw error
      }
      return send({ id: key, name })
    }
    let b, album
    const type=request.headers.get('Content-Type')||''
    if(path==='plan' && type.startsWith('multipart/form-data')){
      demand(Number(request.headers.get('Content-Length')||0)<=38e6,413,'Слишком большой комплект.')
      const form=await request.formData()
      b={request:form.get('request'),previousRevision:form.get('previousRevision'),data:form.get('data'),revisionTitle:form.get('revisionTitle'),fixtureLegend:form.get('fixtureLegend')}
      album=form.get('album')
      demand(album && typeof album.arrayBuffer==='function' && album.size>5 && album.size<=32*1024*1024,400,'Выберите PDF-альбом до 32 МиБ.')
    }else{
      demand(type.startsWith('application/json'),415,'Ожидается JSON.')
      const raw=await request.text()
      demand(raw.length <= (path === 'record' || path === 'card' ? 8e6 : path === 'plan' ? 4e6 : 32000),413,'Слишком большой файл.')
      try { b=JSON.parse(raw) } catch {}
    }
    demand(b && typeof b === 'object', 400, 'Проверьте данные.')
    if (path === 'procurement-create') {
      demand(request.headers.get('X-Workspace')===owner,403,'Проверьте аккаунт.')
      const id=await procurementToken(b.token), project=procurementReference(b.project), revision=procurementReference(b.revision)
      const spec=JSON.stringify(procurementPayload(b.rows))
      const projectName=procurementLabel(b.projectName,95), revisionTitle=procurementLabel(b.revisionTitle,250)
      // At most 20 new links per UTC day. The quota and unique token insert are a single SQL statement.
      const inserted=await sql(`INSERT INTO procurement_shares(id,owner,project,revision,spec,project_name,revision_title,expires)
        SELECT ?,?,?,?,?,?,?,datetime('now','+7 days') WHERE
        (SELECT count(*) FROM procurement_shares WHERE owner=? AND created>=date('now'))<20
        ON CONFLICT(id) DO NOTHING RETURNING id`,id,user,project,revision,spec,projectName,revisionTitle,user).first()
      if(!inserted){
        const previous=await get('SELECT owner,project,revision,spec,project_name,revision_title,revoked,expires>CURRENT_TIMESTAMP AS active FROM procurement_shares WHERE id=?',id)
        if(!previous)throw Object.assign(new Error('До 20 новых ссылок в сутки.'),{status:429})
        demand(previous.owner===user && previous.project===project && previous.revision===revision &&
          previous.spec===spec && previous.project_name===projectName && previous.revision_title===revisionTitle && !previous.revoked && previous.active,409,'Создайте новую ссылку.')
      }
      return send({id})
    }
    if (path === 'procurement-read') {
      const id=await procurementToken(b.token)
      // An owner preview must not consume the recipient slot.
      const own=await get('SELECT spec,expires FROM procurement_shares WHERE id=? AND owner=? AND revoked=0 AND expires>CURRENT_TIMESTAMP',id,user)
      const item=own||await sql(`UPDATE procurement_shares SET recipient=?
        WHERE id=? AND revoked=0 AND expires>CURRENT_TIMESTAMP AND (recipient IS NULL OR recipient=?)
        RETURNING spec,expires`,user,id,user).first()
      demand(item,404,'Ссылка недоступна, истекла или уже закреплена за другим аккаунтом.')
      return send({rows:JSON.parse(item.spec),expires:item.expires})
    }
    if (path === 'procurement-revoke') {
      demand(request.headers.get('X-Workspace')===owner,403,'Проверьте аккаунт.')
      demand(typeof b.id==='string' && /^[a-f0-9]{64}$/.test(b.id),400,'Некорректная ссылка.')
      const result=await sql('UPDATE procurement_shares SET revoked=1 WHERE id=? AND owner=? RETURNING id',b.id,user).first()
      demand(result,404,'Ссылка отсутствует.')
      return send({ok:true})
    }
    if (path === 'card') {
      const profile = await get('SELECT public_id,skills FROM board_profiles WHERE account=?', user)
      demand(profile, 403, 'Сначала сохраните специализации.')
      const validDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
      demand(
        Array.isArray(b.periods) &&
          b.periods.every(
            (p) => ['busy', 'free'].includes(p.kind) && validDate(p.start) && validDate(p.end) && p.start <= p.end,
          ),
        400,
        'Проверьте периоды.',
      )
      const images = [],
        urlFor = (f) => {
          if (!f) return null
          demand(
            typeof f.data === 'string' && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(f.data),
            400,
            'Проверьте формат фотографии.',
          )
          const n = images.push(f.data) - 1
          return {
            name: String(f.name || 'Фото').slice(0, 100),
            data: '/api/work/portrait?id=' + encodeURIComponent(profile.public_id) + '&n=' + n,
          }
        }
      const details = {
        available: validDate(b.available) ? b.available : null,
        periods: b.periods,
        photo: urlFor(b.photo),
        portfolio: (b.portfolio || []).map((f) => ({
          ...urlFor(f),
          trade: JSON.parse(profile.skills).includes(f.trade) ? f.trade : null,
        })),
      }
      const album = 'albums/' + crypto.randomUUID()
      await env.BUCKET.put(album, JSON.stringify(images))
      const old = await get('SELECT album FROM professional_cards WHERE owner=?', user)
      await sql(
        'INSERT INTO professional_cards(owner,details,album) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET details=excluded.details,album=excluded.album',
        user,
        JSON.stringify(details),
        album,
      ).run()
      if (old) await env.BUCKET.delete(old.album)
      return send({ ok: true })
    }
    if (path === 'record') {
      demand(request.headers.get('X-Workspace') === owner, 403, 'Проверьте аккаунт.')
      demand(
        /^(profile|p:[a-zA-Z0-9_-]{1,80})$/.test(b.id) && Number.isSafeInteger(b.version) && b.version >= 0,
        400,
        'Проверьте версию.',
      )
      if (b.data !== null) {
        if (b.id === 'profile') demand(b.data.user && Array.isArray(b.data.providers), 400, 'Некорректный профиль.')
        else
          demand(
            b.data?.id === b.id.slice(2) && typeof b.data.name === 'string' && Array.isArray(b.data.jobs),
            400,
            'Некорректный проект.',
          )
      }
      const last = await get('SELECT version,blob FROM workspace_records WHERE owner=? AND id=?', user, b.id)
      demand((last?.version || 0) === b.version, 409, 'Есть изменения с другого устройства.')
      const blob = b.data === null ? null : 'records/' + crypto.randomUUID()
      if (blob) await env.BUCKET.put(blob, JSON.stringify(b.data))
      const result = last
        ? await sql(
            'UPDATE workspace_records SET version=version+1,blob=? WHERE owner=? AND id=? AND version=?',
            blob,
            user,
            b.id,
            b.version,
          ).run()
        : await sql(
            'INSERT OR IGNORE INTO workspace_records(owner,id,version,blob) VALUES(?,?,1,?)',
            user,
            b.id,
            blob,
          ).run()
      if (!result.meta.changes) {
        if (blob) await env.BUCKET.delete(blob)
        return send({ error: 'Есть изменения с другого устройства.' }, 409)
      }
      if (last?.blob) await env.BUCKET.delete(last.blob)
      return send({ version: b.version + 1 })
    }
    if (path === 'plan-access') {
      const { r } = await access(b.request)
      demand(r.owner === user && r.chosen,403,'Доступ к плану меняет заказчик.')
      demand(typeof b.shared === 'boolean' && Number.isSafeInteger(b.version) && typeof b.revisionKey === 'string',
        400,'Откройте план и повторите действие.')
      const result = await sql(`UPDATE request_plans SET shared_offer=?,access_version=access_version+1
        WHERE request_id=? AND access_version=? AND blob=? AND
          EXISTS (SELECT 1 FROM board_requests WHERE id=? AND owner=? AND chosen=?)`,
        b.shared ? r.chosen : null,r.id,b.version,'plans/'+b.revisionKey,r.id,user,r.chosen).run()
      demand(result.meta.changes,409,'План или доступ изменились. Откройте план заново.')
      return send({ok:true})
    }
    if (path === 'plan') {
      const { r } = await access(b.request)
      demand(r.owner === user && r.selected && r.status === 'accepted', 403, 'План передаёт заказчик во время выполнения работы.')
      demand(
        typeof b.data === 'string' && b.data.length<=4e6 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(b.data),
        400,
        'Выберите страницу плана.',
      )
      const key = 'plans/' + crypto.randomUUID()
      const title = typeof b.revisionTitle === 'string' ? b.revisionTitle.trim().slice(0, 250) : ''
      const fixtureLegend=b.fixtureLegend??''
      demand(typeof fixtureLegend==='string' && fixtureLegend.length<=2500000,400,'Проверьте список обозначений.')
      if(album){
        demand(await album.slice(0,5).text()==='%PDF-',400,'Выберите документ PDF.')
        await env.BUCKET.put(key+'.pdf',await album.arrayBuffer())
      }
      try{
        const albumName=album ? String(album.name || 'Альбом.pdf').slice(0,160) : ''
        await env.BUCKET.put(key, title||album||fixtureLegend ? JSON.stringify({ data:b.data, revisionTitle:title, fixtureLegend, hasAlbum:Boolean(album), albumName }) : b.data)
        // The trigger archives the previous pointer in the same statement as the conditional update.
        const res = b.previousRevision
          ? await sql(`UPDATE request_plans SET blob=?,revision_title=? WHERE request_id=? AND blob=? AND shared_offer=?
              AND EXISTS (SELECT 1 FROM board_requests WHERE id=? AND status='accepted' AND chosen=?)`,
              key,title,r.id,'plans/'+b.previousRevision,r.chosen,r.id,r.chosen).run()
          : await sql(`INSERT OR IGNORE INTO request_plans(request_id,blob,revision_title,shared_offer)
              SELECT id,?,?,chosen FROM board_requests WHERE id=? AND status='accepted' AND chosen=?`,key,title,r.id,r.chosen).run()
        demand(res.meta.changes,409,'План или заявка изменились. Откройте текущую версию перед повторной передачей.')
      }catch(error){
        await env.BUCKET.delete(key)
        if(album)await env.BUCKET.delete(key+'.pdf')
        throw error
      }
      return send({ ok: true })
    }
    if (path === 'checkout' || path === 'verify') {
      demand(billing, 503, 'Приём оплаты ещё не подключён.')
      if (path === 'checkout') {
        demand(
          Number.isInteger(b.tier) && b.tier >= 0 && b.tier <= 2 && /^[a-f0-9-]{36}$/.test(b.order),
          400,
          'Выберите тариф.',
        )
        await sql('INSERT OR IGNORE INTO purchases(id,owner,tier) VALUES(?,?,?)', b.order, user, b.tier).run()
        const order = await get('SELECT * FROM purchases WHERE id=? AND owner=? AND tier=?', b.order, user, b.tier)
        demand(order && !order.applied, 409, 'Платёж уже обработан.')
        const amount = { value: moneyByTier[b.tier], currency: 'RUB' },
          description = 'План ремонта · ' + ['Обычный', 'Стандарт', 'Премиум'][b.tier] + ' · 30 дней'
        const payload = {
          amount,
          capture: true,
          description,
          metadata: { order: b.order },
          confirmation: { type: 'redirect', return_url: url.origin + '/workspace?payment=' + b.order },
        }
        if (env.YOOKASSA_RECEIPT_MODE === 'yookassa') {
          const email = request.headers.get('oai-authenticated-user-email') || b.email
          demand(typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, 'Укажите email для чека.')
          payload.receipt = {
            customer: { email },
            items: [
              {
                description,
                quantity: '1.00',
                amount,
                vat_code: Number(env.YOOKASSA_VAT_CODE),
                payment_mode: 'full_payment',
                payment_subject: 'service',
              },
            ],
          }
        }
        const pay = order.provider
          ? await webshop(env, 'GET', '/' + order.provider)
          : await webshop(env, 'POST', '', b.order, payload)
        await sql('UPDATE purchases SET provider=? WHERE id=?', pay.id, b.order).run()
        demand(pay.confirmation?.confirmation_url, 409, 'Проверьте статус уже начатого платежа.')
        return send({ url: pay.confirmation.confirmation_url })
      }
      const order = await get('SELECT * FROM purchases WHERE owner=? AND id=?', user, b.order)
      demand(order?.provider, 404, 'Платёж отсутствует.')
      const pay = await webshop(env, 'GET', '/' + order.provider)
      if (pay.paid && pay.status === 'succeeded') {
        demand(
          pay.id === order.provider &&
            pay.amount?.currency === 'RUB' &&
            pay.amount.value === moneyByTier[order.tier] &&
            pay.metadata?.order === order.id,
          409,
          'Данные платежа расходятся.',
        )
        await sql('UPDATE purchases SET applied=1 WHERE id=? AND applied=0', order.id).run()
      }
      return send({ status: pay.status, subscription: await subscription() })
    }
    return send({ error: 'Страница отсутствует' }, 404)
  } catch (e) {
    if (!e.status) console.error('workspace operation failed', e.message)
    return send({ error: e.status ? e.message : 'Сервис временно недоступен.' }, e.status || 503)
  }
}
