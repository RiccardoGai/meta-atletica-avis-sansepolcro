import type { Metadata } from 'next'
import Link from 'next/link'

import { BrandBadge } from '@/components/BrandBadge'
import { MediaImage } from '@/components/MediaImage'
import { listBrandsWithChannels } from '@/lib/brands'
import { approvalProblems, PLATFORM_LABELS, POST_TYPE_LABELS } from '@/lib/post-rules'
import { listDrafts } from '@/lib/posts'
import { requireUser } from '@/lib/session'
import { formatDateTime } from '@/lib/time'

export const metadata: Metadata = { title: 'Da approvare' }

export default async function DraftsPage() {
  const access = await requireUser()
  const [brands, drafts] = await Promise.all([listBrandsWithChannels(access), listDrafts(access)])

  return (
    <>
      <h1 className="display text-[clamp(34px,4vw,48px)]">Da approvare</h1>
      {!drafts.length && <p className="empty-state">Nessuna bozza da approvare.</p>}
      <ul className="mt-6 grid list-none gap-4 p-0">
        {drafts.map((post) => {
          const problems = approvalProblems(post)
          return (
            <li key={post.id}>
              <Link
                href={`/post/${post.id}`}
                className="flex gap-4 rounded-box border border-line bg-white p-4 hover:border-action"
              >
                <span className="h-28 w-22 flex-none overflow-hidden bg-blue-50">
                  {post.media[0] && (
                    <MediaImage src={post.media[0].url} alt="" className="h-full w-full object-cover" />
                  )}
                </span>
                <span className="grid min-w-0 content-start gap-1">
                  <BrandBadge brand={brands.find((brand) => brand.id === post.brandId)!} small />
                  <span className="font-semibold text-heading">
                    {post.scheduledAt ? formatDateTime(post.scheduledAt) : 'Senza data'}
                  </span>
                  <span className="line-clamp-2 break-words">{post.caption || 'Senza testo'}</span>
                  <span className="text-[14px] text-gray-600">
                    {POST_TYPE_LABELS[post.type]} ·{' '}
                    {post.platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ') || 'Nessun canale'}
                  </span>
                  {problems.length > 0 && (
                    <span className="border-l-4 border-warning pl-2 text-[14px] text-heading">
                      Da completare: {problems.join(' ')}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </>
  )
}
