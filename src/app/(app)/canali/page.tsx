import type { Metadata } from 'next'

import { BrandBadge } from '@/components/BrandBadge'
import { listBrandsWithChannels, type Channel } from '@/lib/brands'
import { PLATFORM_LABELS } from '@/lib/post-rules'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Canali' }

const STATUS: Record<Channel['status'], { label: string; border: string }> = {
  disconnected: { label: 'Da collegare', border: 'border-gray-400' },
  connected: { label: 'Collegato', border: 'border-green' },
  error: { label: 'Errore', border: 'border-error' },
}

export default async function ChannelsPage() {
  const brands = await listBrandsWithChannels(await requireUser())

  return (
    <>
      <h1 className="display text-[clamp(34px,4vw,48px)]">Canali</h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {brands.map((brand) => (
          <section key={brand.id} className="panel" aria-label={brand.name}>
            <BrandBadge brand={brand} />
            <ul className="mt-6 grid list-none gap-3 p-0">
              {brand.channels.map((channel) => (
                <li key={channel.id} className={`border-l-4 pl-4 ${STATUS[channel.status].border}`}>
                  <span className="block font-semibold text-heading">{PLATFORM_LABELS[channel.platform]}</span>
                  <span className="text-gray-600">{STATUS[channel.status].label}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  )
}
