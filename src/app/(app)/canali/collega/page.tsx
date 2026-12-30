import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { BrandBadge } from '@/components/BrandBadge'
import { listBrandsWithChannels } from '@/lib/brands'
import { listLoginPages } from '@/lib/channels'
import { requireUser } from '@/lib/session'

import { confirmPages } from '../actions'

export const metadata: Metadata = { title: 'Collega le pagine' }

const ERRORS: Record<string, string> = {
  nessuna: 'Scegli almeno una pagina.',
  doppia: 'Hai scelto la stessa pagina per tutte e due le società.',
  occupata: 'Questa pagina è già collegata all’altra società: scegli la pagina giusta per tutte e due.',
}

const simplify = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')

export default async function MatchPagesPage({ searchParams }: PageProps<'/canali/collega'>) {
  const access = await requireUser()
  const { errore } = await searchParams
  const error = typeof errore === 'string' && Object.hasOwn(ERRORS, errore) ? ERRORS[errore] : undefined
  const [brands, pages] = await Promise.all([listBrandsWithChannels(access), listLoginPages(access)])
  if (!pages) redirect('/canali?esito=scaduto')
  const usable = pages.filter((page) => page.canPublish)

  return (
    <>
      <h1 className="display text-[clamp(34px,4vw,48px)]">Collega le pagine</h1>
      <p>
        Per ogni società scegli dove usciranno i post che approvi: la pagina Facebook e il profilo Instagram collegato a
        quella pagina.
      </p>
      {error && (
        <p role="alert" className="border-l-4 border-error bg-white p-4 text-heading">
          {error}
        </p>
      )}
      {usable.length === 0 ? (
        <p className="empty-state">
          Con questo accesso non c’è nessuna pagina su cui puoi pubblicare. <Link href="/canali">Torna ai canali</Link>
        </p>
      ) : (
        <form action={confirmPages} className="mt-6 grid gap-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {brands.map((brand) => {
              const currentId = brand.channels.find((channel) => channel.platform === 'facebook')?.metaId
              const suggested =
                usable.find((page) => page.id === currentId) ??
                usable.find((page) => simplify(page.name) === simplify(brand.name))
              return (
                <fieldset key={brand.id} className="panel m-0 min-w-0 border-x-0 border-b-0">
                  <legend className="sr-only">{brand.name}</legend>
                  <BrandBadge brand={brand} />
                  <div className="mt-6 grid gap-3">
                    {usable.map((page) => (
                      <label key={page.id} className="flex cursor-pointer items-start gap-3">
                        <input
                          type="radio"
                          name={`page-${brand.id}`}
                          value={page.id}
                          defaultChecked={page === suggested}
                          className="mt-[7px]"
                        />
                        <span className="min-w-0 break-words">
                          <span className="block font-semibold text-heading">Facebook: {page.name}</span>
                          <span className="block font-semibold text-heading">
                            {page.instagram
                              ? `Instagram: @${page.instagram.username}`
                              : 'Instagram: nessun profilo collegato'}
                          </span>
                        </span>
                      </label>
                    ))}
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="radio"
                        name={`page-${brand.id}`}
                        value=""
                        defaultChecked={!suggested}
                        className="mt-[7px]"
                      />
                      <span>Lascia com’è ora</span>
                    </label>
                  </div>
                </fieldset>
              )
            })}
          </div>
          <p className="m-0">Se cambi la pagina di una società, i suoi post già approvati tornano in bozza.</p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="button button--solid">
              Conferma
            </button>
            <Link href="/canali" className="button button--outline">
              Annulla
            </Link>
          </div>
        </form>
      )}
    </>
  )
}
