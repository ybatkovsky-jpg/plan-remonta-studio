import assert from 'node:assert/strict'
import worker from '../worker/board.mjs'
import { applyMigrations, fakeD1, migrations } from '../scripts/local/bindings.mjs'

export { applyMigrations, fakeD1, migrations }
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
  propertyType: 'Дом',
  site_label: 'Дом · Владивосток',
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

export function call(
  handler = worker,
  { method = 'GET', path = '/api/board', user = CUSTOMER, origin = ORIGIN, body, raw, type = 'application/json', env },
) {
  const headers = {}
  if (user) headers['oai-authenticated-user-id'] = user
  if (origin) headers.Origin = origin
  if (method === 'POST') headers['Content-Type'] = type
  const init = { method, headers }
  if (raw !== undefined) init.body = raw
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
    seen: (user, body, options) => post('/seen', user, body, options),
    message: (user, body, options) => post('/event', user, body, options),
    resolve: (user, body, options) => post('/resolve', user, body, options),
    review: (user, body, options) => post('/review', user, body, options),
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
