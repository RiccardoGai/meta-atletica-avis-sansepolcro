import 'server-only'

import { headers } from 'next/headers'

export const STATE_COOKIE = 'meta_state'

/** Where Facebook sends the person back. Meta accepts it only if it is listed in the app settings. */
export async function callbackUrl(): Promise<string> {
  const list = await headers()
  const host = list.get('x-forwarded-host') ?? list.get('host')
  return `${list.get('x-forwarded-proto') ?? 'http'}://${host}/canali/meta`
}
