import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { consentPath, isClaudeRedirect } from '@/lib/oauth'
import { requireUser } from '@/lib/session'
import { createSessionClient } from '@/lib/supabase'

import { decide } from './actions'

export const metadata: Metadata = { title: 'Collega Claude' }

/** Supabase sends here whoever asks for access to the MCP server. */
export default async function ConsentPage({ searchParams }: PageProps<'/oauth/consent'>) {
  const { authorization_id: id } = await searchParams
  const valid = consentPath(id) !== null
  await requireUser(valid ? `/accesso?authorization_id=${id}` : undefined)

  const supabase = await createSessionClient()
  const { data } = valid ? await supabase.auth.oauth.getAuthorizationDetails(String(id)) : { data: null }
  // Access was already granted to this client: nothing to ask again.
  if (data && !('authorization_id' in data)) redirect(data.redirect_url)
  const trusted = data !== null && isClaudeRedirect(data.redirect_uri)

  return (
    <main className="mx-auto grid min-h-dvh max-w-[560px] content-center px-gutter py-10">
      <div className="panel">
        <h1 className="display text-[clamp(34px,8vw,48px)]">Collega Claude</h1>
        {!data && <p>La richiesta non è valida o è scaduta. Ripeti il collegamento da Claude.</p>}
        {data && !trusted && (
          <p className="border-l-4 border-error pl-3 text-heading">
            Richiesta rifiutata: chi chiede l’accesso non è Claude. Puoi chiudere questa pagina.
          </p>
        )}
        {data && trusted && (
          <>
            <p>
              <strong className="text-heading">{data.client.name}</strong> chiede di lavorare sui post delle due
              società.
            </p>
            <ul className="pl-5">
              <li>Può leggere i post, creare bozze, modificarle ed eliminarle.</li>
              <li>Non può approvare né pubblicare: quello lo fai solo tu, da qui.</li>
            </ul>
            <p className="text-[14px] break-words text-gray-600">L’accesso andrà a: {data.redirect_uri}</p>
            <p>Continua solo se hai appena chiesto tu il collegamento.</p>
            <form action={decide} className="grid gap-3 xs:grid-cols-2">
              <input type="hidden" name="authorization_id" value={data.authorization_id} />
              <button type="submit" name="decision" value="approve" className="button button--solid">
                Consenti
              </button>
              <button type="submit" name="decision" value="deny" className="button button--outline">
                Rifiuta
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
