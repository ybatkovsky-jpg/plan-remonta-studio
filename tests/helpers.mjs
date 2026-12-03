import assert from 'node:assert/strict'
import worker from '../worker/board.mjs'
import { applyMigrations, fakeD1, migrations, openBucket } from '../scripts/local/bindings.mjs'

export { applyMigrations, fakeD1, migrations, openBucket }
export const ORIGIN = 'https://remont.example'
export const CUSTOMER = 'account-customer'
export const MASTER = 'account-master'
export const STRANGER = 'account-stranger'
export const CITY = 'Владивосток'
export const SCREED = 0
export const LAMINATE = 1
export const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

export const requestData = (overrides = {}) => ({
  project: 'project-1',
  job: 'job-1',
  city: CITY,
  trade: LAMINATE,
  title: 'Ламинат в спальне',
  description: 'Уложить ламинат, 18 м²',
  site_label: 'Квартира · Владивосток',
  preferred: '',
  ...overrides,
})
export const profileData = (overrides = {}) => ({
  name: 'Алексей Орлов',
  city: CITY,
  skills: [LAMINATE, SCREED],
  ...overrides,
})
export const offerData = (overrides = {}) => ({
  request: '',
  start: day(10),
  end: day(12),
  cents: 4500000,
  note: 'Материалы заказчика',
  ...overrides,
})

// File bodies that pass the type check by their signatures.
export const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9)
export const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00)
export const PDF = new TextEncoder().encode('%PDF-1.4\n%%EOF')

export function call(
  handler = worker,
  {
    method = 'GET',
    path = '/api/board',
    user = CUSTOMER,
    origin = ORIGIN,
    body,
    raw,
    type = 'application/json',
    form,
    env,
  },
) {
  const headers = {}
  if (user) headers['oai-authenticated-user-id'] = user
  if (origin) headers.Origin = origin
  if (method === 'POST' && !form) headers['Content-Type'] = type
  const init = { method, headers }
  if (form) init.body = form
  else if (raw !== undefined) init.body = raw
  else if (body !== undefined) init.body = JSON.stringify(body)
  return handler.fetch(new Request(ORIGIN + path, init), env)
}

export function api(env, handler = worker) {
  const post = (path, user, body, options) =>
    call(handler, { ...options, method: 'POST', path: '/api/board' + path, user, body, env })
  return {
    env,
    get: (user = CUSTOMER, options) => call(handler, { ...options, user, env }),
    profile: (user, body, options) => post('/profile', user, body, options),
    publish: (user, body, options) => post('/publish', user, body, options),
    offer: (user, body, options) => post('/offer', user, body, options),
    accept: (user, body, options) => post('/accept', user, body, options),
    close: (user, body, options) => post('/close', user, body, options),
    message: (user, body, options) => post('/message', user, body, options),
    read: (user, body, options) => post('/read', user, body, options),
    measure: (user, body, options) => post('/measure', user, body, options),
    upload: (user, form) => call(handler, { method: 'POST', path: '/api/board/upload', user, form, env }),
    file: (user, id) => call(handler, { path: '/api/board/file/' + id, user, env }),
  }
}

export async function expect(response, status, body) {
  const parsed = await response.json()
  assert.equal(response.status, status, JSON.stringify(parsed))
  if (body !== undefined) assert.deepEqual(parsed, body)
  return parsed
}

export const board = async (a, user = CUSTOMER) => (await a.get(user)).json()

// Publishes a request as `user` and returns its id.
export async function publishJob(a, overrides, user = CUSTOMER) {
  await expect(await a.publish(user, requestData(overrides)), 200, { ok: true })
  return (await board(a, user)).mine.find((r) => r.job === (overrides?.job ?? 'job-1')).id
}

// Sends a message and returns its id.
export async function say(a, user, body, status = 200) {
  const response = await a.message(user, body)
  const parsed = await response.json()
  assert.equal(response.status, status, JSON.stringify(parsed))
  return parsed.id
}

// Uploads `bytes` to the request and returns the file record.
export async function upload(a, user, request, bytes, name = 'photo.jpg', type = 'image/jpeg', status = 200) {
  const form = new FormData()
  form.append('request', request)
  form.append('file', new Blob([bytes], { type }), name)
  const response = await a.upload(user, form)
  const parsed = await response.json()
  assert.equal(response.status, status, JSON.stringify(parsed))
  return status === 200 ? parsed.file : parsed
}
