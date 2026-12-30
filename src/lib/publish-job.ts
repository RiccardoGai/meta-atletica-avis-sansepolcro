/** Publishes one post on one channel, starting again from wherever the last attempt stopped. */
import type { MetaClient, MetaError } from './meta'
import type { Publisher, Unit } from './meta-publish'
import type { Platform, PostType } from './post-rules'

export interface Part {
  position: number
  uploads: string[]
  sendingSince: string | null
  confirmedAbsent: boolean
  published: boolean
}

export interface Job {
  targetId: string
  claim: string
  platform: Platform
  /** Page or profile on Meta. */
  accountId: string
  type: PostType
  caption: string
  images: { url: string; alt: string }[]
  parts: Part[]
}

export interface Failure {
  /** A code explained in PUBLISH_ERRORS (post-rules.ts), or the words of Meta. */
  error: string
  retry: boolean
  /** The outcome is still unknown: nobody may send it before finding out. */
  keepSending?: boolean
  keepUploads?: boolean
  tokenRefused?: boolean
}

/** Each step is saved before the next one: see supabase/migrations/20261230200000_publishing.sql. */
export interface JobStore {
  saveUploads(position: number, uploads: string[]): Promise<void>
  startSending(position: number): Promise<'ok' | 'late' | 'lost'>
  markPublished(position: number, metaId: string | null): Promise<void>
  release(seconds: number): Promise<void>
  fail(position: number, failure: Failure): Promise<void>
}

interface Options {
  client: MetaClient
  publisher: Publisher
  store: JobStore
  /** After this moment, nothing new begins. */
  deadline: number
  now?: () => number
  wait?: (ms: number) => Promise<unknown>
}

// A post may take a moment to show up in Meta's lists.
const ABSENT_AFTER_MS = 5 * 60_000
const CHECK_AGAIN_SECONDS = 60
const READY_CHECKS = 3
const READY_PAUSE_MS = 5_000

const isMetaError = (error: unknown): error is MetaError => error instanceof Error && error.name === 'MetaError'

export async function publishJob(job: Job, options: Options): Promise<void> {
  for (const part of job.parts) {
    if (part.published) continue
    const unit: Unit =
      job.type === 'story'
        ? { kind: 'story', caption: '', images: [job.images[part.position]] }
        : { kind: 'post', caption: job.caption, images: job.images }
    // The images of a story go out one after the other: when one stops, the next ones wait.
    if (!(await publishPart(job, part, unit, options))) return
  }
}

/** True when the part is out. Otherwise what to do next is already saved. */
async function publishPart(job: Job, part: Part, unit: Unit, options: Options): Promise<boolean> {
  const { client, publisher, store, deadline, now = Date.now } = options
  const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const { position } = part
  const fail = async (failure: Failure) => {
    await store.fail(position, failure)
    return false
  }
  /** Anything that is not an answer from Meta is a fault of ours: it goes up, and the next run starts from here. */
  const failWith = (error: unknown, keepUploads: boolean) => {
    if (!isMetaError(error)) throw error
    const { message, retryable, tokenRefused } = error
    return fail({ error: message, retry: retryable, keepUploads, tokenRefused })
  }

  if (part.sendingSince) {
    const since = new Date(part.sendingSince)
    let found
    try {
      found = await publisher.find(client, job.accountId, unit, part.uploads, since)
    } catch (error) {
      if (!isMetaError(error)) throw error
      return fail({ error: 'uncertain', retry: true, keepSending: true, tokenRefused: error.tokenRefused })
    }
    if (found.published) {
      await store.markPublished(position, found.id)
      return true
    }
    if (now() - since.getTime() < ABSENT_AFTER_MS) {
      await store.release(CHECK_AGAIN_SECONDS)
      return false
    }
    // Not finding it is not a proof. Only the person, after looking on Meta, can have it sent again.
    if (!found.certain && !part.confirmedAbsent) return fail({ error: 'uncertain', retry: false, keepSending: true })
    return fail({ error: 'not_published', retry: true, keepUploads: found.usable })
  }

  let uploads = part.uploads
  try {
    for (;;) {
      if (now() > deadline) {
        await store.release(0)
        return false
      }
      const upload = await publisher.prepareNext(client, job.accountId, unit, uploads)
      if (upload === null) break
      uploads = [...uploads, upload]
      await store.saveUploads(position, uploads)
    }
    let readiness = await publisher.readiness(client, uploads)
    for (let check = 1; readiness === 'wait' && check < READY_CHECKS; check++) {
      await wait(READY_PAUSE_MS)
      readiness = await publisher.readiness(client, uploads)
    }
    if (readiness !== 'ready') return fail({ error: 'not_ready', retry: true, keepUploads: readiness === 'wait' })
  } catch (error) {
    return failWith(error, true)
  }

  if (now() > deadline) {
    await store.release(0)
    return false
  }
  const permission = await store.startSending(position)
  if (permission === 'late') return fail({ error: 'late', retry: false })
  if (permission === 'lost') return false
  let metaId
  try {
    metaId = await publisher.send(client, job.accountId, unit, uploads)
  } catch (error) {
    // It may be out: never send it again before checking.
    if (isMetaError(error) && error.uncertain) {
      await store.release(CHECK_AGAIN_SECONDS)
      return false
    }
    return failWith(error, false)
  }
  await store.markPublished(position, metaId)
  return true
}
