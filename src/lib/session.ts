import 'server-only'

import { redirect } from 'next/navigation'
import { cache } from 'react'

import { isAuthorizedEmail, isSameSecret } from './access'
import { env } from './env'
import { createSessionClient, createTokenClient } from './supabase'

/**
 * Proof that the caller was checked, and who they are for the activity log.
 * Data functions ask for it as first argument, so none can be called without a check.
 */
export interface Access {
  actor: 'person' | 'claude' | 'timer'
}

export const getAuthorizedUser = cache(async () => {
  const supabase = await createSessionClient()
  const { data } = await supabase.auth.getClaims()
  // A token given to Claude also belongs to the person: placed in a cookie, it must not open the app and approve posts.
  if (!data || data.claims.client_id) return null
  // getUser() asks Supabase, so a revoked session stops working at once.
  const { data: session } = await supabase.auth.getUser()
  return session.user && isAuthorizedEmail(session.user.email, env('ALLOWED_EMAIL')) ? session.user : null
})

/** Every page and server action starts from here. */
export async function requireUser(signInPath = '/accesso'): Promise<Access & { actor: 'person' }> {
  if (!(await getAuthorizedUser())) redirect(signInPath)
  return { actor: 'person' }
}

/** The same check for the MCP server: only a token that the person granted to an OAuth client. Null when refused. */
export async function verifyClaudeToken(token: string): Promise<(Access & { actor: 'claude' }) | null> {
  const auth = createTokenClient().auth
  const { data } = await auth.getClaims(token)
  if (!data?.claims.client_id) return null
  const { data: session } = await auth.getUser(token)
  return isAuthorizedEmail(session.user?.email, env('ALLOWED_EMAIL')) ? { actor: 'claude' } : null
}

/** The timer in the database proves who it is with a shared secret. Null when refused. */
export function verifyTimer(request: Request): (Access & { actor: 'timer' }) | null {
  const given = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  return given && isSameSecret(given, env('PUBLISH_SECRET')) ? { actor: 'timer' } : null
}
