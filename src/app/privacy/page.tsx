import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Privacy e termini' }

const EMAIL = 'info@atleticaavissansepolcro.it'

function Contact() {
  return (
    <a href={`mailto:${EMAIL}`} className="break-words text-action underline">
      {EMAIL}
    </a>
  )
}

/** Public, without signing in: Meta asks for it to publish the app. Keep it true when the app changes. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-[760px] px-gutter py-10">
      <article className="panel [&_h2]:mt-9 [&_h2]:text-[30px]">
        <h1 className="display text-[clamp(34px,8vw,48px)]">Privacy e termini</h1>
        <p>
          Social è un’applicazione privata che prepara e pubblica i post di Triathlon Altotevere e Atletica Avis
          Sansepolcro sulle loro pagine Facebook e sui loro profili Instagram. La usa solo chi gestisce questi canali:
          non ci si può registrare. Contatto: <Contact />
        </p>
        <p className="text-gray-600">Ultimo aggiornamento: 30 dicembre 2026.</p>

        <h2 className="display">Quali dati usa</h2>
        <ul className="pl-5">
          <li>Email e accesso della persona che gestisce i canali.</li>
          <li>
            Nome e identificativo delle pagine Facebook e dei profili Instagram collegati, e le chiavi di accesso che
            Meta rilascia per pubblicare. Le chiavi sono conservate cifrate.
          </li>
          <li>Testi, immagini, date ed esito dei post preparati, e un registro delle operazioni fatte.</li>
        </ul>
        <p>
          L’applicazione non raccoglie dati di chi segue o visita le pagine: non legge messaggi, commenti, elenchi di
          follower o statistiche. Usa solo i cookie tecnici necessari per l’accesso.
        </p>

        <h2 className="display">Perché li usa e con chi li condivide</h2>
        <p>
          I dati servono solo a preparare, programmare e pubblicare i post. Non vengono venduti né usati per pubblicità.
          Li trattano i servizi che fanno funzionare l’applicazione:
        </p>
        <ul className="pl-5">
          <li>Vercel, che ospita l’applicazione, e Supabase, che conserva i dati in Irlanda;</li>
          <li>Meta, che riceve testi e immagini dei post da pubblicare su Facebook e Instagram;</li>
          <li>Claude, di Anthropic, quando viene usato per preparare le bozze.</li>
        </ul>

        <h2 className="display">Per quanto tempo</h2>
        <p>
          Bozze e immagini restano finché non vengono eliminate. Le chiavi di Meta restano finché i canali sono
          collegati. I post già pubblicati restano su Facebook e Instagram finché non vengono rimossi da lì.
        </p>

        <h2 id="cancellazione" className="display">
          Come cancellare i dati
        </h2>
        <ol className="pl-5">
          <li>Chi gestisce i canali può cancellare le chiavi di Meta dalla pagina Canali, con il pulsante Scollega.</li>
          <li>
            Può anche togliere l’accesso da Facebook, nelle impostazioni dell’account, tra le integrazioni o le app
            collegate.
          </li>
          <li>
            Per cancellare tutti gli altri dati, o per chiedere la rimozione di una foto in cui compari, scrivi a{' '}
            <Contact />
          </li>
        </ol>
        <p>
          Allo stesso indirizzo puoi chiedere quali dati ti riguardano, farli correggere o opporti al loro uso. Puoi
          anche rivolgerti al Garante per la protezione dei dati personali.
        </p>

        <h2 id="termini" className="display">
          Termini di servizio
        </h2>
        <p className="mb-0">
          L’applicazione è riservata alle persone autorizzate dalle due società. Chi la usa è responsabile dei contenuti
          che approva e deve rispettare le regole di Facebook e Instagram e i diritti delle persone ritratte. Il
          servizio è gratuito e può essere sospeso o modificato in qualsiasi momento, senza garanzia che sia sempre
          disponibile.
        </p>
      </article>
    </main>
  )
}
