import Link from 'next/link'

import { signOut } from '@/app/accesso/actions'
import { requireUser } from '@/lib/session'

export default async function AppLayout({ children }: LayoutProps<'/'>) {
  await requireUser()

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="wrap flex min-h-[72px] items-center justify-between gap-4">
          <Link href="/" className="display text-[34px]">
            Social
          </Link>
          <form action={signOut}>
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
