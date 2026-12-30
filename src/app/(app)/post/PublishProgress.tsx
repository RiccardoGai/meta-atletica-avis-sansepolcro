import { PLATFORM_LABELS, publishErrorText, type TargetStatus } from '@/lib/post-rules'
import type { Post } from '@/lib/posts'

const STATUS: Record<TargetStatus, { label: string; border: string }> = {
  pending: { label: 'In attesa', border: 'border-status-draft' },
  publishing: { label: 'In pubblicazione', border: 'border-status-publishing' },
  published: { label: 'Pubblicato', border: 'border-status-published' },
  error: { label: 'Non riuscito', border: 'border-status-error' },
}

/** How it went on each channel: one may succeed and the other fail. */
export function PublishProgress({ post }: { post: Post }) {
  return (
    <ul className="mt-4 mb-0 grid list-none gap-3 p-0">
      {post.targets.map(({ platform, status, error, published }) => (
        <li key={platform} className={`border-l-4 pl-3 ${STATUS[status].border}`}>
          <span className="block font-semibold text-heading">
            {PLATFORM_LABELS[platform]}: {STATUS[status].label.toLowerCase()}
          </span>
          {post.type === 'story' && post.media.length > 1 && status !== 'published' && (
            <span className="block">
              Immagini uscite: {published} di {post.media.length}.
            </span>
          )}
          {error && <span className="block break-words">{publishErrorText(error)}</span>}
        </li>
      ))}
    </ul>
  )
}
