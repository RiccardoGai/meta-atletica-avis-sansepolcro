import 'server-only'

import { redirect } from 'next/navigation'
import { cache } from 'react'

import { isAuthorizedEmail } from './access'
import { env } from './env'
import { createSessionClient } from './supabase'

/**
 * Proof that the caller was checked, and who they are for the activity log.
 * Data functions ask for it as first argument, so none can be called without a check.
 */
export interface Access {
  actor: 'person' | 'claude'
}

export const getAuthorizedUser = cache(async () => {
  const supabase = await createSessionClient()
  // getUser() asks Supabase, so a revoked session stops working at once.
  const { data } = await supabase.auth.getUser()
  return data.user && isAuthorizedEmail(data.user.email, env('ALLOWED_EMAIL')) ? data.user : null
})

/** Every page and server action starts from here. */
export async function requireUser(): Promise<Access & { actor: 'person' }> {
  if (!(await getAuthorizedUser())) redirect('/accesso')
  return { actor: 'person' }
}
