'use server'

import { randomBytes } from 'node:crypto'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { listBrandsWithChannels } from '@/lib/brands'
import { connectChannels, disconnectChannels, listLoginPages } from '@/lib/channels'
import { env, missingMetaEnv } from '@/lib/env'
import { dialogUrl } from '@/lib/meta-login'
import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'

import { callbackUrl, STATE_COOKIE } from './meta/callback'

/** Takes the access back from Claude: its tokens stop working at once. */
export async function disconnectClaude(formData: FormData): Promise<void> {
  await requireUser()
  const clientId = z.uuid().parse(formData.get('client_id'))
  const supabase = await createSessionClient()
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId })
  if (error) throw new Error(`Cannot revoke the access: ${error.message}`)
  revalidatePath('/canali')
}

/** Sends the person to Facebook, which comes back to ./meta/route.ts. */
export async function signInToMeta(): Promise<void> {
  await requireUser()
  if (missingMetaEnv().length > 0) redirect('/canali')
  const state = randomBytes(32).toString('base64url')
  const cookieStore = await cookies()
  cookieStore.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // Not "strict": the browser must send it when coming back from Facebook.
    sameSite: 'lax',
    path: '/canali',
    maxAge: 15 * 60,
  })
  redirect(dialogUrl(env('META_ID_APP'), await callbackUrl(), state))
}

/** Each field is a club, its value the id of a Facebook page, or empty to leave the club as it is. */
export async function confirmPages(formData: FormData): Promise<void> {
  const access = await requireUser()
  const [brands, pages] = await Promise.all([listBrandsWithChannels(access), listLoginPages(access)])
  if (!pages) redirect('/canali?esito=scaduto')

  const chosen = brands.flatMap((brand) => {
    const pageId = formData.get(`page-${brand.id}`)
    // Only a page that Meta has just listed: the form could have been changed.
    const page = pages.find(({ id, canPublish }) => id === pageId && canPublish)
    return page ? [{ brandId: brand.id, page }] : []
  })
  if (chosen.length === 0) redirect('/canali/collega?errore=nessuna')
  if (new Set(chosen.map(({ page }) => page.id)).size < chosen.length) redirect('/canali/collega?errore=doppia')
  if (!(await connectChannels(access, chosen))) redirect('/canali/collega?errore=occupata')
  revalidatePath('/', 'layout')
  redirect('/canali?esito=collegati')
}

export async function disconnectMeta(): Promise<void> {
  await disconnectChannels(await requireUser())
  revalidatePath('/', 'layout')
  redirect('/canali?esito=scollegati')
}
