import 'server-only'

import { removeImages, signImages, storedImageSize } from './images'
import type { Platform, PostStatus, PostType } from './post-rules'
import type { Access } from './session'
import { createAdminClient } from './supabase'

export interface PostSummary {
  id: string
  brandId: string
  type: PostType
  caption: string
  scheduledAt: string | null
  status: PostStatus
  /** Version of the post: sent back with every change, to refuse those made on an outdated page. */
  updatedAt: string
  platforms: Platform[]
}

export interface PostImage {
  path: string
  url: string
  alt: string
  width: number
  height: number
}

export interface Post extends PostSummary {
  media: PostImage[]
  /** True once Meta may already have it on some channel. */
  frozen: boolean
}

export interface PostInput {
  brandId: string
  type: PostType
  caption: string
  scheduledAt: string | null
  platforms: Platform[]
  media: { path: string; alt: string }[]
}

const ERROR_CODES = ['stale', 'not_found', 'frozen', 'not_draft', 'incomplete'] as const
type PostErrorCode = (typeof ERROR_CODES)[number]

/** A refusal the person can understand, as opposed to a fault. */
export class PostError extends Error {
  code: PostErrorCode
  constructor(code: PostErrorCode) {
    super(code)
    this.code = code
  }
}

interface Row extends Omit<PostSummary, 'platforms'> {
  targets: { status: string; channel: { platform: Platform } }[]
}
interface FullRow extends Row {
  media: Omit<PostImage, 'url'>[]
}

const SUMMARY_COLUMNS =
  'id, brandId:brand_id, type, caption, scheduledAt:scheduled_at, status, updatedAt:updated_at, ' +
  'targets:post_targets(status, channel:channels(platform))'

function toSummary({ targets, ...post }: Row): PostSummary {
  return { ...post, platforms: targets.map((target) => target.channel.platform).sort() }
}

/** Posts scheduled from `from` (included) to `to` (excluded), or those without a date. */
export async function listPosts(
  access: Access,
  { brandId, ...filter }: { brandId?: string } & ({ from: string; to: string } | { undated: true }),
): Promise<PostSummary[]> {
  let query = createAdminClient(access).from('posts').select(SUMMARY_COLUMNS)
  query =
    'undated' in filter
      ? query.is('scheduled_at', null)
      : query.gte('scheduled_at', filter.from).lt('scheduled_at', filter.to)
  if (brandId) query = query.eq('brand_id', brandId)
  const { data, error } = await query.order('scheduled_at').order('created_at')
  if (error) throw new Error(`Cannot read the posts: ${error.message}`)
  return (data as unknown as Row[]).map(toSummary)
}

async function withImages(access: Access, rows: FullRow[]): Promise<Post[]> {
  const urls = await signImages(
    access,
    rows.flatMap((row) => row.media.map((image) => image.path)),
  )
  return rows.map(({ media, ...row }) => ({
    ...toSummary(row),
    media: media.map((image) => ({ ...image, url: urls.get(image.path) ?? '' })),
    frozen:
      ['publishing', 'published'].includes(row.status) ||
      row.targets.some((target) => ['publishing', 'published'].includes(target.status)),
  }))
}

const FULL_COLUMNS = `${SUMMARY_COLUMNS}, media:post_media(path:storage_path, alt:alt_text, width, height)`

export async function listDrafts(access: Access): Promise<Post[]> {
  const { data, error } = await createAdminClient(access)
    .from('posts')
    .select(FULL_COLUMNS)
    .eq('status', 'draft')
    .order('scheduled_at', { nullsFirst: false })
    .order('created_at')
    .order('position', { referencedTable: 'post_media' })
  if (error) throw new Error(`Cannot read the drafts: ${error.message}`)
  return withImages(access, data as unknown as FullRow[])
}

export async function getPost(access: Access, id: string): Promise<Post | null> {
  const { data, error } = await createAdminClient(access)
    .from('posts')
    .select(FULL_COLUMNS)
    .eq('id', id)
    .order('position', { referencedTable: 'post_media' })
    .maybeSingle()
  if (error) throw new Error(`Cannot read the post: ${error.message}`)
  return data ? (await withImages(access, [data as unknown as FullRow]))[0] : null
}

async function call<T>(access: Access, name: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAdminClient(access).rpc(name, params)
  if (error) {
    const code = ERROR_CODES.find((value) => value === error.message)
    throw code ? new PostError(code) : new Error(`${name} failed: ${error.message}`)
  }
  return data as T
}

/** Creates a draft, or replaces the content of a post, which becomes a draft again. Returns its id. */
export async function savePost(
  access: Access,
  input: PostInput,
  existing?: { id: string; version: string },
): Promise<string> {
  const media = input.media.map(({ path, alt }) => {
    const size = storedImageSize(path)
    if (!size) throw new Error('Unknown image path')
    return { path, alt, ...size }
  })
  const before = existing ? await getPost(access, existing.id) : null
  const id = await call<string>(access, 'save_post', {
    p_actor: access.actor,
    p_post_id: existing?.id ?? null,
    p_version: existing?.version ?? null,
    p_brand_id: input.brandId,
    p_type: input.type,
    p_caption: input.caption,
    p_scheduled_at: input.scheduledAt,
    p_platforms: input.platforms,
    p_media: media,
  })
  const kept = new Set(media.map((image) => image.path))
  await removeImages(access, before?.media.map((image) => image.path).filter((path) => !kept.has(path)) ?? [])
  return id
}

export async function reschedulePost(access: Access, id: string, version: string, scheduledAt: string): Promise<void> {
  await call(access, 'reschedule_post', {
    p_actor: access.actor,
    p_post_id: id,
    p_version: version,
    p_scheduled_at: scheduledAt,
  })
}

export async function deletePost(access: Access, id: string, version: string): Promise<void> {
  const files = await call<string[]>(access, 'delete_post', {
    p_actor: access.actor,
    p_post_id: id,
    p_version: version,
  })
  await removeImages(access, files)
}

/** Only for a person: the type keeps the MCP server out. */
type PersonAccess = Access & { actor: 'person' }

export async function approvePost(access: PersonAccess, id: string, version: string): Promise<void> {
  await call(access, 'approve_post', { p_post_id: id, p_version: version })
}

export async function unapprovePost(access: PersonAccess, id: string, version: string): Promise<void> {
  await call(access, 'unapprove_post', { p_post_id: id, p_version: version })
}
