/**
 * Any program can register with the OAuth server and call itself "Claude": what cannot be faked
 * is the address that receives the access, so only the known ones are accepted.
 * https://claude.com/docs/connectors/building/authentication
 */
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']

export function isClaudeRedirect(uri: string): boolean {
  if (CLAUDE_CALLBACKS.includes(uri)) return true
  // Claude Code listens on this computer, on a port that changes every time.
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/callback$/.test(uri)
}

/** The consent page of a request, or null when the id is not valid. */
export function consentPath(authorizationId: unknown): string | null {
  return typeof authorizationId === 'string' && /^[\w-]{1,200}$/.test(authorizationId)
    ? `/oauth/consent?authorization_id=${authorizationId}`
    : null
}
