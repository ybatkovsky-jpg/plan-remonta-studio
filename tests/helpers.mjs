import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import worker from '../worker/board.mjs'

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

export function migrations() {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'))
  return journal.entries.map((entry) => ({
    name: entry.tag,
    sql: readFileSync(new URL(`../drizzle/${entry.tag}.sql`, import.meta.url), 'utf8'),
  }))
}

export function applyMigrations(db) {
  for (const migration of migrations()) {
    for (const part of migration.sql.split('--> statement-breakpoint')) if (part.trim()) db.exec(part)
  }
  return db
}

// The subset of D1 that worker/board.mjs relies on, backed by in-memory SQLite.
class Statement {
  constructor(db, sql, params = []) {
    this.db = db
    this.sql = sql
    this.params = params
  }
  bind(...args) {
    return new Statement(this.db, this.sql, [...this.params, ...args])
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.params) ?? null
  }
  async all() {
    return { success: true, results: this.db.prepare(this.sql).all(...this.params), meta: {} }
  }
  async run() {
    const { changes } = this.db.prepare(this.sql).run(...this.params)
    return { success: true, results: [], meta: { changes } }
  }
}

export function fakeD1() {
  const db = applyMigrations(new DatabaseSync(':memory:'))
  return { prepare: (sql) => new Statement(db, sql) }
}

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
