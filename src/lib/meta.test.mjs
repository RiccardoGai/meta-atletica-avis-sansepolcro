import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMetaClient, MetaError } from './meta.ts'

const TOKEN = 'secret-token'

/** Fake fetch: answers from a queue and records every request. */
function fakeFetch(...answers) {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({
      method: init.method ?? 'GET',
      path: new URL(url).pathname + new URL(url).search,
      headers: init.headers,
      body: init.body ? Object.fromEntries(init.body) : undefined,
    })
    const answer = answers.shift()
    if (answer === undefined) throw new Error('unexpected request')
    if (answer instanceof Error) throw answer
    return Response.json(answer.body ?? answer, { status: answer.status ?? 200 })
  }
  return { fetch, calls }
}

test('the token travels in the header, never in the URL or body', async () => {
  const { fetch, calls } = fakeFetch({ id: '1' }, { id: '2' })
  const client = createMetaClient(TOKEN, fetch)
  await client.get('/me', { fields: 'id' })
  await client.post('/me/feed', { message: 'x' })
  assert.equal(calls[0].path, '/v27.0/me?fields=id')
  for (const call of calls) {
    assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`)
    assert.ok(!call.path.includes(TOKEN))
    assert.ok(!JSON.stringify(call.body ?? {}).includes(TOKEN))
  }
})

test('a Graph API error keeps code and message', async () => {
  const { fetch } = fakeFetch({
    status: 400,
    body: { error: { message: 'No permission', code: 200, fbtrace_id: 'abc' } },
  })
  await assert.rejects(createMetaClient(TOKEN, fetch).get('/me'), (error) => {
    assert.ok(error instanceof MetaError)
    assert.equal(error.uncertain, false)
    assert.match(error.message, /No permission/)
    return true
  })
})

test('a POST without a clear answer is marked as uncertain', async () => {
  const lost = fakeFetch(new TypeError('fetch failed'))
  await assert.rejects(createMetaClient(TOKEN, lost.fetch).post('/x', {}), (e) => e instanceof MetaError && e.uncertain)
  const down = fakeFetch({ status: 502, body: {} })
  await assert.rejects(createMetaClient(TOKEN, down.fetch).post('/x', {}), (e) => e instanceof MetaError && e.uncertain)
})

test('errors say whether to try again, and whether Meta may have done it anyway', async () => {
  const error = async (method, status, code, subcode) => {
    const { fetch } = fakeFetch({ status, body: { error: { message: 'x', code, error_subcode: subcode } } })
    const failed = await createMetaClient(TOKEN, fetch)
      [method]('/x', {})
      .catch((e) => e)
    return [failed.retryable, failed.uncertain, failed.tokenRefused]
  }
  assert.deepEqual(await error('post', 400, 100), [false, false, false])
  assert.deepEqual(await error('post', 400, 4), [true, false, false])
  assert.deepEqual(await error('post', 400, 2), [true, true, false])
  assert.deepEqual(await error('get', 500, 2), [true, false, false])
  assert.deepEqual(await error('post', 400, 24, 2207008), [true, true, false])
  assert.deepEqual(await error('post', 400, 24, 2207006), [false, false, false])
  assert.deepEqual(await error('post', 400, 9007, 2207027), [true, false, false])
  assert.deepEqual(await error('post', 400, 190), [false, false, true])
})
