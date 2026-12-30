import assert from 'node:assert/strict'
import { test } from 'node:test'

import { approvalProblems, displayStatus, publishErrorText } from './post-rules.ts'

const NOW = new Date('2026-12-30T12:00:00Z')
const image = { width: 1080, height: 1350 }
const post = {
  type: 'single',
  caption: 'Ciao',
  scheduledAt: '2026-12-31T12:00:00Z',
  platforms: ['facebook', 'instagram'],
  media: [image],
}
const problems = (changes) => approvalProblems({ ...post, ...changes }, NOW)

test('a complete post has no problems', () => {
  assert.deepEqual(problems({}), [])
  assert.deepEqual(problems({ type: 'carousel', media: [image, image] }), [])
  assert.deepEqual(problems({ type: 'story', media: [{ width: 1080, height: 1920 }] }), [])
})

test('date, channels and images are mandatory', () => {
  assert.match(problems({ scheduledAt: null })[0], /data/)
  assert.match(problems({ scheduledAt: '2026-12-30T11:59:00Z' })[0], /passata/)
  assert.match(problems({ platforms: [] })[0], /canale/)
  assert.match(problems({ media: [] })[0], /immagine/)
  assert.match(problems({ media: [image, image] })[0], /una sola immagine/)
  assert.deepEqual(problems({ type: 'story', media: Array(20).fill(image) }), [])
  assert.match(problems({ type: 'story', media: Array(21).fill(image) })[0], /al massimo 20/)
  assert.match(problems({ type: 'carousel' })[0], /da 2 a 20/)
  assert.match(problems({ type: 'carousel', media: Array(21).fill(image) })[0], /da 2 a 20/)
})

test('Instagram limits apply only when Instagram is chosen', () => {
  const tall = { media: [{ width: 1000, height: 1600 }] }
  assert.match(problems(tall)[0], /proporzioni/)
  assert.deepEqual(problems({ ...tall, platforms: ['facebook'] }), [])
  assert.match(problems({ caption: 'a'.repeat(2201) })[0], /2200/)
  assert.match(problems({ caption: '#a '.repeat(31) })[0], /30 hashtag/)
})

test('an approved post whose time has passed is late', () => {
  const approved = { status: 'approved', scheduledAt: '2026-12-30T11:00:00Z' }
  assert.equal(displayStatus(approved, NOW), 'late')
  assert.equal(displayStatus({ ...approved, scheduledAt: '2026-12-30T11:58:00Z' }, NOW), 'approved')
  assert.equal(displayStatus({ ...approved, status: 'draft' }, NOW), 'draft')
})

test('known publishing errors are explained, the others keep the words of Meta', () => {
  assert.match(publishErrorText('late'), /ritardo/)
  assert.equal(publishErrorText('Bad image'), 'Risposta di Meta: Bad image')
  assert.equal(publishErrorText('toString'), 'Risposta di Meta: toString')
})
