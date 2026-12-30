'use client'

import { useActionState } from 'react'

import { signIn } from './actions'

export function SignInForm({ authorizationId }: { authorizationId: string | null }) {
  const [state, action, pending] = useActionState(signIn, { email: '', error: '' })

  return (
    <form action={action} className="mt-6 grid gap-5">
      {authorizationId && <input type="hidden" name="authorization_id" value={authorizationId} />}
      <div>
        <label htmlFor="email" className="field-label">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email}
          className="search-input"
        />
      </div>
      <div>
        <label htmlFor="password" className="field-label">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="search-input"
        />
      </div>
      <p role="alert" className={state.error ? 'm-0 border-l-4 border-error pl-3 text-heading' : 'sr-only'}>
        {state.error}
      </p>
      <button type="submit" disabled={pending} className="button button--solid">
        {pending ? 'Accesso in corso…' : 'Entra'}
      </button>
    </form>
  )
}
