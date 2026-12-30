'use server'

import { redirect } from 'next/navigation'

import { isAuthorizedEmail } from '@/lib/access'
import { env } from '@/lib/env'
import { consentPath } from '@/lib/oauth'
import { createSessionClient } from '@/lib/supabase'

export interface SignInState {
  email: string
  error: string
}

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  // The same answer for a wrong email and a wrong password: it must not reveal which email is the right one.
  const refused = { email, error: 'Email o password non corretti.' }
  if (!isAuthorizedEmail(email, env('ALLOWED_EMAIL'))) return refused

  const supabase = await createSessionClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error?.code === 'invalid_credentials') return refused
  if (error) return { email, error: 'Accesso non riuscito. Riprova tra qualche minuto.' }
  redirect(consentPath(formData.get('authorization_id')) ?? '/')
}

export async function signOut() {
  const supabase = await createSessionClient()
  await supabase.auth.signOut()
  redirect('/accesso')
}
