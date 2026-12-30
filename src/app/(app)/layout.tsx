import Link from 'next/link'

import { signOut } from '@/app/accesso/actions'
import { NavLink } from '@/components/NavLink'
import { requireUser } from '@/lib/session'

export default async function AppLayout({ children }: LayoutProps<'/'>) {
  await requireUser()

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="wrap flex flex-wrap items-center gap-x-7 gap-y-1 py-3">
          <Link href="/" className="display text-[34px]">
            Social
          </Link>
          <nav
            aria-label="Principale"
            className="order-last flex basis-full gap-x-6 md:order-none md:flex-1 md:basis-auto"
          >
            <NavLink href="/">Calendario</NavLink>
            <NavLink href="/da-approvare">Da approvare</NavLink>
            <NavLink href="/canali">Canali</NavLink>
          </nav>
          <form action={signOut} className="ml-auto">
            <button type="submit" className="button button--outline">
              Esci
            </button>
          </form>
        </div>
      </header>
      <main className="wrap py-8">{children}</main>
    </>
  )
}
