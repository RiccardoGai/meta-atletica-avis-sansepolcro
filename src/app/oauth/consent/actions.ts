'use server'

import { redirect } from 'next/navigation'

import { consentPath, isClaudeRedirect } from '@/lib/oauth'
import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'

export async function decide(formData: FormData): Promise<void> {
  await requireUser()
  const id = formData.get('authorization_id')
  const page = consentPath(id)
  if (!page) redirect('/')

  const { oauth } = (await createSessionClient()).auth
  const { data: details } = await oauth.getAuthorizationDetails(String(id))
  // Checked again here: the page may have been bypassed.
  const allowed =
    formData.get('decision') === 'approve' &&
    details !== null &&
    'authorization_id' in details &&
    isClaudeRedirect(details.redirect_uri)

  const options = { skipBrowserRedirect: true }
  const { data } = allowed
    ? await oauth.approveAuthorization(String(id), options)
    : await oauth.denyAuthorization(String(id), options)
  redirect(data?.redirect_url ?? page)
}
