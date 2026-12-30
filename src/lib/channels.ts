import 'server-only'

import { env } from './env'
import { createMetaClient } from './meta'
import { inspectToken, listPages, type MetaPage } from './meta-login'
import type { Platform } from './post-rules'
import type { Access } from './session'
import { callDatabase, createAdminClient } from './supabase'
import { decryptToken, encryptToken } from './token-crypto'

/** Connecting a channel decides where posts go: only the person can do it. */
type PersonAccess = Access & { actor: 'person' }

const LOGIN_MINUTES = 15

/** Keeps the sign-in to Meta while the person matches the pages with the clubs. */
export async function saveMetaLogin(access: PersonAccess, userToken: string): Promise<void> {
  const { error } = await createAdminClient(access)
    .from('meta_login')
    .upsert({
      id: true,
      token_encrypted: encryptToken(userToken, 'login', env('TOKEN_ENCRYPTION_KEY')),
      created_at: new Date().toISOString(),
    })
  if (error) throw new Error(`Cannot save the sign-in to Meta: ${error.message}`)
}

/** The pages of whoever just signed in to Meta, or null when there is no recent sign-in. They include the tokens. */
export async function listLoginPages(access: PersonAccess): Promise<MetaPage[] | null> {
  const table = () => createAdminClient(access).from('meta_login')
  const { data, error } = await table().select('token_encrypted, created_at').maybeSingle()
  if (error) throw new Error(`Cannot read the sign-in to Meta: ${error.message}`)
  if (!data) return null
  if (Date.now() - Date.parse(data.created_at) > LOGIN_MINUTES * 60_000) {
    await table().delete().eq('id', true)
    return null
  }
  return listPages(createMetaClient(decryptToken(data.token_encrypted, 'login', env('TOKEN_ENCRYPTION_KEY'))))
}

/**
 * Connects the Facebook page and its Instagram profile to each given club, all or none.
 * Returns false when a page already belongs to a club that is not in the list.
 */
export async function connectChannels(
  access: PersonAccess,
  pages: { brandId: string; page: MetaPage }[],
): Promise<boolean> {
  const client = createAdminClient(access)
  const { data: channels, error: readError } = await client.from('channels').select('id, brand_id, platform')
  if (readError) throw new Error(`Cannot read the channels: ${readError.message}`)

  const entries = pages.flatMap(({ brandId, page }) =>
    channels
      .filter((channel) => channel.brand_id === brandId)
      .map((channel) => {
        const target =
          channel.platform === 'facebook'
            ? { id: page.id, name: page.name }
            : page.instagram && { id: page.instagram.id, name: `@${page.instagram.username}` }
        return {
          id: channel.id,
          meta_id: target?.id ?? null,
          meta_name: target?.name ?? null,
          // Instagram is used with the token of its page.
          token: target && encryptToken(page.token, `channel:${channel.id}`, env('TOKEN_ENCRYPTION_KEY')),
        }
      }),
  )
  const { error } = await client.rpc('connect_channels', { p_channels: entries })
  if (error?.code === '23505') return false
  if (error) throw new Error(`Cannot connect the channels: ${error.message}`)
  return true
}

export async function disconnectChannels(access: PersonAccess): Promise<void> {
  const { error } = await createAdminClient(access).rpc('disconnect_channels')
  if (error) throw new Error(`Cannot disconnect the channels: ${error.message}`)
}

/** Asks Meta, once a day for each channel, whether its token still works. A refused one shows on the channel. */
export async function checkTokens(access: Access & { actor: 'timer' }): Promise<void> {
  const checks = await callDatabase<{ channelId: string; platform: Platform; token: string }[]>(
    access,
    'claim_token_checks',
  )
  if (!checks.length) return
  const client = createMetaClient(`${env('META_ID_APP')}|${env('META_APP_SECRET')}`)
  await Promise.all(
    checks.map(async ({ channelId, platform, token }) => {
      try {
        const plain = decryptToken(token, `channel:${channelId}`, env('TOKEN_ENCRYPTION_KEY'))
        const { valid, expiresAt } = await inspectToken(client, plain, platform)
        await callDatabase(access, 'save_token_check', {
          p_channel_id: channelId,
          p_token: token,
          p_valid: valid,
          p_expires_at: expiresAt,
        })
      } catch (error) {
        // No answer says nothing about the token: the database asks again in an hour.
        console.error(`Token check of ${channelId} failed: ${(error as Error).message}`)
      }
    }),
  )
}
