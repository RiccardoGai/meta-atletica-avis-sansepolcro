import { createHash, timingSafeEqual } from 'node:crypto'

/** Compares two secrets without telling, by the time it takes, how much of them is the same. */
export function isSameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return expected !== '' && timingSafeEqual(digest(given), digest(expected))
}

/** The app has a single user: only the configured email may enter. */
export function isAuthorizedEmail(email: string | undefined, allowed: string | undefined): boolean {
  const normalize = (value: string | undefined) => value?.trim().toLowerCase() ?? ''
  return normalize(allowed) !== '' && normalize(email) === normalize(allowed)
}
