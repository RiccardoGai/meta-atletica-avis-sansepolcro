/**
 * Signing in to Meta with Facebook, to get the token of each page. Docs checked on 2026-12-30:
 * https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow
 */
import type { MetaClient } from './meta'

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
