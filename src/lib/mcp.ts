import 'server-only'

import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { listBrandsWithChannels } from './brands'
import { createUpload, processUpload, removeImages } from './images'
import { approvalProblems, displayStatus, MAX_IMAGES } from './post-rules'
import {
  deletePost,
  getPost,
  listPosts,
  PostError,
  reschedulePost,
  savePost,
  type Post,
  type PostInput,
  type PostSummary,
} from './posts'
import type { Access } from './session'
import { addDays, isDay, romeToUtc, today, toRomeLocal } from './time'

const INSTRUCTIONS = `Prepares Instagram and Facebook posts for two Italian sports clubs. Everything saved here is a draft:
only the person can approve a post, in the app, and there is no tool for it. After saving, give the person the app_url.

- Write captions in Italian. Always be sure which club the post is for: call list_brands and ask if it is not clear.
- Dates are Italian time (Europe/Rome), written as 2026-10-25T18:30, with no offset.
- Every change needs the "version" of the post you last read. If it is refused as outdated, read the post again.
- Images: call create_upload_url, send the file to upload_url with an HTTP PUT, then attach_media.
- "missing_before_approval" lists what the person would still have to complete: fix it when you can.`

/** A refusal that Claude can understand and act on, as opposed to a fault. */
class ToolError extends Error {}

const POST_ERRORS: Record<PostError['code'], string> = {
  stale: 'The post has changed since you read it. Call get_post again and check the changes before retrying.',
  not_found: 'There is no post with this id.',
  frozen: 'The post is being published or is already out: it cannot be changed.',
  not_draft: 'Only drafts can be changed from here. The person can put the post back to draft in the app.',
  incomplete: 'The post is not complete.',
  not_connected: 'A channel of the post is not connected.',
  not_error: 'The post has no error.',
}

const id = z.uuid().describe('Post id')
const version = z.string().max(40).describe('The version returned with the post you last read')
const type = z
  .enum(['single', 'carousel', 'story'])
  .describe('single: 1 image. carousel: 2 to 20. story: 1 to 20, published in order one after the other')
const channels = z.array(z.enum(['facebook', 'instagram'])).max(2)
const caption = z.string().max(20_000).describe('Text of the post, in Italian. Stories are published without it')
const localDate = z.string().describe('Italian time, e.g. 2026-10-25T18:30')
const altText = z.string().max(1000).describe('Description of the image, in Italian, for people who cannot see it')

function parseDate(value: string): string {
  const date = romeToUtc(value)
  if (!date) throw new ToolError(`"${value}" is not a valid Italian time. Use the form 2026-10-25T18:30.`)
  return date
}

export function createClaudeServer(access: Access & { actor: 'claude' }, appOrigin: string): McpServer {
  const server = new McpServer({ name: 'social-altotevere-avis', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  async function run(action: () => Promise<object>) {
    const text = (value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }]
    try {
      return { content: text(await action()) }
    } catch (error) {
      const known = error instanceof PostError ? POST_ERRORS[error.code] : error instanceof ToolError && error.message
      if (!known) console.error(error)
      return { content: text({ error: known || 'Something went wrong in the app. Try again later.' }), isError: true }
    }
  }

  const summary = (post: PostSummary) => ({
    id: post.id,
    version: post.updatedAt,
    brand_id: post.brandId,
    type: post.type,
    status: displayStatus(post),
    scheduled_at: post.scheduledAt && toRomeLocal(post.scheduledAt),
    channels: post.platforms,
    caption: post.caption,
    app_url: `${appOrigin}/post/${post.id}`,
  })
  const full = (post: Post) => ({
    ...summary(post),
    errors: post.targets.flatMap(({ platform, error }) => (error ? [{ channel: platform, error }] : [])),
    images: post.media.map(({ path, alt, width, height, url }) => ({ path, alt_text: alt, width, height, url })),
    missing_before_approval: post.status === 'draft' ? approvalProblems(post) : [],
  })

  async function readPost(postId: string): Promise<Post> {
    const post = await getPost(access, postId)
    if (!post) throw new PostError('not_found')
    return post
  }

  /** An approval belongs to the person, so Claude never touches an approved post. A later approval changes the version. */
  async function readDraft(postId: string, expected: string): Promise<Post> {
    const post = await readPost(postId)
    if (post.frozen) throw new PostError('frozen')
    if (post.status !== 'draft') throw new PostError('not_draft')
    if (post.updatedAt !== expected) throw new PostError('stale')
    return post
  }

  async function checkBrand(brandId: string): Promise<void> {
    const brands = await listBrandsWithChannels(access)
    if (!brands.some((brand) => brand.id === brandId)) {
      throw new ToolError(`Unknown brand_id. Use one of: ${brands.map((brand) => brand.id).join(', ')}.`)
    }
  }

  const save = async (input: PostInput, existing?: Post) =>
    full(await readPost(await savePost(access, input, existing && { id: existing.id, version: existing.updatedAt })))

  const reading = { readOnlyHint: true, openWorldHint: false }
  const writing = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }

  server.registerTool(
    'list_brands',
    { description: 'The two clubs and their channels.', inputSchema: z.object({}), annotations: reading },
    () =>
      run(async () => ({
        brands: (await listBrandsWithChannels(access)).map((brand) => ({
          id: brand.id,
          name: brand.name,
          channels: brand.channels.map(({ platform, status }) => ({ platform, status })),
        })),
      })),
  )

  server.registerTool(
    'list_posts',
    {
      description:
        'Posts of any status scheduled between two days, both included, plus the drafts without a date. By default, the next 60 days.',
      inputSchema: z.object({
        brand_id: z.string().optional(),
        from: z.string().optional().describe('First day, e.g. 2026-10-01'),
        to: z.string().optional().describe('Last day, e.g. 2026-10-31'),
      }),
      annotations: reading,
    },
    (args) =>
      run(async () => {
        const from = args.from ?? today()
        const to = args.to ?? (isDay(from) ? addDays(from, 60) : from)
        if (!isDay(from) || !isDay(to)) throw new ToolError('Days must be written as 2026-10-25.')
        if (args.brand_id) await checkBrand(args.brand_id)
        const [posts, undated] = await Promise.all([
          listPosts(access, {
            brandId: args.brand_id,
            from: parseDate(`${from}T00:00`),
            to: parseDate(`${addDays(to, 1)}T00:00`),
          }),
          listPosts(access, { brandId: args.brand_id, undated: true }),
        ])
        return { from, to, posts: posts.map(summary), without_date: undated.map(summary) }
      }),
  )

  server.registerTool(
    'get_post',
    {
      description: 'One post with its images. Image addresses last one hour.',
      inputSchema: z.object({ id }),
      annotations: reading,
    },
    (args) => run(async () => full(await readPost(args.id))),
  )

  server.registerTool(
    'create_draft',
    {
      description: 'Creates a draft without images: add them with attach_media.',
      inputSchema: z.object({
        brand_id: z.string().describe('From list_brands'),
        type,
        channels: channels.min(1),
        caption,
        scheduled_at: localDate.optional(),
      }),
      annotations: writing,
    },
    (args) =>
      run(async () => {
        await checkBrand(args.brand_id)
        return save({
          brandId: args.brand_id,
          type: args.type,
          platforms: args.channels,
          caption: args.caption,
          scheduledAt: args.scheduled_at === undefined ? null : parseDate(args.scheduled_at),
          media: [],
        })
      }),
  )

  server.registerTool(
    'update_draft',
    {
      description: 'Changes a draft. Only the fields given change.',
      inputSchema: z.object({
        id,
        version,
        brand_id: z.string().optional(),
        type: type.optional(),
        channels: channels.optional(),
        caption: caption.optional(),
        images: z
          .array(z.object({ path: z.string(), alt_text: altText.optional() }))
          .max(MAX_IMAGES)
          .optional()
          .describe(
            'The images to keep, in order, with the path from get_post. Those left out are deleted for good. New ones need attach_media',
          ),
      }),
      annotations: { ...writing, destructiveHint: true },
    },
    (args) =>
      run(async () => {
        const post = await readDraft(args.id, args.version)
        if (args.brand_id) await checkBrand(args.brand_id)
        const current = new Map(post.media.map((image) => [image.path, image]))
        const paths = args.images?.map((image) => image.path) ?? []
        if (new Set(paths).size !== paths.length || paths.some((path) => !current.has(path))) {
          throw new ToolError('"images" can only list, once each, images already in this post.')
        }
        return save(
          {
            brandId: args.brand_id ?? post.brandId,
            type: args.type ?? post.type,
            platforms: args.channels ?? post.platforms,
            caption: args.caption ?? post.caption,
            scheduledAt: post.scheduledAt,
            media:
              args.images?.map(({ path, alt_text: alt }) => ({ path, alt: alt ?? current.get(path)!.alt })) ??
              post.media,
          },
          post,
        )
      }),
  )

  server.registerTool(
    'propose_schedule',
    {
      description: 'Sets the date of a draft. It goes out only if the person approves it.',
      inputSchema: z.object({ id, version, scheduled_at: localDate }),
      annotations: { ...writing, idempotentHint: true },
    },
    (args) =>
      run(async () => {
        const scheduledAt = parseDate(args.scheduled_at)
        await readDraft(args.id, args.version)
        await reschedulePost(access, args.id, args.version, scheduledAt)
        return full(await readPost(args.id))
      }),
  )

  server.registerTool(
    'delete_draft',
    {
      description: 'Deletes a draft and its images for good. Only when the person asks for it.',
      inputSchema: z.object({ id, version }),
      annotations: { ...writing, destructiveHint: true },
    },
    (args) =>
      run(async () => {
        await deletePost(access, args.id, args.version)
        return { deleted: args.id }
      }),
  )

  server.registerTool(
    'create_upload_url',
    {
      description:
        'A one-time address for one image (JPEG, PNG or WebP, up to 25 MB, at least 320 px wide). Send the file with PUT and its Content-Type, e.g. curl -X PUT -H "Content-Type: image/png" --data-binary @photo.png "<upload_url>", then pass upload_id to attach_media. Best sizes: 1080x1350, or 1080x1920 for stories.',
      inputSchema: z.object({}),
      annotations: writing,
    },
    () =>
      run(async () => {
        const { path, uploadUrl } = await createUpload(access)
        return { upload_id: path, upload_url: uploadUrl }
      }),
  )

  server.registerTool(
    'attach_media',
    {
      description: 'Adds uploaded images at the end of a draft, in the order given. They are converted to JPEG.',
      inputSchema: z.object({
        id,
        version,
        images: z
          .array(z.object({ upload_id: z.string(), alt_text: altText.optional() }))
          .min(1)
          .max(MAX_IMAGES),
      }),
      annotations: writing,
    },
    (args) =>
      run(async () => {
        const post = await readDraft(args.id, args.version)
        if (post.media.length + args.images.length > MAX_IMAGES) {
          throw new ToolError(`A post can have at most ${MAX_IMAGES} images.`)
        }
        const added: { path: string; alt: string }[] = []
        try {
          for (const { upload_id: uploadId, alt_text: alt } of args.images) {
            const image = await processUpload(access, uploadId)
            if (!image) {
              throw new ToolError(
                `${uploadId} is missing or is not a usable image: ask for a new address and upload it again.`,
              )
            }
            added.push({ path: image.path, alt: alt ?? '' })
          }
          await savePost(
            access,
            { ...post, media: [...post.media, ...added] },
            { id: post.id, version: post.updatedAt },
          )
        } catch (error) {
          await removeImages(
            access,
            added.map((image) => image.path),
          )
          throw error
        }
        return full(await readPost(post.id))
      }),
  )

  return server
}
