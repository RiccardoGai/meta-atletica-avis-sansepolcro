import { createMcpHandler } from '@modelcontextprotocol/server'

import { createClaudeServer } from '@/lib/mcp'
import { verifyClaudeToken } from '@/lib/session'

async function handle(request: Request): Promise<Response> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const access = token ? await verifyClaudeToken(token) : null
  if (!access) {
    const metadata = new URL('/.well-known/oauth-protected-resource/api/mcp', request.url).href
    const reason = token ? 'error="invalid_token", ' : ''
    return Response.json(
      { error: token ? 'invalid_token' : 'unauthorized' },
      { status: 401, headers: { 'WWW-Authenticate': `Bearer ${reason}resource_metadata="${metadata}"` } },
    )
  }
  // One server per request: nothing is shared between callers.
  const { origin } = new URL(request.url)
  return createMcpHandler(() => createClaudeServer(access, origin)).fetch(request)
}

export { handle as DELETE, handle as GET, handle as POST }
