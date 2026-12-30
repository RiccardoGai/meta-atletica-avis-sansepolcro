/**
 * How each platform publishes. Everything is prepared on Meta first, invisible to everyone; then one single request
 * makes it public. Docs checked on 2026-12-30:
 * https://developers.facebook.com/docs/instagram-platform/content-publishing
 * https://developers.facebook.com/docs/graph-api/reference/page/photos/ and https://developers.facebook.com/docs/page-stories-api
 */
import type { MetaClient } from './meta'
import type { Platform } from './post-rules'

/** What one request makes public: a post with its images, or one image of a story. */
export interface Unit {
  kind: 'post' | 'story'
  caption: string
  images: { url: string; alt: string }[]
}

export type Found =
  | { published: true; id: string | null }
  /** `certain`: Meta says so itself, instead of us not finding it. `usable`: what was prepared can still be sent. */
  | { published: false; certain: boolean; usable: boolean }

export interface Publisher {
  /** Prepares the next piece and returns its id, or null when nothing is left to prepare. */
  prepareNext(client: MetaClient, accountId: string, unit: Unit, uploads: string[]): Promise<string | null>
  readiness(client: MetaClient, uploads: string[]): Promise<'ready' | 'wait' | 'broken'>
  /** The only request that makes something public. Returns the id of the post. */
  send(client: MetaClient, accountId: string, unit: Unit, uploads: string[]): Promise<string>
  /** After a request without a clear answer: did it go out? */
  find(client: MetaClient, accountId: string, unit: Unit, uploads: string[], since: Date): Promise<Found>
}

const facebook: Publisher = {
  async prepareNext(client, pageId, unit, uploads) {
    const image = unit.images[uploads.length]
    if (!image) return null
    return (await client.post<{ id: string }>(`/${pageId}/photos`, { url: image.url, published: 'false' })).id
  },

  readiness: async () => 'ready',

  async send(client, pageId, unit, uploads) {
    if (unit.kind === 'story') {
      const story = await client.post<{ post_id: string }>(`/${pageId}/photo_stories`, { photo_id: uploads[0] })
      return story.post_id
    }
    const photos = uploads.map((id, index) => [`attached_media[${index}]`, JSON.stringify({ media_fbid: id })])
    const post = await client.post<{ id: string }>(`/${pageId}/feed`, {
      message: unit.caption,
      ...Object.fromEntries(photos),
    })
    return post.id
  },

  async find(client, pageId, unit, uploads, since) {
    // Some margin, in case Meta's clock is not the same as ours.
    const from = String(Math.floor(since.getTime() / 1000) - 300)
    const absent = { published: false, certain: false, usable: false } as const
    if (unit.kind === 'story') {
      const { data } = await client.get<{ data: { post_id: string; media_id: string }[] }>(`/${pageId}/stories`, {
        fields: 'post_id,media_id',
        since: from,
      })
      const story = data.find((item) => String(item.media_id) === uploads[0])
      return story ? { published: true, id: story.post_id } : absent
    }
    const { data } = await client.get<{ data: FacebookPost[] }>(`/${pageId}/published_posts`, {
      fields: 'id,attachments{target{id},subattachments{target{id}}}',
      since: from,
      limit: '100',
    })
    const post = data.find((item) =>
      item.attachments?.data.some(
        ({ target, subattachments }) =>
          uploads.includes(target?.id ?? '') ||
          subattachments?.data.some((photo) => uploads.includes(photo.target?.id ?? '')),
      ),
    )
    return post ? { published: true, id: post.id } : absent
  },
}

interface FacebookPost {
  id: string
  attachments?: {
    data: { target?: { id: string }; subattachments?: { data: { target?: { id: string } }[] } }[]
  }
}

type ContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED'

/** The last container is the one to publish: in a carousel, it holds the others. */
async function containerStatus(client: MetaClient, uploads: string[]): Promise<ContainerStatus> {
  const answer = await client.get<{ status_code: ContainerStatus }>(`/${uploads.at(-1)}`, { fields: 'status_code' })
  return answer.status_code
}

const instagram: Publisher = {
  async prepareNext(client, profileId, unit, uploads) {
    const create = async (params: Record<string, string>) =>
      (await client.post<{ id: string }>(`/${profileId}/media`, params)).id
    const image = unit.images[uploads.length]
    const altText: Record<string, string> = image?.alt ? { alt_text: image.alt } : {}

    if (unit.kind === 'story') return image ? create({ image_url: image.url, media_type: 'STORIES' }) : null
    if (unit.images.length === 1) {
      return image ? create({ image_url: image.url, caption: unit.caption, ...altText }) : null
    }
    if (image) return create({ image_url: image.url, is_carousel_item: 'true', ...altText })
    if (uploads.length > unit.images.length) return null
    return create({ media_type: 'CAROUSEL', children: uploads.join(','), caption: unit.caption })
  },

  async readiness(client, uploads) {
    const status = await containerStatus(client, uploads)
    if (status === 'FINISHED') return 'ready'
    return status === 'IN_PROGRESS' ? 'wait' : 'broken'
  },

  async send(client, profileId, _unit, uploads) {
    return (await client.post<{ id: string }>(`/${profileId}/media_publish`, { creation_id: uploads.at(-1)! })).id
  },

  async find(client, _profileId, _unit, uploads) {
    const status = await containerStatus(client, uploads)
    // The container does not say the id of the post, which only serves as a reference.
    if (status === 'PUBLISHED') return { published: true, id: null }
    return { published: false, certain: status !== 'IN_PROGRESS', usable: status === 'FINISHED' }
  },
}

export const PUBLISHERS: Record<Platform, Publisher> = { facebook, instagram }
