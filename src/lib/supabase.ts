import 'server-only'

import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

import { env } from './env'
import type { Access } from './session'

/** Only for signing in and out and for knowing who is asking. It cannot read any table. */
export async function createSessionClient() {
  const cookieStore = await cookies()
  return createServerClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options)
        } catch {
          // Server Components cannot write cookies: src/proxy.ts refreshes the session before they run.
        }
      },
    },
  })
}

/** Only for checking the tokens that arrive in a request header. */
export function createTokenClient() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** Runs a function of the database. */
export async function callDatabase<T>(access: Access, name: string, params: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await createAdminClient(access).rpc(name, params)
  if (error) throw new Error(`${name} failed: ${error.message}`)
  return data as T
}

/** Full access to the data: the argument proves that the caller was checked. */
export function createAdminClient(_access: Access) {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
