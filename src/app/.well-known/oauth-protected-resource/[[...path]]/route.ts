import { env } from '@/lib/env'

/** Tells Claude where to ask for access to the MCP server (RFC 9728). */
export function GET(request: Request): Response {
  return Response.json(
    {
      // Must be the exact address written in Claude.
      resource: new URL('/api/mcp', request.url).href,
      authorization_servers: [`${env('SUPABASE_URL')}/auth/v1`],
      bearer_methods_supported: ['header'],
    },
    { headers: { 'Access-Control-Allow-Origin': '*' } },
  )
}
