import type { Metadata } from 'next'
import Link from 'next/link'

import { listBrandsWithChannels } from '@/lib/brands'
import { listPosts } from '@/lib/posts'
import { requireUser } from '@/lib/session'
import { addDays, addMonths, formatDay, isDay, monthGrid, romeToUtc, today, weekGrid } from '@/lib/time'

import { CalendarGrid } from './CalendarGrid'

export const metadata: Metadata = { title: 'Calendario' }

export default async function CalendarPage({ searchParams }: PageProps<'/'>) {
  const access = await requireUser()
  const params = await searchParams
  const weekly = params.vista === 'settimana'
  const now = today()
  const day = typeof params.data === 'string' && isDay(params.data) ? params.data : now

  const brands = await listBrandsWithChannels(access)
  const brandId = brands.find((brand) => brand.id === params.marchio)?.id
  const days = weekly ? weekGrid(day) : monthGrid(day)
  const [posts, undated] = await Promise.all([
    listPosts(access, {
      brandId,
      from: romeToUtc(`${days[0]}T00:00`)!,
      to: romeToUtc(`${addDays(days.at(-1)!, 1)}T00:00`)!,
    }),
    listPosts(access, { brandId, undated: true }),
  ])

  /** This page with some parameters changed. */
  function href(changes: { vista?: string; data?: string; marchio?: string | null }) {
    const next = { vista: weekly ? 'settimana' : 'mese', data: day, marchio: brandId ?? null, ...changes }
    const query = new URLSearchParams({ vista: next.vista, data: next.data })
    if (next.marchio) query.set('marchio', next.marchio)
    return `/?${query}`
  }

  const title = weekly
    ? `${formatDay(days[0], { day: 'numeric', month: 'short' })} – ${formatDay(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
    : formatDay(day, { month: 'long', year: 'numeric' })
  const previous = weekly ? addDays(day, -7) : addMonths(day, -1)
  const next = weekly ? addDays(day, 7) : addMonths(day, 1)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="display text-[clamp(34px,4vw,48px)]">{title}</h1>
        <Link href={`/post/nuovo${brandId ? `?marchio=${brandId}` : ''}`} className="button button--solid">
          Nuovo post
        </Link>
      </div>

      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
        <nav aria-label="Periodo" className="flex flex-wrap gap-2">
          <Link href={href({ data: previous })} className="tab">
            Indietro
          </Link>
          <Link href={href({ data: now })} className="tab">
            Oggi
          </Link>
          <Link href={href({ data: next })} className="tab">
            Avanti
          </Link>
        </nav>
        <nav aria-label="Vista" className="flex flex-wrap gap-2">
          <Link href={href({ vista: 'mese' })} aria-current={weekly ? undefined : 'page'} className="tab">
            Mese
          </Link>
          <Link href={href({ vista: 'settimana' })} aria-current={weekly ? 'page' : undefined} className="tab">
            Settimana
          </Link>
        </nav>
        <nav aria-label="Società" className="flex flex-wrap gap-2">
          <Link href={href({ marchio: null })} aria-current={brandId ? undefined : 'page'} className="tab">
            Tutte
          </Link>
          {brands.map((brand) => (
            <Link
              key={brand.id}
              href={href({ marchio: brand.id })}
              aria-current={brandId === brand.id ? 'page' : undefined}
              className="tab"
            >
              {brand.name}
            </Link>
          ))}
        </nav>
      </div>

      <CalendarGrid days={days} posts={posts} brands={brands} today={now} month={weekly ? null : day.slice(0, 7)} />
      {!posts.length && <p className="empty-state lg:hidden">Nessun post in questo periodo.</p>}

      {undated.length > 0 && (
        <p className="mt-6">
          {undated.length === 1 ? "C'è una bozza" : `Ci sono ${undated.length} bozze`} senza data:{' '}
          <Link href="/da-approvare" className="text-action underline">
            vai a Da approvare
          </Link>
          .
        </p>
      )}
    </>
  )
}
