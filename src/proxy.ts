import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import { env } from '@/lib/env'

/**
 * Keeps the session cookies fresh and sends signed-out visitors to the sign-in page.
 * It is only a first filter: the real check is requireUser(), next to the data.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(env('SUPABASE_URL'), env('SUPABASE_PUBLISHABLE_KEY'), {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options)
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
      },
    },
  })

  const { data } = await supabase.auth.getClaims()
  if (!data && request.nextUrl.pathname !== '/accesso') {
    const signIn = new URL('/accesso', request.url)
    // Claude's request for access comes back after signing in.
    const authorizationId = request.nextUrl.searchParams.get('authorization_id')
    if (request.nextUrl.pathname === '/oauth/consent' && authorizationId) {
      signIn.searchParams.set('authorization_id', authorizationId)
    }
    return NextResponse.redirect(signIn)
  }
  return response
}

export const config = {
  // The privacy page is public.
  // The MCP server, its metadata and the timer have no cookies: they check the token themselves (src/app/api).
  matcher: [
    '/((?!_next/static|_next/image|brands/|icon1.png|icon2.png|apple-icon.png|privacy$|api/mcp$|api/pubblica$|\\.well-known/oauth-protected-resource).*)',
  ],
}
