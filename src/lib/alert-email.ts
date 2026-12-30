/** The words of the alerts. No server code here, so that it can be tested. */
import { PLATFORM_LABELS, publishErrorText, type Platform } from './post-rules.ts'
import { formatDateTime } from './time.ts'

export interface Alert {
  id: string
  kind: 'post_failed' | 'channel_error' | 'channel_expiring'
  brand: string
  platform: Platform
  error: string | null
  expiresAt: string | null
  postId: string | null
  caption: string | null
  scheduledAt: string | null
}

const CAPTION_LENGTH = 80

export function alertEmail(alerts: Alert[], appUrl: string): { subject: string; text: string } {
  const [first] = alerts
  const subject =
    alerts.length === 1
      ? `${title(first)}: ${first.brand}, ${PLATFORM_LABELS[first.platform]}`
      : `${alerts.length} avvisi sui post`
  return { subject, text: `${alerts.map((alert) => section(alert, appUrl)).join('\n\n---\n\n')}\n` }
}

function title({ kind, error }: Alert): string {
  if (kind === 'channel_error') return 'Canale da ricollegare'
  if (kind === 'channel_expiring') return 'Accesso in scadenza'
  return error === 'uncertain' ? 'Post da controllare' : 'Post non pubblicato'
}

function section(alert: Alert, appUrl: string): string {
  const lines = [title(alert), `${alert.brand}, ${PLATFORM_LABELS[alert.platform]}`]
  if (alert.kind === 'post_failed') {
    const caption = (alert.caption ?? '').replace(/\s+/g, ' ').trim()
    const characters = [...caption]
    if (caption) {
      lines.push(
        `Testo: ${characters.slice(0, CAPTION_LENGTH).join('')}${characters.length > CAPTION_LENGTH ? '…' : ''}`,
      )
    }
    if (alert.scheduledAt) lines.push(`Previsto: ${formatDateTime(alert.scheduledAt)}`)
    lines.push('', publishErrorText(alert.error ?? ''), `${appUrl}/post/${alert.postId}`)
  } else if (alert.kind === 'channel_error') {
    lines.push('', 'Meta non accetta più l’accesso. Finché non lo ricolleghi, qui non esce nulla.', `${appUrl}/canali`)
  } else {
    if (alert.expiresAt) lines.push(`Scadenza: ${formatDateTime(alert.expiresAt)}`)
    lines.push('', 'Premi “Ricollega Meta” prima di quella data, così i post continuano a uscire.', `${appUrl}/canali`)
  }
  return lines.join('\n')
}
