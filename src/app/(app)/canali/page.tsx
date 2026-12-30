import type { Metadata } from 'next'

import { BrandBadge } from '@/components/BrandBadge'
import { listBrandsWithChannels, type Channel } from '@/lib/brands'
import { PLATFORM_LABELS } from '@/lib/post-rules'
import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'
import { formatDateTime } from '@/lib/time'

import { disconnectClaude } from './actions'

export const metadata: Metadata = { title: 'Canali' }

const STATUS: Record<Channel['status'], { label: string; border: string }> = {
  disconnected: { label: 'Da collegare', border: 'border-gray-400' },
  connected: { label: 'Collegato', border: 'border-green' },
  error: { label: 'Errore', border: 'border-error' },
}

export default async function ChannelsPage() {
  const brands = await listBrandsWithChannels(await requireUser())
  // Empty also when the OAuth server is off in Supabase.
  const { data: grants } = await (await createSessionClient()).auth.oauth.listGrants()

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

      <section className="panel mt-6" aria-labelledby="claude">
        <h2 id="claude" className="display text-[34px]">
          Claude
        </h2>
        {!grants?.length && <p className="mb-0">Claude non è collegato. Il collegamento si avvia da Claude.</p>}
        <ul className="m-0 grid list-none gap-3 p-0">
          {grants?.map(({ client, granted_at: grantedAt }) => (
            <li key={client.id} className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="border-l-4 border-green pl-4">
                <span className="block font-semibold text-heading">{client.name}</span>
                <span className="text-gray-600">Collegato il {formatDateTime(grantedAt)}</span>
              </span>
              <form action={disconnectClaude}>
                <input type="hidden" name="client_id" value={client.id} />
                <button type="submit" className="button button--outline">
                  Scollega
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
