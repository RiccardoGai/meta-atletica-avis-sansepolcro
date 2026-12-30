# Social planner for Triathlon Altotevere and Atletica Avis Sansepolcro

Private web app, used by one person, to prepare, approve and schedule Instagram and Facebook posts for the two clubs.

## Rules

- No post goes out without a person's approval in the app.
- Code, file names and developer docs in English; everything the user reads in Italian. Page URLs in Italian.
- Tokens and keys stay on the server: never in `NEXT_PUBLIC_` variables, the repository or the logs.
- The browser never talks to the database. Every page and server action starts with `requireUser()` (`src/lib/session.ts`); data functions ask for the `Access` it returns.
- Images are the one exception: the browser uploads each file with a one-time signed address, then the server checks it and converts it to JPEG (`src/lib/images.ts`).
- The rules that must never break live in the database (`supabase/migrations`): changing an approved post sends it back to draft, `approve_post` always counts as the person (never call it from the MCP server), and a post that is going out is frozen.
- Dates are stored in UTC and shown in Europe/Rome.

## MCP server

Claude prepares drafts through `/api/mcp` (`src/lib/mcp.ts`). There is no tool to approve, and Claude can only change drafts.

- Access uses OAuth: Supabase Auth is the authorization server (OAuth server and dynamic registration on, authorization path `/oauth/consent`, site URL set to the address of the app).
- Anyone can register a client with any name, so `/oauth/consent` grants access only to Claude's known addresses (`src/lib/oauth.ts`).
- The tokens of OAuth clients carry `client_id`. The MCP server accepts only those, and the web app refuses them: otherwise Claude's token could be used to approve posts.
- The person can take the access back from the Canali page.

## Channels

The person signs in with Facebook from the Canali page, then matches each page with its club (`src/app/(app)/canali`). Instagram comes from the page it is linked to and uses the page's token.

- The Meta app needs `<address>/canali/meta` among its valid OAuth redirect URIs, plus `META_ID_APP`, `META_APP_SECRET` and `TOKEN_ENCRYPTION_KEY` on the server.
- Tokens are encrypted before reaching the database (`src/lib/token-crypto.ts`), in a table apart from the channels.
- Moving a channel to another page sends its approved posts back to draft.
- Claude cannot connect channels.

## Publishing

Every minute a timer in the database (`call_publisher`, pg_cron and pg_net) calls `/api/pubblica`, only when something is due. The route answers at once and works in the background (`src/lib/publish.ts`, `src/lib/publish-job.ts`).

- One post at a time on each channel, by time and then by order of creation. The next one waits until the one before is out or has failed.
- A story publishes its images one after the other. If one fails, the following ones do not go out.
- Images are prepared on Meta first, hidden; a single request then makes them public. Every step is saved, so a stopped run starts again from there.
- Nothing goes out twice: `start_sending` gives permission to send only once, and is saved before the request. After an unclear answer, the app first checks on Meta. Instagram containers say whether they were published; Facebook does not, so there the app stops and asks the person.
- Temporary errors are tried three times. A post more than one hour late does not go out. An error on one channel does not stop the other, and the person can try again from the post.
- A channel publishes only with `channels.can_publish` on, and posts for the others cannot be approved. It is off for new channels: `update public.channels set can_publish = true where ...`.
- The timer is off until `publisher_url` and `publisher_secret` (the same as `PUBLISH_SECRET`) are in the Supabase Vault; delete them to stop it.

## Alerts

The app writes to `ALLOWED_EMAIL` when a post does not go out (failed, late or with an unclear outcome), when Meta refuses a channel, and when the access to a channel ends within 14 days.

- The database records each alert together with its cause (`alerts`). The same timer calls the app, which sends them in one email (`src/lib/alerts.ts`). An email that fails is tried again every ten minutes for two days.
- Once a day the app asks Meta whether each token still works. The Canali page shows the last check and the expiry.
- Nobody is told if the whole app or the timer stops: the emails start from there. Late posts are reported when it works again.
- The mailbox is used only for this: not the `postmaster` one.

## Local development

Needs Node 22.18 or later and Docker.

1. `npm install`
2. `npm run db:start` prints the local URL and keys.
3. Copy `.env.example` to `.env` and fill it in.
4. Create the user with the `ALLOWED_EMAIL` address (registration is closed): with the local admin API, or from the Supabase dashboard for the online project.
5. `npm run dev`

`npm run db:stop` stops the local database and keeps its data.

## Checks

`npm test`, `npm run test:db` (needs the local database), `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`.

## Online

Vercel project on the personal account (not the work one), Supabase project in `eu-west-1`: `vercel.json` keeps the functions next to it, in Dublin.

- Environment variables, Production only: `ALLOWED_EMAIL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `META_ID_APP`, `META_APP_SECRET`, `TOKEN_ENCRYPTION_KEY`, `PUBLISH_SECRET`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`.
- Database changes: `npx supabase db push --remote=<project ref> --dry-run`, then without `--dry-run`. Apply them before deploying the code that needs them.
- Supabase, Authentication: site URL `https://meta.atleticaavissansepolcro.it`, OAuth server on with path `/oauth/consent` and dynamic registration, new sign-ups off.
- DNS is on Aruba: only the record of the `meta` subdomain belongs to this app. Never touch the MX records or those of the main website.
