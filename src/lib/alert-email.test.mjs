import assert from 'node:assert/strict'
import { test } from 'node:test'

import { alertEmail } from './alert-email.ts'

const URL = 'https://app.example'
const failed = {
  id: '1',
  kind: 'post_failed',
  brand: 'Triathlon Altotevere',
  platform: 'instagram',
  error: 'late',
  expiresAt: null,
  postId: 'abc',
  caption: 'Gara\n\ndomenica',
  scheduledAt: '2026-12-30T13:35:00Z',
}

test('a failed post says which one, why, and where to open it', () => {
  const { subject, text } = alertEmail([failed], URL)
  assert.equal(subject, 'Post non pubblicato: Triathlon Altotevere, Instagram')
  assert.match(text, /Testo: Gara domenica\n/)
  assert.match(text, /ore 14:35/)
  assert.match(text, /in ritardo di oltre un’ora/)
  assert.match(text, /https:\/\/app\.example\/post\/abc/)
})

test('an unclear outcome is never called "not published"', () => {
  const { subject, text } = alertEmail([{ ...failed, error: 'uncertain' }], URL)
  assert.match(subject, /^Post da controllare/)
  assert.doesNotMatch(text, /non pubblicato/i)
})

test('a long text is cut without breaking an emoji', () => {
  const { text } = alertEmail([{ ...failed, caption: '🏊'.repeat(100) }], URL)
  assert.match(text, new RegExp(`Testo: (🏊){80}…\n`, 'u'))
})

test('more alerts share one email', () => {
  const channel = { ...failed, kind: 'channel_error', postId: null, caption: null, scheduledAt: null, error: null }
  const expiring = { ...channel, kind: 'channel_expiring', expiresAt: '2027-03-30T10:00:00Z' }
  const { subject, text } = alertEmail([failed, channel, expiring], URL)
  assert.equal(subject, '3 avvisi sui post')
  assert.match(text, /Meta non accetta più l’accesso/)
  assert.match(text, /Scadenza: .*30 marzo 2027, ore 12:00/)
})

test('text from outside never becomes HTML', () => {
  const { html } = alertEmail([{ ...failed, caption: '<img src=x>', error: '<b>"no"</b>' }], URL)
  assert.doesNotMatch(html, /<img|<b>/)
  assert.match(html, /&#60;img src=x&#62;/)
  assert.match(html, /href="https:\/\/app\.example\/post\/abc"/)
})
