import type { Metadata } from 'next'

import { BrandBadge } from '@/components/BrandBadge'
import { listBrandsWithChannels, type Channel } from '@/lib/brands'
import { missingMetaEnv } from '@/lib/env'
import { PLATFORM_LABELS } from '@/lib/post-rules'
import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'
import { formatDateTime } from '@/lib/time'

import { disconnectClaude, disconnectMeta, signInToMeta } from './actions'

export const metadata: Metadata = { title: 'Canali' }

const STATUS: Record<Channel['status'], { label: string; border: string }> = {
  disconnected: { label: 'Da collegare', border: 'border-gray-400' },
  connected: { label: 'Collegato', border: 'border-green' },
  error: { label: 'Da ricollegare', border: 'border-error' },
}

const OUTCOMES: Record<string, { text: string; border: string }> = {
  collegati: { text: 'Canali collegati.', border: 'border-green' },
  scollegati: { text: 'Canali scollegati: l’app non ha più accesso a Meta.', border: 'border-green' },
  annullato: { text: 'Collegamento annullato: non è cambiato nulla.', border: 'border-gray-400' },
  scaduto: { text: 'La richiesta è scaduta. Premi di nuovo “Collega Meta”.', border: 'border-error' },
  permessi: {
    text: 'Su Facebook mancano dei permessi. Premi di nuovo “Collega Meta” e lasciali tutti attivi.',
    border: 'border-error',
  },
  errore: { text: 'Meta non ha completato il collegamento. Riprova tra poco.', border: 'border-error' },
}

export default async function ChannelsPage({ searchParams }: PageProps<'/canali'>) {
  const brands = await listBrandsWithChannels(await requireUser())
  // Empty also when the OAuth server is off in Supabase.
  const { data: grants } = await (await createSessionClient()).auth.oauth.listGrants()

  const { esito } = await searchParams
  const outcome = typeof esito === 'string' && Object.hasOwn(OUTCOMES, esito) ? OUTCOMES[esito] : undefined
  const missingEnv = missingMetaEnv()
  const anyConnected = brands.some((brand) => brand.channels.some((channel) => channel.status !== 'disconnected'))

  return (
    <>
      <h1 className="display text-[clamp(34px,4vw,48px)]">Canali</h1>
      {outcome && (
        <p role="status" className={`border-l-4 bg-white p-4 text-heading ${outcome.border}`}>
          {outcome.text}
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {brands.map((brand) => (
          <section key={brand.id} className="panel" aria-label={brand.name}>
            <BrandBadge brand={brand} />
            <ul className="mt-6 grid list-none gap-3 p-0">
              {brand.channels.map((channel) => (
                <li key={channel.id} className={`border-l-4 pl-4 ${STATUS[channel.status].border}`}>
                  <span className="block font-semibold text-heading">{PLATFORM_LABELS[channel.platform]}</span>
                  <span className="break-words text-gray-600">
                    {STATUS[channel.status].label}
                    {channel.status !== 'disconnected' && channel.metaName && `: ${channel.metaName}`}
                  </span>
                  {channel.status === 'connected' && (
                    <span className="block text-gray-600">
                      {channel.checkedAt
                        ? `Accesso verificato: ${formatDateTime(channel.checkedAt)}. ${
                            channel.expiresAt ? `Scadenza: ${formatDateTime(channel.expiresAt)}.` : 'Nessuna scadenza.'
                          }`
                        : 'Accesso non ancora verificato.'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="panel mt-6" aria-labelledby="meta">
        <h2 id="meta" className="display text-[34px]">
          Facebook e Instagram
        </h2>
        <p>
          Un solo accesso, con il tuo Facebook, collega le pagine delle due società e i loro profili Instagram.
          Collegare non pubblica nulla.
        </p>
        {missingEnv.length > 0 ? (
          <p className="mb-0 border-l-4 border-warning pl-4 break-words">
            Prima vanno impostate le variabili del server: {missingEnv.join(', ')}.
          </p>
        ) : (
          <div className="flex flex-wrap gap-3">
            <form action={signInToMeta}>
              <button type="submit" className="button button--solid">
                {anyConnected ? 'Ricollega Meta' : 'Collega Meta'}
              </button>
            </form>
            {anyConnected && (
              <form action={disconnectMeta}>
                <button type="submit" className="button button--outline">
                  Scollega
                </button>
              </form>
            )}
          </div>
        )}
      </section>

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
