Piano: mini app per programmare i social di due società
Obiettivo
App web privata, usata da una sola persona, per preparare, approvare e programmare post su Instagram e Facebook di due marchi: Triathlon Altotevere e Atletica Avis Sansepolcro. Claude carica immagini, testi e date tramite un server MCP. La persona controlla, approva, e l'app pubblica all'ora prevista.

Indirizzo: https://meta.atleticaavissansepolcro.it

Regole fisse
Nessun post esce senza approvazione umana data dall'interfaccia. Il server MCP non ha uno strumento per approvare.
Se un post approvato viene modificato, torna in bozza.
Un post non deve mai uscire due volte.
Marchio e canale sono sempre visibili e obbligatori.
Token e chiavi stanno solo sul server, mai nel browser, nel repository o nei log. Mai in variabili NEXT_PUBLIC_.
Date salvate in UTC e mostrate in ora italiana (Europe/Rome).
Interfaccia in italiano, comoda anche da telefono. Codice, nomi dei file e commenti in inglese, come nel sito dell'atletica.
Nessun servizio a pagamento senza chiedere prima.
Tecnologie
Next.js (App Router), React e TypeScript su Vercel: interfaccia, API e server MCP. Progetto e repository separati dal sito dell'atletica.
Tailwind CSS v4, configurato come nel sito dell'atletica.
Supabase: Postgres, accesso, immagini e timer (pg_cron con pg_net). Il piano gratuito di Vercel permette un solo avvio al giorno per cron, quindi il timer non può stare lì.
API ufficiali di Meta per pubblicare.
Dominio
Aggiungere meta.atleticaavissansepolcro.it al progetto Vercel e creare su Aruba il record DNS che Vercel indica.
Aggiungere solo quel record. Non toccare i record MX della posta né quelli del sito principale.
Usare questo indirizzo anche per il ritorno dell'accesso Meta (OAuth) e per l'URL del server MCP.
L'app non va indicizzata: noindex e nessun link dal sito pubblico.
Stile
Riprende la guida di stile del sito dell'atletica, che condivide il blu con il Triathlon Altotevere.

Da dove copiarla (repository /Users/riccardogai/git/personal/atletica-avis-sansepolcro, sola lettura):

src/app/globals.css: colori, misure e componenti. Copiare il blocco @theme, le regole di base e i componenti .display, .eyebrow, .ribbon, .button, .tab, .panel, .empty-state, .field-label, .search-input. Lasciare fuori classifiche, albo d'oro e schede notizie.
src/fonts/: i quattro file dei caratteri, caricati con next/font/local come in src/app/layout.tsx. Niente Google Fonts dal browser.
src/app/styleguide/page.tsx: esempi e regole d'uso.
Colori

Uso	Colore
Pulsanti, link, fasce	#004DBF, al passaggio #00378C
Titoli e testi importanti	#0B1F4A
Testo	#394657
Testo secondario	#4E5D71
Fondo pagina	#F6F8FB
Pannelli	#FFFFFF
Sezioni alternate, giorno di oggi	#EEF4FD
Bordi	#DCE3EC
Caratteri: Bebas Neue, sempre maiuscolo, per titoli e numeri grandi. Poppins 400, 500 e 600 per tutto il resto.

Forme: angoli di 4 px per i pannelli e 3 px per pulsanti e campi. Niente ombre, sfumature o bagliori. Pulsanti alti almeno 48 px. Contorno visibile quando si naviga da tastiera.

Stati dei post (sempre con la parola scritta, mai solo il colore; testo in blu notte e colore su bordo o icona)

Stato	Colore
Bozza	#93A1B3
Approvato	#004DBF
In pubblicazione	#3C78D2
Pubblicato	#1E8C4B
In ritardo o token in scadenza	#B86E00
Errore	#C70016
Attenzione ed errore sono nella guida di stile ma non in globals.css: aggiungerli al tema.

Distinguere i due marchi: i due siti hanno lo stesso blu, quindi il colore non basta. Ogni post mostra logo e nome della società. Nastro blu #004DBF per il Triathlon Altotevere, nastro blu notte #0B1F4A per l'Atletica.

Da evitare: pulsanti rossi, grandi fondi rossi o neri, verde come colore principale, azzurro pastello.

Dati
brands: nome, logo, variante del nastro.
channels: marchio, piattaforma, ID Meta, token cifrato, scadenza, stato.
posts: marchio, tipo (singolo, carosello, storia), testo, data, stato.
post_media: post, file, ordine, testo alternativo, dimensioni.
post_targets: una riga per post e canale, con stato, ID Meta, tentativi, errore.
activity_log: chi ha fatto cosa e quando (persona, Claude, timer).
Stati: bozza, approvato, in pubblicazione, pubblicato, errore. Lo stato di pubblicazione va tenuto per canale: Instagram può riuscire e Facebook no.

Schermate
Accesso, solo per l'email autorizzata e senza registrazione aperta.
Calendario mensile e settimanale, con filtro per marchio e trascinamento per cambiare data.
Post: anteprima, ordine delle immagini, testo, canali, data, pulsante Approva.
Da approvare: elenco delle bozze.
Canali: stato del collegamento e scadenza dei token.
Cambiare la data di un post approvato è una modifica: il post torna in bozza e l'interfaccia lo dice.

Server MCP
Strumenti: list_brands, list_posts, get_post, create_draft, update_draft, delete_draft, create_upload_url, attach_media, propose_schedule.

Tutto ciò che crea resta in bozza.
Le immagini si caricano con un URL di caricamento temporaneo, non dentro la chiamata MCP.
L'accesso va protetto. Verificare nella documentazione attuale quale autenticazione OAuth richiedono i connettori personalizzati di Claude.
Pubblicazione
Ogni minuto il timer chiama un endpoint protetto da un segreto, che:

Prende i post approvati la cui ora è arrivata, bloccando le righe per evitare doppioni.
Pubblica su ogni canale e salva l'ID restituito da Meta.
Riprova solo gli errori temporanei, al massimo 3 volte. Se l'esito è incerto, controlla su Meta prima di riprovare.
Se fallisce, segna l'errore e manda un'email.
Se un post è in ritardo di oltre un'ora, non lo pubblica e avvisa.

Vincoli Meta da rispettare

Instagram richiede un profilo professionale e accetta solo immagini JPEG: convertire i PNG al caricamento.
Le immagini devono avere un URL raggiungibile da Meta al momento della pubblicazione.
La documentazione Instagram consultata non prevede la programmazione: la gestisce il timer. Usarlo anche per Facebook, così la logica è una sola.
Formati: post 1080×1350, storie 1080×1920.
Verificare nella documentazione attuale versione dell'API, permessi, durata dei token e pubblicazione delle storie su Facebook.
L'accesso standard copre le app usate solo da chi ha un ruolo nell'app Meta. Confermarlo presto con un post di prova.
Fasi
Prova Meta: script minimo che pubblica un'immagine su un canale di prova. Se Meta blocca, fermarsi qui e parlarne.
Base: progetto, stile, database, accesso, i due marchi.
Calendario e bozze, con caricamento delle immagini e approvazione.
Server MCP collegato a Claude.
Pubblicazione di post singoli, poi caroselli, poi storie.
Avvisi, controllo dei token e messa online sul dominio.
Fatto quando
Claude crea un carosello in bozza e appare nel calendario del marchio giusto.
Un post non approvato non esce, nemmeno a data passata.
Un post approvato esce una sola volta, anche se il timer parte due volte insieme.
Un errore su un canale non blocca l'altro e fa arrivare l'email.
Un post programmato a cavallo del cambio dell'ora esce all'ora italiana corretta.
Affiancata al sito dell'atletica, l'app usa gli stessi colori, caratteri e pulsanti.
La posta di atleticaavissansepolcro.it funziona come prima.
Fuori dalla prima versione
Statistiche, commenti, messaggi, reel e video, altri social, più utenti.

Cosa deve fare la persona
Creare gli account Vercel e Supabase, se non ci sono già.
Creare l'app su developers.facebook.com, con un ruolo per sé.
Verificare che i due Instagram siano professionali e, se il tipo di accesso lo richiede, collegati alle pagine Facebook.
Aggiungere il record DNS su Aruba.
Inserire di persona password, chiavi e token.
Fornire i due loghi: quello dell'atletica nel repository è ancora quello vecchio.
Dare l'ok prima della prima pubblicazione su canali reali.
Da verificare
Il piano gratuito di Vercel è per uso non commerciale: controllare se vale per una società sportiva.
Supabase gratuito va in pausa dopo una settimana di poca attività: controllare se il timer basta a evitarlo.
