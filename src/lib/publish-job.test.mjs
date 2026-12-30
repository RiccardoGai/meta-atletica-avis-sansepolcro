import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MetaError } from './meta.ts'
import { PUBLISHERS } from './meta-publish.ts'
import { publishJob } from './publish-job.ts'

const NOW = Date.parse('2026-12-30T12:00:00Z')
const minutesAgo = (minutes) => new Date(NOW - minutes * 60_000).toISOString()
const lost = () => new MetaError('no valid answer', { isPost: true, noAnswer: true })
const refused = () => new MetaError('bad image', { status: 400, code: 100, isPost: true })
const busy = () => new MetaError('too many calls', { status: 400, code: 4, isPost: true })

/** Runs a job against a queue of answers from Meta, and records requests and saved steps together, in order. */
async function run(
  { platform = 'instagram', type = 'single', images = 1, part = {}, parts, permission = 'ok' },
  answers,
) {
  const log = []
  const answer = (method) => async (path, params) => {
    log.push(`${method} ${path}`)
    requests.push(params)
    const next = answers.shift()
    if (next === undefined) throw new Error(`unexpected request ${method} ${path}`)
    if (next instanceof Error) throw next
    return next
  }
  const requests = []
  const store = {
    saveUploads: async (position, uploads) => void log.push(`uploads ${position} ${uploads}`),
    startSending: async (position) => (log.push(`sending ${position}`), permission),
    markPublished: async (position, id) => void log.push(`published ${position} ${id}`),
    release: async (seconds) => void log.push(`release ${seconds}`),
    fail: async (position, failure) => void log.push({ position, ...failure }),
  }
  const empty = { uploads: [], sendingSince: null, confirmedAbsent: false, published: false }
  await publishJob(
    {
      targetId: 't',
      claim: 'c',
      platform,
      accountId: '77',
      type,
      caption: 'Ciao',
      images: Array.from({ length: images }, (_, index) => ({
        url: `https://e.it/${index}.jpg`,
        alt: index ? '' : 'Gara',
      })),
      parts: (parts ?? [part]).map((changes, position) => ({ position, ...empty, ...changes })),
    },
    {
      client: { get: answer('GET'), post: answer('POST') },
      publisher: PUBLISHERS[platform],
      store,
      deadline: NOW + 1000,
      now: () => NOW,
      wait: async (ms) => void log.push(`wait ${ms}`),
    },
  )
  assert.equal(answers.length, 0, 'every answer is used')
  return { log, requests }
}

test('Instagram post: prepared, saved, checked, then published once', async () => {
  const { log, requests } = await run({}, [{ id: 'c1' }, { status_code: 'FINISHED' }, { id: 'm1' }])
  assert.deepEqual(log, [
    'POST /77/media',
    'uploads 0 c1',
    'GET /c1',
    'sending 0',
    'POST /77/media_publish',
    'published 0 m1',
  ])
  assert.deepEqual(requests[0], { image_url: 'https://e.it/0.jpg', caption: 'Ciao', alt_text: 'Gara' })
  assert.deepEqual(requests[2], { creation_id: 'c1' })
})

test('Instagram carousel: the images in order, then the container that holds them', async () => {
  const { log, requests } = await run({ type: 'carousel', images: 2 }, [
    { id: 'a' },
    { id: 'b' },
    { id: 'all' },
    { status_code: 'IN_PROGRESS' },
    { status_code: 'FINISHED' },
    { id: 'm1' },
  ])
  assert.deepEqual(requests[0], { image_url: 'https://e.it/0.jpg', is_carousel_item: 'true', alt_text: 'Gara' })
  assert.deepEqual(requests[1], { image_url: 'https://e.it/1.jpg', is_carousel_item: 'true' })
  assert.deepEqual(requests[2], { media_type: 'CAROUSEL', children: 'a,b', caption: 'Ciao' })
  assert.deepEqual(requests.at(-1), { creation_id: 'all' })
  assert.ok(log.includes('wait 5000'))
  assert.equal(log.at(-1), 'published 0 m1')
})

test('Instagram story: one image after the other', async () => {
  const { log, requests } = await run({ type: 'story', images: 2, parts: [{}, {}] }, [
    { id: 'a' },
    { status_code: 'FINISHED' },
    { id: 'm1' },
    { id: 'b' },
    { status_code: 'FINISHED' },
    { id: 'm2' },
  ])
  assert.deepEqual(requests[0], { image_url: 'https://e.it/0.jpg', media_type: 'STORIES' })
  assert.deepEqual(requests[3], { image_url: 'https://e.it/1.jpg', media_type: 'STORIES' })
  assert.ok(log.indexOf('published 0 m1') < log.indexOf('uploads 1 b'))
})

test('Facebook post and carousel: hidden photos, then one post with all of them', async () => {
  const { log, requests } = await run({ platform: 'facebook', type: 'carousel', images: 2 }, [
    { id: 'p1' },
    { id: 'p2' },
    { id: '77_9' },
  ])
  assert.deepEqual(requests, [
    { url: 'https://e.it/0.jpg', published: 'false' },
    { url: 'https://e.it/1.jpg', published: 'false' },
    { message: 'Ciao', 'attached_media[0]': '{"media_fbid":"p1"}', 'attached_media[1]': '{"media_fbid":"p2"}' },
  ])
  assert.deepEqual(log.slice(-3), ['sending 0', 'POST /77/feed', 'published 0 77_9'])
})

test('Facebook story: skips what is already out', async () => {
  const { log, requests } = await run(
    { platform: 'facebook', type: 'story', images: 2, parts: [{ published: true }, {}] },
    [{ id: 'p2' }, { success: true, post_id: 's2' }],
  )
  assert.equal(requests[0].url, 'https://e.it/1.jpg')
  assert.deepEqual(log, ['POST /77/photos', 'uploads 1 p2', 'sending 1', 'POST /77/photo_stories', 'published 1 s2'])
})

test('a restart keeps what was already prepared', async () => {
  const { log } = await run({ platform: 'facebook', type: 'carousel', images: 2, part: { uploads: ['p1'] } }, [
    { id: 'p2' },
    { id: '77_9' },
  ])
  assert.equal(log[1], 'uploads 0 p1,p2')
})

test('without permission from the database, nothing is sent', async () => {
  const prepared = { part: { uploads: ['c1'] } }
  const stopped = await run({ ...prepared, permission: 'lost' }, [{ status_code: 'FINISHED' }])
  assert.deepEqual(stopped.log, ['GET /c1', 'sending 0'])
  const late = await run({ ...prepared, permission: 'late' }, [{ status_code: 'FINISHED' }])
  assert.deepEqual(late.log.at(-1), { position: 0, error: 'late', retry: false })
})

test('no clear answer: it never sends twice in the same run, nor goes on with the story', async () => {
  const { log } = await run({ type: 'story', images: 2, parts: [{ uploads: ['a'] }, {}] }, [
    { status_code: 'FINISHED' },
    lost(),
  ])
  assert.deepEqual(log, ['GET /a', 'sending 0', 'POST /77/media_publish', 'release 60'])
})

test('Instagram, unknown outcome: the container tells how it went', async () => {
  const sent = (minutes) => ({ part: { uploads: ['c1'], sendingSince: minutesAgo(minutes) } })
  assert.deepEqual((await run(sent(1), [{ status_code: 'PUBLISHED' }])).log, ['GET /c1', 'published 0 null'])
  assert.deepEqual((await run(sent(1), [{ status_code: 'FINISHED' }])).log, ['GET /c1', 'release 60'])
  assert.deepEqual((await run(sent(6), [{ status_code: 'FINISHED' }])).log.at(-1), {
    position: 0,
    error: 'not_published',
    retry: true,
    keepUploads: true,
  })
  assert.equal((await run(sent(6), [{ status_code: 'EXPIRED' }])).log.at(-1).keepUploads, false)
  assert.deepEqual((await run(sent(6), [{ status_code: 'IN_PROGRESS' }])).log.at(-1), {
    position: 0,
    error: 'uncertain',
    retry: false,
    keepSending: true,
  })
})

test('Facebook, unknown outcome: looks for the photos among the posts, and never sends again by itself', async () => {
  const sent = (changes) => ({
    platform: 'facebook',
    part: { uploads: ['p1', 'p2'], sendingSince: minutesAgo(6), ...changes },
  })
  const others = { id: '77_1', attachments: { data: [{ target: { id: 'x' } }] } }
  const single = { id: '77_2', attachments: { data: [{ target: { id: 'p1' } }] } }
  const album = { id: '77_3', attachments: { data: [{ subattachments: { data: [{ target: { id: 'p2' } }] } }] } }
  assert.equal((await run(sent(), [{ data: [others, single] }])).log.at(-1), 'published 0 77_2')
  assert.equal((await run(sent(), [{ data: [others, album] }])).log.at(-1), 'published 0 77_3')
  assert.deepEqual((await run(sent(), [{ data: [others, { id: '77_4' }] }])).log.at(-1), {
    position: 0,
    error: 'uncertain',
    retry: false,
    keepSending: true,
  })
  const confirmed = await run(sent({ confirmedAbsent: true }), [{ data: [others] }])
  assert.equal(confirmed.log.at(-1).error, 'not_published')
  const story = { ...sent(), type: 'story' }
  assert.equal((await run(story, [{ data: [{ post_id: 's1', media_id: 'p1' }] }])).log.at(-1), 'published 0 s1')
})

test('when Meta cannot be checked, the outcome stays unknown', async () => {
  const { log } = await run({ part: { uploads: ['c1'], sendingSince: minutesAgo(6) } }, [busy()])
  assert.deepEqual(log.at(-1), { position: 0, error: 'uncertain', retry: true, keepSending: true, tokenRefused: false })
})

test('a clear refusal says whether to try again', async () => {
  const prepared = { part: { uploads: ['c1'] } }
  const permanent = (await run(prepared, [{ status_code: 'FINISHED' }, refused()])).log.at(-1)
  assert.deepEqual([permanent.error, permanent.retry, permanent.keepSending], ['bad image', false, undefined])
  assert.equal((await run(prepared, [{ status_code: 'FINISHED' }, busy()])).log.at(-1).retry, true)
  assert.equal((await run({}, [lost()])).log.at(-1).retry, true)
  assert.equal((await run(prepared, [{ status_code: 'ERROR' }])).log.at(-1).keepUploads, false)
})
