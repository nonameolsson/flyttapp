# CLAUDE.md

This file guides Claude Code (claude.ai/code) when working in this repository.

## Project

Flyttapp is a private web app that helps one household find a rental home
(starting with Simrishamn, Skåne) and keep track of the move: it collects
rental listings from several sources, scores them against each user's own
weights, sends push alerts for strong matches, tracks application status, and
produces a landlord-ready finance summary.

**The product spec is [docs/SPEC.md](docs/SPEC.md). Read it before planning
any feature.** Section numbers in the spec (e.g. "7.4 Alerts") are the shared
vocabulary for features; refer to them in issues, PRs and commits.

## Current state

The app foundation is in place: SvelteKit + TypeScript scaffold, Supabase
schema with row-level security, invite-only sign-in, one household with two
members, and per-user settings. On top of it: listings (manual entry with
Facebook paste, hourly fetching from Qasa and Simrishamns Bostäder) and
per-user scoring with sliders, and status tracking, shared notes and "not
interested" per listing (spec 7.3). That completes milestone 1 (spec section
11). Milestone 2 has started with push alerts (spec 7.4): after each hourly
fetch the same endpoint sends web push for new listings above each member's
threshold, holding them during quiet hours. Search areas (spec 7.10) are
built early: each household sets its towns, Qasa areas and local landlords on
the household page, and receives only its own areas' listings. Boio is a
third source (every area, by name), and the ingest merges the same home from
several sources into one listing (spec 5, `private.find_duplicate()`).
Finances and the landlord summary (spec 7.5, milestone 3) are built early
too: finance profiles per member, a summary with chosen fields as a PDF and
as share links that expire and can be revoked.

- The stack is decided (spec sections 9 and 13): **SvelteKit 3 with
  TypeScript** as a PWA, **Supabase** (Postgres, Auth, row-level security,
  Storage), a scheduled job that fetches listings, and Web Push for alerts.
- Hosting is **Vercel** (`@sveltejs/adapter-vercel`). Listings are fetched
  **hourly**, triggered by a free Supabase scheduled job (pg_cron + pg_net)
  that calls a protected fetch endpoint on Vercel (Vercel Hobby cron only runs
  daily). Keep the fetch logic behind that one endpoint so the trigger can move
  to Vercel Pro cron later if needed.
- Do not add dependencies unless the feature needs them.

## Commands

Node.js 22.17 or later.

- `npm run dev`: dev server (needs a `.env`, see `.env.example`)
- `npm run build`: production build for Vercel
- `npm run check`: type-check (svelte-check)
- `npm run lint`: Prettier check and ESLint; `npm run format` fixes formatting
- `npm test`: unit tests (Vitest, `src/**/*.spec.ts`)
- `npm run test:db`: applies `supabase/migrations` to a throwaway local
  Postgres (with a small stand-in for Supabase's `auth` schema) and runs the
  SQL tests in `supabase/sql-tests`. Needs PostgreSQL binaries, not Docker.

CI (`.github/workflows/ci.yml`) runs all of these on every pull request.

## Folder layout

- `src/routes/`: pages. `(app)/` holds everything behind login and loads the
  profile and household; `login/`, `auth/confirm/` (email link landing),
  `onboarding/` (create the household) and `logout/` sit outside it.
- `src/hooks.server.ts`: language (Paraglide), the Supabase client per request,
  and the login guard. Public paths are listed in `src/lib/auth.ts`.
- `src/lib/server/`: server-only code (Supabase clients, locale cookie).
- `src/lib/server/sources/`: one adapter per listing source, mapping into the
  common listing model; `index.ts` runs them for `/api/fetch-listings` once per
  distinct area key and saves each household's share through the
  `ingest_listings()` database function.
- `src/lib/area.ts`: search areas (spec 7.10) and their form;
  `src/lib/landlords.ts`: the local landlords a household can turn on per area
  (add a new landlord adapter there too).
- `src/lib/scoring.ts`: the score (spec 6). Pure, so the feed recomputes it
  in the browser when a slider moves.
- `src/lib/alerts.ts`: which listings alert whom, quiet hours and the
  notification text (spec 7.4); `src/lib/server/alerts.ts` and `push.ts` send
  them, `src/lib/push/` turns notifications on in the browser.
- `src/lib/finance/`: finance forms, summary options and the landlord summary
  text (`summary.ts`) that the page, the share link (`src/routes/s/[token]`,
  public) and the PDF (`src/lib/server/summary-pdf.ts`) all render. The
  database decides which fields a summary holds (`summary_payload()`).
- `src/lib/listings/`: listing text parsing (Facebook paste, condition
  keywords), the manual entry form, status and notes helpers (time zones,
  .ics) and display labels.
- `src/lib/supabase/database.types.ts`: hand-written types for the schema;
  update them with every migration.
- `src/env.ts`: environment variables (SvelteKit 3 `defineEnvVars`), read via
  `$app/env/public` and `$app/env/private`.
- `src/service-worker/`: PWA service worker; `static/manifest.webmanifest`.
- `messages/sv.json`, `messages/en.json`: UI text (Paraglide). Swedish is the
  base locale. Add every new string to both files.
- `.claude/`: Impeccable design skills (`/impeccable`, see impeccable.style),
  its subagents and its design-check hook. Vendored; refresh with
  `npx impeccable update`, don't edit by hand.
- `supabase/`: migrations, email templates, local config and SQL tests; see
  `supabase/README.md` for how accounts and invitations work.

## Code conventions

- SvelteKit 3: import from `#lib/...` (package.json `imports`, not `$lib`) with the file extension for TypeScript
  files (`#lib/auth.ts`). Use `resolve()` from `$app/paths`
  with route ids (e.g. `resolve('/(app)/settings')`) for links.
- Talk to Supabase from the server (`locals.supabase`, which acts as the user
  so RLS applies). Use `createAdminClient()` only where RLS must be bypassed.
- Database functions raise short error codes (e.g. `household_full`); map them
  to UI text in `src/lib/errors.ts`.
- New tables: enable RLS, scope rows to the household with
  `private.current_household_id()`, grant only what is needed (the API does
  not expose new tables automatically), and add SQL tests.
- Paraglide loads its plugins from cdn.jsdelivr.net at build time.

## Spec conventions

- The spec is v1.0 and ready to build. Markers: **✅ Decided** (agreed with
  the household), **🟡 Default** (chosen so building can start; may change),
  **⏭️ Later** (not in v1). Do not build ⏭️ items unless asked.
- Section 12 lists every question raised and its outcome; keep its numbering
  stable. When a default is confirmed or changed, update the inline text and
  section 12, and add a row to the decisions log in section 13.
- Keep the spec in English. The app UI is Swedish (default) and English.
- Bump the status/version line at the top of the spec on meaningful changes.
- Milestones are in section 11; build in that order unless told otherwise.

## Rules that come from the spec

- Rentals only, never property for sale.
- Two logins per household; data (listings, statuses, notes, finances) is
  shared per household, while slider weights, alert threshold and language are
  per user. Scope every table to the household with row-level security.
- Never store personal identity numbers (personnummer), bank details, ID
  copies or payslips.
- Scraping: respect each site's terms of use and robots.txt, keep request rates
  modest, identify the client honestly, prefer official APIs or feeds.
  Facebook is manual paste only. Hemnet terms restrict automated collection.
  Blocket's housing category closed in 2025; its rentals moved to Qasa.
- Each listing source is its own adapter that maps into the common listing
  model (spec section 8).
- Secrets (Supabase keys, API keys, VAPID keys) live only in the hosting
  provider's environment settings, never in the repository.
- Finance and other personal data live only in Supabase, behind login.

## Repository is public

This GitHub repository is public. Do not commit names, contact details,
finances or other personal data of the household, real share-link tokens, or
secrets. Use made-up sample data in fixtures and examples.

## Working style

- Small pull requests, one feature or spec change each, opened as drafts.
- Write commit messages and code comments in English.
