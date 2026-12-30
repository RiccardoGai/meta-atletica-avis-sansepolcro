import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'

import { StatusBadge } from '@/components/StatusBadge'
import { listBrandsWithChannels } from '@/lib/brands'
import { displayStatus } from '@/lib/post-rules'
import { getPost } from '@/lib/posts'
import { requireUser } from '@/lib/session'

import type { PostNotice } from '../actions'
import { PostEditor } from '../PostEditor'

export const metadata: Metadata = { title: 'Post' }

const NOTICES: Record<PostNotice, string> = {
  salvato: 'Bozza salvata.',
  bozza: 'Modifiche salvate. Il post era approvato: è tornato in bozza e va approvato di nuovo.',
  approvato: 'Post approvato.',
  ritirato: 'Approvazione ritirata: il post è di nuovo una bozza.',
  riprova: 'Nuovo tentativo in partenza: entro un paio di minuti ricarica la pagina per vedere com’è andata.',
}

export default async function PostPage({ params, searchParams }: PageProps<'/post/[id]'>) {
  const access = await requireUser()
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const [post, brands, { esito }] = await Promise.all([
    getPost(access, id),
    listBrandsWithChannels(access),
    searchParams,
  ])
  if (!post) notFound()
  const notice = typeof esito === 'string' && Object.hasOwn(NOTICES, esito) ? NOTICES[esito as PostNotice] : null

  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="display text-[clamp(34px,4vw,48px)]">Post</h1>
        <StatusBadge status={displayStatus(post)} />
      </div>
      {notice && (
        <p role="status" className="mb-0 border-l-4 border-action bg-blue-50 px-4 py-3 text-heading">
          {notice}
        </p>
      )}
      {/* A new version starts the editor again from the saved content. */}
      <PostEditor key={post.updatedAt} brands={brands} post={post} initialBrandId={post.brandId} />
    </>
  )
}
