import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { getAuthorizedUser } from '@/lib/session'

import { SignInForm } from './SignInForm'

export const metadata: Metadata = { title: 'Accesso' }

export default async function SignInPage() {
  if (await getAuthorizedUser()) redirect('/')

  return (
    <main className="mx-auto grid min-h-dvh max-w-[480px] content-center px-gutter py-10">
      <div className="panel">
        <p className="eyebrow m-0">Triathlon Altotevere e Atletica Avis</p>
        <h1 className="display mt-3 text-[48px]">Social</h1>
        <SignInForm />
      </div>
    </main>
  )
}
