import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAuthorizedEmail, isSameSecret } from './access.ts'

test('only the configured email is authorized', () => {
  assert.equal(isAuthorizedEmail('me@example.it', 'me@example.it'), true)
  assert.equal(isAuthorizedEmail('ME@Example.it', ' me@example.it '), true)
  assert.equal(isAuthorizedEmail('other@example.it', 'me@example.it'), false)
  assert.equal(isAuthorizedEmail('me@example.it.evil.com', 'me@example.it'), false)
})

test('nobody is authorized when an email is missing', () => {
  assert.equal(isAuthorizedEmail('me@example.it', undefined), false)
  assert.equal(isAuthorizedEmail('', ''), false)
  assert.equal(isAuthorizedEmail(undefined, 'me@example.it'), false)
})

test('a secret must match exactly, and an empty one never does', () => {
  assert.equal(isSameSecret('abc', 'abc'), true)
  assert.equal(isSameSecret('abd', 'abc'), false)
  assert.equal(isSameSecret('', ''), false)
})
