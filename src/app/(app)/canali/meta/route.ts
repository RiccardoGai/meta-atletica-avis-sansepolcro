import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'

import { saveMetaLogin } from '@/lib/channels'
import { env } from '@/lib/env'
import { createMetaClient } from '@/lib/meta'
import { exchangeCode, missingPermissions } from '@/lib/meta-login'
import { requireUser } from '@/lib/session'

import { callbackUrl, STATE_COOKIE } from './callback'

/** Facebook sends the person back here, with a code to exchange for a token or with the refusal. */
export async function GET(request: NextRequest): Promise<Response> {
  const access = await requireUser()
  const cookieStore = await cookies()
  const expected = cookieStore.get(STATE_COOKIE)?.value
  cookieStore.delete({ name: STATE_COOKIE, path: '/canali' })

  const params = request.nextUrl.searchParams
  // Without this check, someone else could make the person connect an account that is not theirs.
  if (!expected || params.get('state') !== expected) redirect('/canali?esito=scaduto')
  const code = params.get('code')
  if (!code) redirect(`/canali?esito=${params.get('error') === 'access_denied' ? 'annullato' : 'errore'}`)

  let outcome: string
  try {
    const app = { id: env('META_ID_APP'), secret: env('META_APP_SECRET') }
    const token = await exchangeCode(createMetaClient(null), app, await callbackUrl(), code)
    const missing = await missingPermissions(createMetaClient(token))
    if (missing.length === 0) await saveMetaLogin(access, token)
    else console.error(`Meta sign-in without: ${missing.join(', ')}`)
    outcome = missing.length === 0 ? '/canali/collega' : '/canali?esito=permessi'
  } catch (error) {
    // Only the message: it never holds the token or the secret.
    console.error(`Meta sign-in failed: ${(error as Error).message}`)
    outcome = '/canali?esito=errore'
  }
  redirect(outcome)
}
