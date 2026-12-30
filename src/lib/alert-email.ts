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

// Mail apps ignore style sheets and many of them custom fonts: styles are inline. Same colours as src/app/globals.css.
const COLORS = {
  page: '#f6f8fb',
  line: '#dce3ec',
  heading: '#0b1f4a',
  body: '#394657',
  muted: '#4e5d71',
  action: '#004dbf',
  warning: '#b86e00',
  error: '#c70016',
}

interface Section {
  title: string
  channel: string
  /** Label and value. */
  facts: [string, string][]
  message: string
  link: { label: string; url: string }
  color: string
}

export function alertEmail(alerts: Alert[], appUrl: string): { subject: string; text: string; html: string } {
  const sections = alerts.map((alert) => describe(alert, appUrl))
  const [first] = sections
  const subject = sections.length === 1 ? `${first.title}: ${first.channel}` : `${sections.length} avvisi sui post`
  return { subject, text: `${sections.map(toText).join('\n\n---\n\n')}\n`, html: toHtml(sections) }
}

function title({ kind, error }: Alert): string {
  if (kind === 'channel_error') return 'Canale da ricollegare'
  if (kind === 'channel_expiring') return 'Accesso in scadenza'
  return error === 'uncertain' ? 'Post da controllare' : 'Post non pubblicato'
}

function describe(alert: Alert, appUrl: string): Section {
  const { kind, error, caption, scheduledAt, expiresAt } = alert
  const common = { title: title(alert), channel: `${alert.brand}, ${PLATFORM_LABELS[alert.platform]}` }
  const channels = { label: 'Apri i canali', url: `${appUrl}/canali` }
  if (kind === 'channel_error') {
    const message = 'Meta non accetta più l’accesso. Finché non lo ricolleghi, qui non esce nulla.'
    return { ...common, facts: [], message, link: channels, color: COLORS.error }
  }
  if (kind === 'channel_expiring') {
    const message = 'Premi “Ricollega Meta” prima di quella data, così i post continuano a uscire.'
    const facts: Section['facts'] = expiresAt ? [['Scadenza', formatDateTime(expiresAt)]] : []
    return { ...common, facts, message, link: channels, color: COLORS.warning }
  }
  const facts: Section['facts'] = []
  const characters = [...(caption ?? '').replace(/\s+/g, ' ').trim()]
  if (characters.length) {
    facts.push([
      'Testo',
      characters.slice(0, CAPTION_LENGTH).join('') + (characters.length > CAPTION_LENGTH ? '…' : ''),
    ])
  }
  if (scheduledAt) facts.push(['Previsto', formatDateTime(scheduledAt)])
  return {
    ...common,
    facts,
    message: publishErrorText(error ?? ''),
    link: { label: 'Apri il post', url: `${appUrl}/post/${alert.postId}` },
    color: error === 'uncertain' ? COLORS.warning : COLORS.error,
  }
}

function toText({ title, channel, facts, message, link }: Section): string {
  return [title, channel, ...facts.map(([label, value]) => `${label}: ${value}`), '', message, link.url].join('\n')
}

/** Captions and answers from Meta are not ours: they must never become HTML. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)
}

function toHtml(sections: Section[]): string {
  const cards = sections.map(({ title, channel, facts, message, link, color }) => {
    const rows = facts.map(
      ([label, value]) =>
        `<p style="margin:0 0 4px;color:${COLORS.muted}"><strong>${label}:</strong> ${escapeHtml(value)}</p>`,
    )
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#ffffff;border:1px solid ${COLORS.line};border-left:4px solid ${color}"><tr><td style="padding:24px;word-break:break-word">
<h2 style="margin:0;font-size:22px;line-height:1.3;color:${COLORS.heading}">${title}</h2>
<p style="margin:4px 0 16px;font-weight:bold;color:${COLORS.body}">${escapeHtml(channel)}</p>
${rows.join('\n')}
<p style="margin:16px 0 24px;color:${COLORS.body}">${escapeHtml(message)}</p>
<a href="${escapeHtml(link.url)}" style="display:inline-block;padding:12px 24px;background:${COLORS.action};border-radius:4px;color:#ffffff;font-weight:bold;text-decoration:none">${link.label}</a>
</td></tr></table>`
  })
  return `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:${COLORS.page}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page}"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;text-align:left;font-family:Poppins,Arial,sans-serif;font-size:16px;line-height:1.6"><tr><td>
${cards.join('\n')}
</td></tr></table>
</td></tr></table>
</body></html>
`
}
