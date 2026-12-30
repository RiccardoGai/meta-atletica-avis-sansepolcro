# Social planner for Triathlon Altotevere and Atletica Avis Sansepolcro

Private web app, used by one person, to prepare, approve and schedule Instagram and Facebook posts for the two clubs. The full plan is in `plan.md`; the Meta findings and trial script are in `docs/prova-meta.md`.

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

- Environment variables, Production only: `ALLOWED_EMAIL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`. Never `META_USER_TOKEN`.
- Database changes: `npx supabase db push --remote=<project ref> --dry-run`, then without `--dry-run`. Apply them before deploying the code that needs them.
- Supabase, Authentication: site URL `https://meta.atleticaavissansepolcro.it`, OAuth server on with path `/oauth/consent` and dynamic registration, new sign-ups off.
- DNS is on Aruba: only the record of the `meta` subdomain belongs to this app. Never touch the MX records or those of the main website.
