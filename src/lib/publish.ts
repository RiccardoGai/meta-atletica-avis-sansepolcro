import 'server-only'

import { env } from './env'
import { signImages } from './images'
import { createMetaClient } from './meta'
import { PUBLISHERS } from './meta-publish'
import { publishJob, type Job, type JobStore } from './publish-job'
import type { Access } from './session'
import { createAdminClient } from './supabase'
import { decryptToken } from './token-crypto'

/** Together with the last request in progress, it stays below the five minutes given to the route. */
const RUN_MS = 200_000

interface ClaimedJob extends Omit<Job, 'images'> {
  channelId: string
  /** Null when the channel has no token any more. */
  token: string | null
  images: { path: string; alt: string }[]
}

/** Publishes everything whose time has come, on all channels at once and one post at a time on each. */
export async function publishDue(access: Access & { actor: 'timer' }): Promise<void> {
  const deadline = Date.now() + RUN_MS
  while (Date.now() < deadline) {
    const jobs = await call<ClaimedJob[]>(access, 'claim_targets', {})
    if (!jobs.length) return
    const results = await Promise.allSettled(jobs.map((job) => publishClaimed(access, job, deadline)))
    for (const [index, result] of results.entries()) {
      // The claim expires by itself, and the next run starts from the last step saved.
      if (result.status === 'rejected') {
        console.error(`Publishing ${jobs[index].targetId} stopped: ${(result.reason as Error).message}`)
      }
    }
  }
}

async function publishClaimed(access: Access, claimed: ClaimedJob, deadline: number): Promise<void> {
  const { token: encrypted, channelId, images, ...job } = claimed
  const target = { p_target_id: job.targetId }
  const claim = { ...target, p_claim: job.claim }
  const store: JobStore = {
    saveUploads: (position, uploads) =>
      call(access, 'save_uploads', { ...claim, p_position: position, p_uploads: uploads }),
    startSending: (position) => call(access, 'start_sending', { ...claim, p_position: position }),
    markPublished: (position, metaId) =>
      call(access, 'mark_published', { ...target, p_position: position, p_meta_id: metaId }),
    release: (seconds) => call(access, 'release_target', { ...claim, p_seconds: seconds }),
    fail: (position, failure) => {
      console.error(`Publishing ${job.targetId} on ${job.platform}, part ${position}: ${failure.error}`)
      return call(access, 'fail_target', {
        ...claim,
        p_position: position,
        p_error: failure.error,
        p_retry: failure.retry,
        p_keep_sending: failure.keepSending ?? false,
        p_keep_uploads: failure.keepUploads ?? false,
        p_token_refused: failure.tokenRefused ?? false,
      })
    },
  }

  let token
  try {
    token = decryptToken(encrypted ?? '', `channel:${channelId}`, env('TOKEN_ENCRYPTION_KEY'))
  } catch {
    // The part in progress, if any, keeps its unknown outcome.
    const part = job.parts.find(({ published }) => !published)!
    return store.fail(part.position, {
      error: 'disconnected',
      retry: false,
      keepSending: part.sendingSince !== null,
      tokenRefused: true,
    })
  }
  const urls = await signImages(
    access,
    images.map(({ path }) => path),
  )
  await publishJob(
    { ...job, images: images.map(({ path, alt }) => ({ url: urls.get(path) ?? '', alt })) },
    { client: createMetaClient(token), publisher: PUBLISHERS[job.platform], store, deadline },
  )
}

async function call<T>(access: Access, name: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAdminClient(access).rpc(name, params)
  if (error) throw new Error(`${name} failed: ${error.message}`)
  return data as T
}
