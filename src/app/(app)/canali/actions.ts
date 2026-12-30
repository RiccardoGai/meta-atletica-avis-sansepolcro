'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'

/** Takes the access back from Claude: its tokens stop working at once. */
export async function disconnectClaude(formData: FormData): Promise<void> {
  await requireUser()
  const clientId = z.uuid().parse(formData.get('client_id'))
  const supabase = await createSessionClient()
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId })
  if (error) throw new Error(`Cannot revoke the access: ${error.message}`)
  revalidatePath('/canali')
}
