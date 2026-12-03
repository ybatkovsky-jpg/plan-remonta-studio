import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const today = '2026-12-03'
const window = { start: '2026-12-12', end: '2026-12-14' }
const { openRequestsForWindow, bidDateSuggestion, offerDateLabel } = runInNewContext(
  readFileSync(new URL('../dist/timeline.js', import.meta.url), 'utf8') +
    '\n;({openRequestsForWindow,bidDateSuggestion,offerDateLabel})',
  { day: () => today, document: { addEventListener() {} } },
)
const request = (id, fields = {}) => ({ id, status: 'open', created: today, ...fields })

test('свободное окно сортирует точные совпадения, соседние даты и свежие заявки без даты', () => {
  const results = openRequestsForWindow(
    [
      request('fresh', { created: '2026-11-04' }),
      request('old', { created: '2026-11-03' }),
      request('estimate', { preferred: '2026-12-17', duration: 3 }),
      request('overlap', { preferred: '2026-12-14', duration: 3 }),
      request('exact', { preferred: '2026-12-12', duration: 3 }),
      request('early', { preferred: '2026-12-09', duration: 3 }),
      request('out', { preferred: '2026-12-18' }),
      request('too long', { preferred: '2026-12-12', duration: 4 }),
      request('closed', { status: 'closed', preferred: '2026-12-12' }),
    ],
    window,
    today,
  )
  assert.deepEqual(
    Array.from(results, ({ request, match }) => [request.id, match.rank]),
    [
      ['exact', 0],
      ['overlap', 1],
      ['early', 1],
      ['estimate', 1],
      ['fresh', 2],
    ],
  )
  assert.equal(openRequestsForWindow([request('past')], { start: '2026-11-10', end: '2026-11-16' }, today).length, 0)
})

test('соседняя заявка подставляет даты свободного окна, существующее КП сохраняет свои даты', () => {
  const nearby = request('nearby', { preferred: '2026-12-09', duration: 3 })
  const suggestion = bidDateSuggestion(nearby, null, window, today)
  assert.equal(suggestion.start, window.start)
  assert.equal(suggestion.end, window.end)
  assert.equal(offerDateLabel(nearby, suggestion), 'Предлагает соседние даты')
  assert.equal(offerDateLabel(nearby, { start: '2026-12-16' }), 'Предлагает другую дату начала')
  assert.equal(offerDateLabel(nearby, { start: nearby.preferred }), '')
  const existing = { start: '2026-12-19', end: '2026-12-20' }
  const editing = bidDateSuggestion(nearby, existing, window, today)
  assert.equal(editing.start, existing.start)
  assert.equal(editing.end, existing.end)
  const flexible = bidDateSuggestion(request('flexible'), null, window, today)
  assert.equal(flexible.start, window.start)
  assert.equal(flexible.end, window.end)
})
