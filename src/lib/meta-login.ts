/**
 * Signing in to Meta with Facebook, to get the token of each page. Docs checked on 2026-12-30:
 * https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow
 */
import type { MetaClient } from './meta'
import type { Platform } from './post-rules'

const PERMISSIONS = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
]

export interface MetaPage {
  id: string
  name: string
  token: string
  canPublish: boolean
  instagram: { id: string; username: string } | null
}

export function dialogUrl(appId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
    scope: PERMISSIONS.join(','),
    // Without it, Facebook does not ask again for a permission refused in the past.
    auth_type: 'rerequest',
  })
  return `https://www.facebook.com/v27.0/dialog/oauth?${params}`
}

/** Returns a user token of about 60 days: the page tokens read with it have no fixed expiry. */
export async function exchangeCode(
  client: Pick<MetaClient, 'post'>,
  app: { id: string; secret: string },
  redirectUri: string,
  code: string,
): Promise<string> {
  // The docs show a GET: as a POST, the secret stays out of the address and so out of the logs.
  const credentials = { client_id: app.id, client_secret: app.secret }
  const short = await client.post<{ access_token: string }>('/oauth/access_token', {
    ...credentials,
    redirect_uri: redirectUri,
    code,
  })
  const long = await client.post<{ access_token: string }>('/oauth/access_token', {
    grant_type: 'fb_exchange_token',
    ...credentials,
    fb_exchange_token: short.access_token,
  })
  return long.access_token
}

export async function missingPermissions(client: Pick<MetaClient, 'get'>): Promise<string[]> {
  const { data } = await client.get<{ data: { permission: string; status: string }[] }>('/me/permissions')
  const granted = new Set(data.filter(({ status }) => status === 'granted').map(({ permission }) => permission))
  return PERMISSIONS.filter((permission) => !granted.has(permission))
}

interface PageRow {
  id: string
  name: string
  access_token: string
  tasks?: string[]
  instagram_business_account?: { id: string; username: string }
}

export async function listPages(client: Pick<MetaClient, 'get'>): Promise<MetaPage[]> {
  const pages: MetaPage[] = []
  let after: string | undefined
  do {
    const { data, paging } = await client.get<{
      data: PageRow[]
      paging?: { cursors?: { after?: string }; next?: string }
    }>('/me/accounts', {
      fields: 'id,name,access_token,tasks,instagram_business_account{id,username}',
      ...(after ? { after } : {}),
    })
    for (const page of data) {
      const instagram = page.instagram_business_account
      pages.push({
        id: page.id,
        name: page.name,
        token: page.access_token,
        canPublish: page.tasks?.includes('CREATE_CONTENT') ?? false,
        instagram: instagram ? { id: instagram.id, username: instagram.username } : null,
      })
    }
    after = paging?.next ? paging.cursors?.after : undefined
  } while (after)
  return pages
}

/**
 * Whether a page token still works, and until when. The client must use the token of the app.
 * https://developers.facebook.com/docs/graph-api/reference/debug_token/
 */
export async function inspectToken(
  client: Pick<MetaClient, 'get'>,
  token: string,
  platform: Platform,
): Promise<{ valid: boolean; expiresAt: string | null }> {
  const { data } = await client.get<{
    data: { is_valid: boolean; expires_at?: number; data_access_expires_at?: number }
  }>('/debug_token', { input_token: token })
  if (typeof data?.is_valid !== 'boolean') throw new Error('Meta did not say whether the token is valid')
  // Access to data ends 90 days after the person last used the app. The page permissions are exempt, but the
  // Instagram ones are not in that list: https://developers.facebook.com/docs/facebook-login/auth-vs-data
  const times = [data.expires_at, platform === 'instagram' ? data.data_access_expires_at : 0]
  const dates = times.filter((time) => time !== undefined && time > 0) as number[]
  return { valid: data.is_valid, expiresAt: dates.length ? new Date(Math.min(...dates) * 1000).toISOString() : null }
}
