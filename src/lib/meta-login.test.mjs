import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dialogUrl, exchangeCode, listPages, missingPermissions } from './meta-login.ts'

const APP = { id: '123', secret: 'app-secret' }
const CALLBACK = 'https://example.it/canali/meta'

/** Fake client: answers from a queue and records every request. */
function fakeClient(...answers) {
  const calls = []
  const answer = (method) => async (path, params) => {
    calls.push({ method, path, params })
    return answers.shift()
  }
  return { client: { get: answer('GET'), post: answer('POST') }, calls }
}

test('the sign-in address has the state and every permission, never the secret', () => {
  const url = new URL(dialogUrl(APP.id, CALLBACK, 'abc'))
  assert.equal(url.origin + url.pathname, 'https://www.facebook.com/v27.0/dialog/oauth')
  assert.equal(url.searchParams.get('redirect_uri'), CALLBACK)
  assert.equal(url.searchParams.get('state'), 'abc')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.deepEqual(url.searchParams.get('scope').split(','), [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts',
    'instagram_basic',
    'instagram_content_publish',
  ])
})

test('the code becomes a long-lived token, with the secret always in the body', async () => {
  const { client, calls } = fakeClient({ access_token: 'short' }, { access_token: 'long' })
  assert.equal(await exchangeCode(client, APP, CALLBACK, 'the-code'), 'long')
  assert.deepEqual(calls, [
    {
      method: 'POST',
      path: '/oauth/access_token',
      params: { client_id: '123', client_secret: 'app-secret', redirect_uri: CALLBACK, code: 'the-code' },
    },
    {
      method: 'POST',
      path: '/oauth/access_token',
      params: {
        grant_type: 'fb_exchange_token',
        client_id: '123',
        client_secret: 'app-secret',
        fb_exchange_token: 'short',
      },
    },
  ])
})

test('declined and absent permissions are both missing', async () => {
  const granted = ['pages_show_list', 'pages_read_engagement', 'instagram_basic'].map((permission) => ({
    permission,
    status: 'granted',
  }))
  const { client } = fakeClient({ data: [...granted, { permission: 'pages_manage_posts', status: 'declined' }] })
  assert.deepEqual(await missingPermissions(client), ['pages_manage_posts', 'instagram_content_publish'])
})

test('lists the pages, with or without Instagram, and follows the paging', async () => {
  const { client, calls } = fakeClient(
    {
      data: [
        {
          id: '1',
          name: 'Uno',
          access_token: 't1',
          tasks: ['CREATE_CONTENT'],
          instagram_business_account: { id: '10', username: 'uno' },
        },
      ],
      paging: { cursors: { after: 'next' }, next: 'https://…' },
    },
    { data: [{ id: '2', name: 'Due', access_token: 't2', tasks: ['ANALYZE'] }], paging: { cursors: { after: 'end' } } },
  )
  assert.deepEqual(await listPages(client), [
    { id: '1', name: 'Uno', token: 't1', canPublish: true, instagram: { id: '10', username: 'uno' } },
    { id: '2', name: 'Due', token: 't2', canPublish: false, instagram: null },
  ])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].params.after, 'next')
})
