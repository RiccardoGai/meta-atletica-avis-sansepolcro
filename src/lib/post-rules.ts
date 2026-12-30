/** What a post needs before a person can approve it. No server code here: the page and the server share it. */
export type Platform = 'facebook' | 'instagram'
export type PostType = 'single' | 'carousel' | 'story'
export type TargetStatus = 'pending' | 'publishing' | 'published' | 'error'
export type PostStatus = 'draft' | 'approved' | 'publishing' | 'published' | 'error'

export const PLATFORM_LABELS: Record<Platform, string> = { facebook: 'Facebook', instagram: 'Instagram' }
export const POST_TYPE_LABELS: Record<PostType, string> = { single: 'Singolo', carousel: 'Carosello', story: 'Storia' }

/** Limit of Instagram for a carousel. A story publishes its images one after the other. */
export const MAX_IMAGES = 20
export const INSTAGRAM_CAPTION_LENGTH = 2200
const INSTAGRAM_HASHTAGS = 30
// 4:5 to 1.91:1, with some room for sizes rounded to whole pixels.
const INSTAGRAM_RATIO = { min: 0.8 - 0.005, max: 1.91 + 0.005 }

// The timer runs every minute: a post is late only after a few missed runs.
const LATE_AFTER_MS = 5 * 60 * 1000

interface PostContent {
  type: PostType
  caption: string
  scheduledAt: string | null
  platforms: Platform[]
  media: { width: number; height: number }[]
}

/** The reasons, in Italian, why the post cannot be approved yet. */
export function approvalProblems(post: PostContent, now = new Date()): string[] {
  const problems: string[] = []
  const { type, caption, scheduledAt, platforms, media } = post

  if (!scheduledAt) problems.push('Scegli data e ora.')
  else if (new Date(scheduledAt) <= now) problems.push("La data è passata: scegline un'altra.")
  if (!platforms.length) problems.push('Scegli almeno un canale.')

  if (type === 'carousel') {
    if (media.length < 2 || media.length > MAX_IMAGES) {
      problems.push(`Un carosello ha da 2 a ${MAX_IMAGES} immagini.`)
    }
  } else if (!media.length) problems.push("Aggiungi un'immagine.")
  else if (type === 'story') {
    if (media.length > MAX_IMAGES) problems.push(`Una storia ha al massimo ${MAX_IMAGES} immagini.`)
  } else if (media.length > 1) problems.push('Un post singolo ha una sola immagine: togli le altre o scegli Carosello.')

  if (platforms.includes('instagram') && type !== 'story') {
    const badRatio = media.some(({ width, height }) => {
      const ratio = width / height
      return ratio < INSTAGRAM_RATIO.min || ratio > INSTAGRAM_RATIO.max
    })
    if (badRatio)
      problems.push('Instagram accetta solo immagini con proporzioni tra 4:5 (verticale) e 1,91:1 (orizzontale).')
    if (caption.length > INSTAGRAM_CAPTION_LENGTH) {
      problems.push(`Su Instagram il testo può avere al massimo ${INSTAGRAM_CAPTION_LENGTH} caratteri.`)
    }
    if ((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > INSTAGRAM_HASHTAGS) {
      problems.push(`Su Instagram si possono usare al massimo ${INSTAGRAM_HASHTAGS} hashtag.`)
    }
  }
  return problems
}

export function displayStatus(
  post: { status: PostStatus; scheduledAt: string | null },
  now = new Date(),
): PostStatus | 'late' {
  const late = post.scheduledAt !== null && now.getTime() - Date.parse(post.scheduledAt) > LATE_AFTER_MS
  return post.status === 'approved' && late ? 'late' : post.status
}

/** Why a channel did not publish. Any other error is in the words of Meta. */
const PUBLISH_ERRORS: Record<string, string> = {
  late: 'Era in ritardo di oltre un’ora, quindi non è stato pubblicato.',
  disconnected: 'Il canale non è collegato a Meta: ricollegalo dalla pagina Canali.',
  channel_changed: 'Il canale è stato collegato a un’altra pagina prima della fine.',
  uncertain: 'Meta non ha risposto con chiarezza: potrebbe essere uscito. Guarda sul canale prima di riprovare.',
  not_published: 'Meta non l’ha pubblicato, nonostante più tentativi.',
  not_ready: 'Meta non ha finito di preparare le immagini.',
}

export function publishErrorText(error: string): string {
  return Object.hasOwn(PUBLISH_ERRORS, error) ? PUBLISH_ERRORS[error] : `Risposta di Meta: ${error}`
}
