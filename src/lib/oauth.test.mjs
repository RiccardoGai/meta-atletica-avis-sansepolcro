import assert from 'node:assert/strict'
import { test } from 'node:test'

import { consentPath, isClaudeRedirect } from './oauth.ts'

test('only Claude may receive the access', () => {
  for (const uri of [
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.com/api/mcp/auth_callback',
    'http://localhost:3118/callback',
    'http://127.0.0.1:54545/callback',
  ]) {
    assert.equal(isClaudeRedirect(uri), true, uri)
  }
  for (const uri of [
    'https://claude.ai.evil.com/api/mcp/auth_callback',
    'https://evil.com/api/mcp/auth_callback',
    'https://claude.ai/other',
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai@evil.com/api/mcp/auth_callback',
    'https://user@claude.ai/api/mcp/auth_callback',
    'http://localhost.evil.com/callback',
    'http://localhost:3118/other',
    'javascript:alert(1)',
    'claude.ai',
    '',
  ]) {
    assert.equal(isClaudeRedirect(uri), false, uri)
  }
})

test('after signing in, only the consent page can be reopened', () => {
  assert.equal(consentPath('abc-123_X'), '/oauth/consent?authorization_id=abc-123_X')
  for (const id of ['', undefined, '//evil.com', 'a&b=c', 'a/../b', ['a']]) assert.equal(consentPath(id), null)
})
