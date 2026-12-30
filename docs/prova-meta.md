# Fase 1: prova di pubblicazione su Meta

Serve a sapere, prima di costruire l'app, se Meta ci lascia pubblicare con l'accesso standard.

## Preparazione

1. Verifica che l'Instagram di prova sia professionale e collegato alla sua pagina Facebook.
2. Su developers.facebook.com crea un'app, con un ruolo per te, e abilita la gestione delle pagine e la pubblicazione su Instagram tramite accesso con Facebook.
3. Apri il Graph API Explorer, scegli l'app e chiedi un token utente con questi permessi: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`. Nella finestra di Facebook autorizza la pagina e l'Instagram di prova.
4. Copia `.env.example` in `.env` e incolla lì il token. Dura circa un'ora. Non incollarlo in chat.

## Prova

```sh
npm run meta
```

Legge soltanto: mostra permessi, pagine e Instagram collegati. Poi, con l'ID della pagina e un'immagine JPEG pubblica (proporzioni tra 4:5 e 1.91:1, massimo 8 MB):

```sh
npm run meta -- --page ID --channel facebook --image https://...
npm run meta -- --page ID --channel instagram --image https://...
```

Così mostra solo cosa farebbe. Con `--draft` carica la foto su Meta senza pubblicarla: nessuno la vede e scade dopo circa 24 ore. Con `--confirm` pubblica subito.

## Esito

La prova è riuscita se entrambi i post escono **e si vedono da una finestra anonima o da un account senza ruolo nell'app**. La documentazione letta non dice se i post di un'app non ancora "Live" sono visibili a tutti: va controllato qui. Alla fine cancella i post di prova.

## Cosa dice la documentazione (letta il 29/12/2026)

| Tema                       | Risposta                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Versione API               | v27.0, del 4 novembre 2026                                                                                           |
| Accesso                    | Quello standard basta per chi ha un ruolo nell'app                                                                   |
| Token                      | Utente: circa 60 giorni, dopo lo scambio. Pagina, ricavato da quello: nessuna scadenza fissa, ma può essere revocato |
| Instagram                  | Solo JPEG, fino a 8 MB, larghezza 320-1440 px. Caroselli fino a 20 elementi, tagliati sulle proporzioni del primo    |
| Limiti Instagram           | 100 post in 24 ore; la sezione caroselli dice 50. Un contenitore scade dopo 24 ore                                   |
| Testo alternativo          | Fino a 1000 caratteri, non per le storie                                                                             |
| Programmazione Instagram   | Non prevista                                                                                                         |
| Storie Facebook            | Possibili: foto non pubblicata, poi `POST /{page-id}/photo_stories`                                                  |
| Vercel gratuito            | Solo uso "personal or non-commercial"; nessuna definizione trovata per una società sportiva                          |
| Supabase gratuito          | Pausa dopo una settimana di poca attività; non è scritto se `pg_cron` conta                                          |
| Connettori Claude          | OAuth con PKCE S256 e registrazione dinamica del client; ritorno su `https://claude.ai/api/mcp/auth_callback`        |
| Supabase come server OAuth | Incluso nel piano gratuito, con registrazione dinamica                                                               |
