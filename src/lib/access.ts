/** The app has a single user: only the configured email may enter. */
export function isAuthorizedEmail(email: string | undefined, allowed: string | undefined): boolean {
  const normalize = (value: string | undefined) => value?.trim().toLowerCase() ?? ''
  return normalize(allowed) !== '' && normalize(email) === normalize(allowed)
}
