// Stand-ins for the hosting bindings: the D1 database (SQLite) and the R2 bucket (a folder).
// Used by `npm test` and `npm run dev`.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function migrations() {
  const journal = JSON.parse(readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'))
  return journal.entries.map((entry) => ({
    name: entry.tag,
    sql: readFileSync(new URL(`../../drizzle/${entry.tag}.sql`, import.meta.url), 'utf8'),
  }))
}

// A local database remembers applied migrations; tests always start from an empty one.
// Editing an already applied migration file requires deleting the local database.
export function applyMigrations(db) {
  db.exec('CREATE TABLE IF NOT EXISTS local_migrations (tag TEXT PRIMARY KEY NOT NULL)')
  const applied = new Set(
    db
      .prepare('SELECT tag FROM local_migrations')
      .all()
      .map((row) => row.tag),
  )
  for (const migration of migrations()) {
    if (applied.has(migration.name)) continue
    for (const part of migration.sql.split('--> statement-breakpoint')) if (part.trim()) db.exec(part)
    db.prepare('INSERT INTO local_migrations (tag) VALUES (?)').run(migration.name)
  }
  return db
}

// The subset of the D1 API that the worker relies on.
class Statement {
  constructor(db, sql, params = []) {
    this.db = db
    this.sql = sql
    this.params = params
  }
  bind(...args) {
    return new Statement(this.db, this.sql, [...this.params, ...args])
  }
  // Like D1, parameters go through bind(); passing them here would silently bind nothing.
  check() {
    if (arguments.length) throw new Error('параметры передаются через bind()')
    return this.db.prepare(this.sql)
  }
  async first() {
    return this.check().get(...this.params) ?? null
  }
  async all() {
    return { success: true, results: this.check().all(...this.params), meta: {} }
  }
  async run() {
    const { changes } = this.check().run(...this.params)
    return { success: true, results: [], meta: { changes } }
  }
}

const connect = (db) => ({ prepare: (sql) => new Statement(db, sql) })

export const fakeD1 = () => connect(applyMigrations(new DatabaseSync(':memory:')))

export function openDatabase(file) {
  mkdirSync(dirname(file), { recursive: true })
  return connect(applyMigrations(new DatabaseSync(file)))
}

// One file per key plus a sidecar with its metadata.
export function openBucket(dir) {
  const path = (key) => {
    if (key.split('/').includes('..')) throw new Error(`unsafe key: ${key}`)
    return join(dir, key)
  }
  const remove = (file) => {
    for (const name of [file, file + '.meta.json']) if (existsSync(name)) unlinkSync(name)
  }
  return {
    async put(key, body, options = {}) {
      const file = path(key)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, Buffer.from(body))
      writeFileSync(file + '.meta.json', JSON.stringify(options.httpMetadata ?? {}))
      return { key }
    },
    async get(key) {
      const file = path(key)
      if (!existsSync(file)) return null
      const bytes = readFileSync(file)
      const meta = existsSync(file + '.meta.json') ? JSON.parse(readFileSync(file + '.meta.json', 'utf8')) : {}
      return {
        key,
        size: bytes.length,
        httpMetadata: meta,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      }
    },
    async delete(keys) {
      for (const key of [keys].flat()) remove(path(key))
    },
  }
}
