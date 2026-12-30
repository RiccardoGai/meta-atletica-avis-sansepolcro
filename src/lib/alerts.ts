import 'server-only'

import { createTransport } from 'nodemailer'

import { alertEmail, type Alert } from './alert-email'
import { env } from './env'
import type { Access } from './session'
import { callDatabase } from './supabase'

const TIMEOUT_MS = 20_000

/** Sends the waiting alerts in one email. Those not confirmed are given again later by the database. */
export async function sendAlerts(access: Access & { actor: 'timer' }, appUrl: string): Promise<void> {
  const alerts = await callDatabase<Alert[]>(access, 'claim_alerts')
  if (!alerts.length) return
  const from = env('SMTP_USER')
  const transport = createTransport({
    host: env('SMTP_HOST'),
    port: 465,
    secure: true,
    auth: { user: from, pass: env('SMTP_PASSWORD') },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  })
  await transport.sendMail({
    from: { name: 'Post sui social', address: from },
    to: env('ALLOWED_EMAIL'),
    ...alertEmail(alerts, appUrl),
  })
  await callDatabase(access, 'confirm_alerts', { p_ids: alerts.map(({ id }) => id) })
}
