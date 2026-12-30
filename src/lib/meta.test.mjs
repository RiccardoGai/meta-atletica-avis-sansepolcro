import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  checkImage,
  createMetaClient,
  draftOnFacebook,
  draftOnInstagram,
  MetaError,
  publishToFacebook,
  publishToInstagram,
} from './meta.ts'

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
    assert.equal(error.code, 200)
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

test('Facebook: publishes one photo and returns the post id', async () => {
  const { fetch, calls } = fakeFetch({ id: '10', post_id: '99_10' })
  const id = await publishToFacebook(createMetaClient(TOKEN, fetch), '99', {
    imageUrl: 'https://e.it/a.jpg',
    caption: 'Ciao',
  })
  assert.equal(id, '99_10')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/v27.0/99/photos')
  assert.deepEqual(calls[0].body, { url: 'https://e.it/a.jpg', caption: 'Ciao' })
})

test('Instagram: waits for the container before publishing once', async () => {
  const { fetch, calls } = fakeFetch(
    { id: 'c1' },
    { status_code: 'IN_PROGRESS' },
    { status_code: 'FINISHED' },
    { id: 'm1' },
  )
  const waits = []
  const id = await publishToInstagram(
    createMetaClient(TOKEN, fetch),
    '77',
    { imageUrl: 'https://e.it/a.jpg', caption: 'Ciao', altText: 'Gara' },
    async (ms) => void waits.push(ms),
  )
  assert.equal(id, 'm1')
  assert.deepEqual(waits, [60_000])
  assert.deepEqual(calls[0].body, { image_url: 'https://e.it/a.jpg', caption: 'Ciao', alt_text: 'Gara' })
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    [
      'POST /v27.0/77/media',
      'GET /v27.0/c1?fields=status_code%2Cstatus',
      'GET /v27.0/c1?fields=status_code%2Cstatus',
      'POST /v27.0/77/media_publish',
    ],
  )
  assert.deepEqual(calls[3].body, { creation_id: 'c1' })
})

test('Instagram: never publishes a failed or stuck container', async () => {
  const post = { imageUrl: 'https://e.it/a.jpg', caption: '' }
  const failed = fakeFetch({ id: 'c1' }, { body: { status_code: 'ERROR', status: 'bad image' } })
  await assert.rejects(
    publishToInstagram(createMetaClient(TOKEN, failed.fetch), '77', post, async () => {}),
    /bad image/,
  )
  assert.ok(!failed.calls.some((c) => c.path.includes('media_publish')))

  const stuck = fakeFetch({ id: 'c1' }, ...Array.from({ length: 6 }, () => ({ status_code: 'IN_PROGRESS' })))
  await assert.rejects(
    publishToInstagram(createMetaClient(TOKEN, stuck.fetch), '77', post, async () => {}),
    /IN_PROGRESS/,
  )
  assert.ok(!stuck.calls.some((c) => c.path.includes('media_publish')))
})

test('checkImage accepts only a reachable JPEG on https', async () => {
  const answer =
    (type, status = 200) =>
    async () =>
      new Response(null, { status, headers: { 'content-type': type } })
  assert.equal(await checkImage('https://e.it/a.jpg', answer('image/jpeg')), null)
  assert.match(await checkImage('https://e.it/a.png', answer('image/png')), /JPEG/)
  assert.match(await checkImage('https://e.it/a.jpg', answer('text/html', 404)), /404/)
  assert.match(await checkImage('http://e.it/a.jpg', answer('image/jpeg')), /https/)
  assert.match(await checkImage('nope', answer('image/jpeg')), /https/)
})

test('Facebook draft: the photo is always sent as unpublished', async () => {
  const { fetch, calls } = fakeFetch({ id: '10' })
  const id = await draftOnFacebook(createMetaClient(TOKEN, fetch), '99', {
    imageUrl: 'https://e.it/a.jpg',
    caption: 'x',
  })
  assert.equal(id, '10')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/v27.0/99/photos')
  assert.equal(calls[0].body.published, 'false')
})

test('Instagram draft: prepares the container and never publishes it', async () => {
  const { fetch, calls } = fakeFetch({ id: 'c1' }, { status_code: 'FINISHED' })
  const id = await draftOnInstagram(createMetaClient(TOKEN, fetch), '77', {
    imageUrl: 'https://e.it/a.jpg',
    caption: 'x',
  })
  assert.equal(id, 'c1')
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    ['POST /v27.0/77/media', 'GET /v27.0/c1?fields=status_code%2Cstatus'],
  )
})
