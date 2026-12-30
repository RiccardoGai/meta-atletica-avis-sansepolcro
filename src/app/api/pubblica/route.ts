import { after } from 'next/server'

import { publishDue } from '@/lib/publish'
import { verifyTimer } from '@/lib/session'

/** Shorter than the six minutes of a claim (claim_targets): an old run is always over before another takes its work. */
export const maxDuration = 300

/** Called every minute by the timer in the database (call_publisher), which does not wait for the end. */
export async function POST(request: Request): Promise<Response> {
  const access = verifyTimer(request)
  if (!access) return Response.json({ error: 'unauthorized' }, { status: 401 })
  after(async () => {
    try {
      await publishDue(access)
    } catch (error) {
      console.error(`Publishing failed: ${(error as Error).message}`)
    }
  })
  return Response.json({ started: true }, { status: 202 })
}
