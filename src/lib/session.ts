import 'server-only'

import { redirect } from 'next/navigation'
import { cache } from 'react'

import { isAuthorizedEmail } from './access'
import { env } from './env'
import { createSessionClient } from './supabase'

export const getAuthorizedUser = cache(async () => {
  const supabase = await createSessionClient()
  // getUser() asks Supabase, so a revoked session stops working at once.
  const { data } = await supabase.auth.getUser()
  return data.user && isAuthorizedEmail(data.user.email, env('ALLOWED_EMAIL')) ? data.user : null
})

/** Every page, action and data function starts from here. */
export async function requireUser() {
  const user = await getAuthorizedUser()
  if (!user) redirect('/accesso')
  return user
}
