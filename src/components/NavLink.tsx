'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const current = usePathname() === href
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={`inline-flex min-h-12 items-center border-b-4 pt-1 font-semibold ${
        current ? 'border-action text-heading' : 'border-transparent text-action hover:text-action-hover'
      }`}
    >
      {children}
    </Link>
  )
}
