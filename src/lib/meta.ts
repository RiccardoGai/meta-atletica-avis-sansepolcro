/** Minimal Graph API client. Docs checked on 2026-12-29. */
const GRAPH_URL = 'https://graph.facebook.com/v27.0'
const REQUEST_TIMEOUT_MS = 60_000

// Meta recommends one status check per minute, for no more than five minutes.
const POLL_INTERVAL_MS = 60_000
const MAX_POLLS = 6

type Params = Record<string, string>
type Fetch = typeof fetch

export interface PhotoPost {
  imageUrl: string
  caption: string
  altText?: string
}

export interface MetaClient {
  get<T>(path: string, params?: Params): Promise<T>
  post<T>(path: string, params: Params): Promise<T>
}

export class MetaError extends Error {
  code: number | undefined
  /** True when Meta may have carried out the request anyway: check there before trying again. */
  uncertain: boolean

  constructor(message: string, options: { code?: number; uncertain?: boolean } = {}) {
    super(message)
    this.name = 'MetaError'
    this.code = options.code
    this.uncertain = options.uncertain ?? false
  }
}

/** The token is null only for the requests that ask for one. */
export function createMetaClient(token: string | null, fetchFn: Fetch = fetch): MetaClient {
  async function request<T>(method: 'GET' | 'POST', path: string, params: Params): Promise<T> {
    const query = new URLSearchParams(params)
    const isPost = method === 'POST'
    const url = `${GRAPH_URL}${path}${!isPost && query.size > 0 ? `?${query}` : ''}`

    let response: Response
    let data
    try {
      response = await fetchFn(url, {
        method,
        // In the header, so the token never ends up in a logged URL.
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: isPost ? query : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      data = await response.json()
    } catch (error) {
      throw new MetaError(`${method} ${path}: no valid answer (${(error as Error).message})`, { uncertain: isPost })
    }

    if (!response.ok || data.error) {
      const { message = 'unknown error', code, error_subcode: subcode, error_user_msg: detail } = data.error ?? {}
      const codes = [code, subcode].filter(Boolean).join('/')
      throw new MetaError(`${method} ${path}: HTTP ${response.status}, ${message} (${codes}) ${detail ?? ''}`.trim(), {
        code,
        uncertain: isPost && response.status >= 500,
      })
    }
    return data
  }

  return {
    get: (path, params = {}) => request('GET', path, params),
    post: (path, params) => request('POST', path, params),
  }
}

/** Publishes one photo on a Page and returns the post id. Needs the Page token. */
export async function publishToFacebook(client: MetaClient, pageId: string, post: PhotoPost): Promise<string> {
  const photo = await client.post<{ id: string; post_id?: string }>(`/${pageId}/photos`, {
    url: post.imageUrl,
    caption: post.caption,
  })
  return photo.post_id ?? photo.id
}

/** Uploads one photo to a Page without publishing it: Meta drops it after about 24 hours. */
export async function draftOnFacebook(client: MetaClient, pageId: string, post: PhotoPost): Promise<string> {
  const photo = await client.post<{ id: string }>(`/${pageId}/photos`, {
    url: post.imageUrl,
    caption: post.caption,
    published: 'false',
  })
  return photo.id
}

/** Prepares an Instagram container and returns its id. Nothing goes out until media_publish; it expires after 24 hours. */
export async function draftOnInstagram(
  client: MetaClient,
  instagramId: string,
  post: PhotoPost,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<string> {
  const container = await client.post<{ id: string }>(`/${instagramId}/media`, {
    image_url: post.imageUrl,
    caption: post.caption,
    ...(post.altText ? { alt_text: post.altText } : {}),
  })

  for (let poll = 1; ; poll++) {
    const { status_code: code, status } = await client.get<{ status_code: string; status?: string }>(
      `/${container.id}`,
      { fields: 'status_code,status' },
    )
    if (code === 'FINISHED') break
    if (code !== 'IN_PROGRESS' || poll === MAX_POLLS) {
      throw new MetaError(`Instagram container not ready: ${code} ${status ?? ''}`.trim())
    }
    await wait(POLL_INTERVAL_MS)
  }

  return container.id
}

/** Publishes one photo on Instagram and returns the media id. */
export async function publishToInstagram(
  client: MetaClient,
  instagramId: string,
  post: PhotoPost,
  wait?: (ms: number) => Promise<unknown>,
): Promise<string> {
  const containerId = await draftOnInstagram(client, instagramId, post, wait)
  const media = await client.post<{ id: string }>(`/${instagramId}/media_publish`, { creation_id: containerId })
  return media.id
}

/** Returns the problem in Italian, or null when Meta should be able to use the image. */
export async function checkImage(imageUrl: string, fetchFn: Fetch = fetch): Promise<string | null> {
  if (!imageUrl.startsWith('https://')) return "L'immagine deve avere un indirizzo https:// pubblico."
  let response: Response
  try {
    response = await fetchFn(imageUrl, { method: 'HEAD', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch {
    return "L'immagine non è raggiungibile."
  }
  if (!response.ok) return `L'immagine non è raggiungibile (HTTP ${response.status}).`
  const type = response.headers.get('content-type') ?? 'sconosciuto'
  return type.startsWith('image/jpeg') ? null : `L'immagine deve essere JPEG, invece è: ${type}.`
}
