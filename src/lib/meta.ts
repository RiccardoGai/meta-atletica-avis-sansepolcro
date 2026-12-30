/** Minimal Graph API client. Docs checked on 2026-12-29. */
const GRAPH_URL = 'https://graph.facebook.com/v27.0'
const REQUEST_TIMEOUT_MS = 60_000

// https://developers.facebook.com/docs/graph-api/guides/error-handling and, for the negative codes and 9007,
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/error-codes
const TOKEN_CODES = [102, 190]
const FAULT_CODES = [1, 2, -1, -2]
const LATER_CODES = [4, 17, 32, 341, 613, 80001, 80002, 9007]
const INSTAGRAM_PUBLISH_FAULT = 2207008

type Params = Record<string, string>
type Fetch = typeof fetch

export interface MetaClient {
  get<T>(path: string, params?: Params): Promise<T>
  post<T>(path: string, params: Params): Promise<T>
}

export class MetaError extends Error {
  /** True when Meta may have carried out the request anyway: check there before trying again. */
  uncertain: boolean
  /** True when the same request may work later. */
  retryable: boolean
  /** True when the channel has to be connected again. */
  tokenRefused: boolean

  constructor(
    message: string,
    options: { status?: number; code?: number; subcode?: number; isPost?: boolean; noAnswer?: boolean } = {},
  ) {
    super(message)
    this.name = 'MetaError'
    const { status = 0, code = 0, subcode, isPost = false, noAnswer = false } = options
    const fault = noAnswer || status >= 500 || FAULT_CODES.includes(code) || subcode === INSTAGRAM_PUBLISH_FAULT
    this.uncertain = isPost && fault
    this.retryable = fault || LATER_CODES.includes(code)
    this.tokenRefused = TOKEN_CODES.includes(code)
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
      throw new MetaError(`${method} ${path}: no valid answer (${(error as Error).message})`, {
        isPost,
        noAnswer: true,
      })
    }

    if (!response.ok || data.error) {
      const { message = 'unknown error', code, error_subcode: subcode, error_user_msg: detail } = data.error ?? {}
      const codes = [code, subcode].filter(Boolean).join('/')
      throw new MetaError(`${method} ${path}: HTTP ${response.status}, ${message} (${codes}) ${detail ?? ''}`.trim(), {
        status: response.status,
        code,
        subcode,
        isPost,
      })
    }
    return data
  }

  return {
    get: (path, params = {}) => request('GET', path, params),
    post: (path, params) => request('POST', path, params),
  }
}
