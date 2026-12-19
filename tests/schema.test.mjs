import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { CITY, applyMigrations, migrations } from './helpers.mjs'

test('журнал миграций идёт по порядку и указывает на существующие файлы', () => {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'))
  const list = migrations()
  assert.deepEqual(
    journal.entries.map((entry) => entry.idx),
    journal.entries.map((_, index) => index),
  )
  assert.deepEqual(
    list.map((migration) => migration.name),
    journal.entries.map((entry) => entry.tag),
  )
  for (const migration of list) assert.ok(migration.sql.trim(), migration.name)
})

test('миграции применяются к пустой базе и создают таблицы доски', () => {
  const db = applyMigrations(new DatabaseSync(':memory:'))
  const tables = db
    .prepare("select name from sqlite_master where type='table'")
    .all()
    .map((row) => row.name)
  for (const table of ['board_profiles', 'board_requests', 'board_offers']) assert.ok(tables.includes(table), table)
})

test('миграция сохраняет ставки существующего прайса как первую версию', () => {
  const db = new DatabaseSync(':memory:')
  const list = migrations()
  const index = list.findIndex(migration => migration.name === '0010_rate_versions')
  for (const migration of list.slice(0, index)) db.exec(migration.sql)
  db.prepare('INSERT INTO board_rates(account,rates) VALUES (?,?)').run('master', '{"1:2":12500,"0:0":4500}')
  db.exec(list[index].sql)
  const saved = db.prepare('SELECT rates,version FROM board_rates WHERE account=?').get('master')
  assert.equal(saved.version, 1)
  assert.equal(saved.rates, '{"0:0":4500,"1:2":12500}')
  db.close()
})

test('на одну работу нельзя иметь две активные заявки', () => {
  const db = applyMigrations(new DatabaseSync(':memory:'))
  const publish = (job, status) =>
    db
      .prepare(
        'insert into board_requests(id,owner,project,job,city,trade,title,description,site_label,preferred,status) values(?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(`request-${job}-${status}`, 'owner', 'project', job, CITY, 0, 'title', 'description', 'label', '', status)
  publish('job-1', 'open')
  assert.throws(() => publish('job-1', 'open'), /UNIQUE/)
  assert.throws(() => publish('job-1', 'accepted'), /UNIQUE/)
  publish('job-1', 'closed')
  publish('job-2', 'accepted')
  assert.throws(() => publish('job-2', 'accepted'), /UNIQUE/)
  publish('job-2', 'closed')
})

test('локальная база со старым номером обновления лимитов сохраняет данные при повторном запуске', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE local_migrations (tag TEXT PRIMARY KEY NOT NULL)')
  for (const index of [0, 4, 1, 2, 3]) {
    const migration = migrations()[index]
    db.exec(migration.sql)
    db.prepare('INSERT INTO local_migrations VALUES (?)').run(index === 4 ? '0001_limits_indexes' : migration.name)
  }
  db.exec("INSERT INTO board_limits VALUES ('test', '2026-12-11', 'message', 7)")
  applyMigrations(db)
  applyMigrations(db)
  assert.equal(db.prepare('SELECT count FROM board_limits').get().count, 7)
  assert.ok(db.prepare("SELECT 1 FROM local_migrations WHERE tag='0004_limits_indexes'").get())
  db.prepare('SELECT seen_at FROM board_offers')
  db.close()
})

test('неполное обновление локальной базы откатывается целиком', () => {
  const db = new DatabaseSync(':memory:')
  db.exec("CREATE TABLE local_migrations (tag TEXT PRIMARY KEY NOT NULL); INSERT INTO local_migrations VALUES ('0001_limits_indexes')")
  assert.throws(() => applyMigrations(db), /no such (index|column)/)
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='board_requests'").get().n, 0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM local_migrations').get().n, 1)
  db.close()
})
