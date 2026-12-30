import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { decryptToken, encryptToken } from './token-crypto.ts'

const KEY = randomBytes(32).toString('base64')

test('a token comes back only with the same key and the same purpose', () => {
  const encrypted = encryptToken('secret-token', 'page:1', KEY)
  assert.ok(!encrypted.includes('secret-token'))
  assert.equal(decryptToken(encrypted, 'page:1', KEY), 'secret-token')
  assert.throws(() => decryptToken(encrypted, 'page:2', KEY))
  assert.throws(() => decryptToken(encrypted, 'page:1', randomBytes(32).toString('base64')))
})

test('the same token never looks the same twice, and a changed one is refused', () => {
  const encrypted = encryptToken('secret-token', 'x', KEY)
  assert.notEqual(encryptToken('secret-token', 'x', KEY), encrypted)
  const bytes = Buffer.from(encrypted, 'base64')
  bytes[bytes.length - 1] ^= 1
  assert.throws(() => decryptToken(bytes.toString('base64'), 'x', KEY))
  assert.throws(() => decryptToken('', 'x', KEY))
})

test('a key of the wrong length is refused without showing it', () => {
  assert.throws(
    () => encryptToken('t', 'x', 'c2hvcnQ='),
    (error) => /32 bytes/.test(error.message) && !error.message.includes('c2hvcnQ='),
  )
})
