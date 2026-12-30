import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addDays, isDay, monthGrid, moveToDay, romeToUtc, toRomeLocal, weekGrid } from './time.ts'

test('Italian time is converted to UTC in winter and in summer', () => {
  assert.equal(romeToUtc('2026-01-15T18:00'), '2026-01-15T17:00:00.000Z')
  assert.equal(romeToUtc('2026-07-15T18:00'), '2026-07-15T16:00:00.000Z')
  assert.equal(toRomeLocal('2026-07-15T16:00:00+00:00'), '2026-07-15T18:00')
  assert.equal(toRomeLocal('2026-12-31T23:30:00Z'), '2027-01-01T00:30')
})

test('across the clock change the Italian hour stays the same', () => {
  // Clocks go back on 25 October 2026 and forward on 28 March 2027.
  assert.equal(romeToUtc('2026-10-24T18:00'), '2026-10-24T16:00:00.000Z')
  assert.equal(moveToDay('2026-10-24T16:00:00Z', '2026-10-26'), '2026-10-26T17:00:00.000Z')
  assert.equal(moveToDay('2027-03-27T17:00:00Z', '2027-03-29'), '2027-03-29T16:00:00.000Z')
})

test('an hour that does not exist is refused, one that happens twice is the first', () => {
  assert.equal(romeToUtc('2027-03-28T02:30'), null)
  assert.equal(romeToUtc('2026-10-25T02:30'), '2026-10-25T00:30:00.000Z')
})

test('invalid dates are refused', () => {
  for (const value of ['', '2026-02-31T10:00', '2026-01-15', 'x', '2026-01-15T25:00'])
    assert.equal(romeToUtc(value), null)
  assert.equal(isDay('2026-02-28'), true)
  assert.equal(isDay('2026-02-31'), false)
  assert.equal(isDay(undefined), false)
})

test('grids start on Monday and cover whole weeks', () => {
  const month = monthGrid('2026-12-15')
  assert.equal(month[0], '2026-11-30')
  assert.equal(month.at(-1), '2027-01-03')
  assert.equal(month.length % 7, 0)
  assert.deepEqual([weekGrid('2026-12-30')[0], weekGrid('2026-12-30')[6]], ['2026-12-28', '2027-01-03'])
  assert.equal(addDays('2026-10-25', 1), '2026-10-26')
})
