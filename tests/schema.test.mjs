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
