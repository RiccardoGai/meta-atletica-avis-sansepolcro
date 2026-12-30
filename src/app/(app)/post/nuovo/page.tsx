import type { Metadata } from 'next'

import { listBrandsWithChannels } from '@/lib/brands'
import { requireUser } from '@/lib/session'

import { PostEditor } from '../PostEditor'

export const metadata: Metadata = { title: 'Nuovo post' }

export default async function NewPostPage({ searchParams }: PageProps<'/post/nuovo'>) {
  const brands = await listBrandsWithChannels(await requireUser())
  const { marchio } = await searchParams
  const brandId = brands.find((brand) => brand.id === marchio)?.id ?? null

  return (
    <>
      <h1 className="display text-[clamp(34px,4vw,48px)]">Nuovo post</h1>
      <PostEditor brands={brands} post={null} initialBrandId={brandId} />
    </>
  )
}
