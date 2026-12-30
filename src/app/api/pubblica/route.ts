import { after } from 'next/server'

import { sendAlerts } from '@/lib/alerts'
import { checkTokens } from '@/lib/channels'
import { publishDue } from '@/lib/publish'
import { verifyTimer } from '@/lib/session'

/** Shorter than the six minutes of a claim (claim_targets): an old run is always over before another takes its work. */
export const maxDuration = 300

/** Called every minute by the timer in the database (call_publisher), which does not wait for the end. */
export async function POST(request: Request): Promise<Response> {
  const access = verifyTimer(request)
  if (!access) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const appUrl = new URL(request.url).origin
  after(async () => {
    // The alerts come last, to include what has just gone wrong. If one step fails, the others still run.
    const steps = [() => publishDue(access), () => checkTokens(access), () => sendAlerts(access, appUrl)]
    for (const step of steps) {
      try {
        await step()
      } catch (error) {
        console.error(`Timer: ${(error as Error).message}`)
      }
    }
  })
  return Response.json({ started: true }, { status: 202 })
}
