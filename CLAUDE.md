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
schema with row-level security, email sign-in with open sign-up (spec 7.1),
households of two members (a member can remove the other or leave;
`leave_household()`, wrapped by `src/lib/server/household.ts`, which notifies the member who stays; the person who goes sees why on `/onboarding`, from `profile.left_household_*`; delete their own account, `src/lib/server/account.ts`; and download their data, `export_my_data()`), and per-user settings. On top of it: listings (manual entry with
Facebook paste, hourly fetching from Qasa and Simrishamns Bostäder) and
per-user scoring with sliders, and status tracking, shared notes and "not
interested" per listing (spec 7.3). That completes milestone 1 (spec section
11). Milestone 2 has started with push alerts (spec 7.4): after each hourly
fetch the same endpoint sends web push for new listings above each member's
threshold, holding them during quiet hours, and reminders before a last
application day or a viewing (spec 7.7). Search areas (spec 7.10) are
built early: each household picks its towns from a list of Swedish towns and
sets Qasa areas and local landlords under Sökning > Områden, and receives only its own areas' listings. Boio is a
third source (every area, by name), MKB Fastighets AB (Malmö) a second
landlord adapter, and the ingest merges the same home from
several sources into one listing (spec 5, `private.find_duplicate()`).
Finances and the landlord summary (spec 7.5, milestone 3) are built early
too: finance profiles per member, a summary with chosen fields as a PDF and
as share links that expire and can be revoked, a "Redo att söka" checklist of
the documents each member has ready (never the documents themselves;
`application_check`, `src/lib/finance/readiness.ts`), and a one-tap
"Ansökan som PDF" on each listing that uses the household's saved default
summary options (`/finances/summary.pdf?listing=<id>`). Application messages (spec
7.6) are built early too: household templates under Household and a message
composer on each listing. Each listing also shows an estimated monthly
cost and a rent-to-income check (spec 7.2, 7.5; `src/lib/costs.ts`), with
the estimates and income multiple under Ekonomi > Kostnader, and a
move-in cost (first rent, deposit read from the listing text, moving help;
`moveInCost()` in the same file). The feed's map (spec 7.8) has places and travel times:
own places and each search area's default places (OpenStreetMap) under
Sökning > Platser, and walking, cycling and driving times per listing from
OpenRouteService (`ORS_API_KEY`), cached in `commute_time`; commute time is
a scoring factor with per-member places, mode and target times
(`commute_minutes()`, `loadCommute()`). Housing queues
(spec 7.14) are built early: each member notes their queues and renewal
interval under Sökning > Köer and is reminded before a renewal, in the same
hourly run as the listing reminders. After a viewing each member rates a
listing on their own (spec 7.15, `listing_rating`), blind until both have
rated (`listing_ratings()`), and the listing page shows where they agree.

- The stack is decided (spec sections 9 and 13): **SvelteKit 3 with
  TypeScript** as a PWA, **Supabase** (Postgres, Auth, row-level security,
  Storage), a scheduled job that fetches listings, and Web Push for alerts.
- Hosting is **Vercel** (`@sveltejs/adapter-vercel`). Listings are fetched
  **hourly**, triggered by a free Supabase scheduled job (pg_cron + pg_net)
  that calls a protected fetch endpoint on Vercel (Vercel Hobby cron only runs
  daily). Keep the fetch logic behind that one endpoint so the trigger can move
  to Vercel Pro cron later if needed.
- `vercel.json` turns off Vercel deployments for `claude/*` branches: the
  Hobby plan allows 100 deployments a day, and Claude's pushes used them up.
  CI still runs on their pull requests; main and other branches deploy as before.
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
  profile and household; `login/`, `signup/` (create an account),
  `privacy/` (the public privacy notice), `auth/confirm/` (email link landing),
  `onboarding/` (create the household) and `logout/` sit outside it.
- `src/hooks.server.ts`: language (Paraglide), the Supabase client per request,
  and the login guard. Public paths are listed in `src/lib/auth.ts`.
- `src/lib/server/`: server-only code (Supabase clients, locale cookie).
- `src/lib/server/sources/`: one adapter per listing source, mapping into the
  common listing model; `index.ts` runs them for `/api/fetch-listings` once per
  distinct area key and saves each household's share through the
  `ingest_listings()` database function.
- The tabs are Bostäder (feed, `listings/`, `compare/`), Sökning, Ekonomi and
  Inställningar (plus Admin), regrouped by the job being done. The last three
  are sections with a section menu (`#lib/sections/SectionLayout.svelte`,
  shared with admin), each in its own `+layout.svelte`:
  `src/routes/(app)/search/` (Önskemål on `/search`, a member's own rent,
  rooms, distance and move-in; `areas/` a list, and `areas/[id]` to add or
  edit one; `places/` own and default places for travel times; `landlords/` suggestions;
  `queues/` housing queues; `towns/` the town picker's API),
  `finances/` (Inkomster on `/finances`, `costs/` monthly cost estimates and the
  income multiple, `summary/` the landlord summary, `templates/` message
  templates) and `settings/` (Notiser on `/settings`, `household/` members and
  invitations, `device/`, `account/`). `household/[...rest]/+server.ts`
  redirects the old `/household/...` addresses (`src/lib/legacy-routes.ts`).
  Each page saves only its own preference columns:
  `parseSearchForm()` and `parseAlertForm()` in `src/lib/preferences.ts`.
- `src/lib/area.ts`: search areas (spec 7.10) and their form;
  `src/lib/towns.ts`: the Swedish towns an area is picked from (the `town`
  table, seeded from GeoNames by `scripts/towns/build-seed.mjs`; the picker is
  `src/routes/(app)/search/TownPicker.svelte`);
  `src/lib/landlords.ts`: the landlord catalog's helpers. The catalog itself is
  the `landlord` table, managed on `/admin/landlords`, where households'
  suggestions are added or declined. A landlord is fetched only when its id is
  in `LANDLORD_ADAPTERS` (add a new landlord adapter there too, named by the
  landlord's id). The database accepts any catalog landlord as a source, so a
  new landlord adapter needs no migration; add its label in `labels.ts`, the
  `FetchedSourceName` type and both message files.
  `docs/landlord-adapters.md` is the step-by-step guide. Adding a landlord
  without an adapter opens a `landlord-adapter` GitHub issue
  (`src/lib/server/adapter-issue.ts`, needs `GITHUB_ISSUES_TOKEN`), and
  `.github/workflows/landlord-adapter.yml` has Claude build it from the
  issue. Landlords that list vacancies as plain text need no adapter: an
  admin stores the page as `landlord.vacancy_url`, and
  `src/lib/server/sources/vacancy-page.ts` reads it hourly (listings get the
  landlord's id as source; `sourceText()` in `labels.ts` shows its name).
  Landlords on Boio are seeded from Boio's landlord directory
  (`scripts/landlords/build-seed.mjs`) with `landlord.boio_slug` and their
  `municipalities`; their homes come through the Boio source (`viaBoio()`).
- `src/lib/scoring.ts`: the score (spec 6). Pure, so the feed recomputes it
  in the browser when a slider moves.
- `src/lib/alerts.ts`: which listings alert whom, quiet hours and the
  notification text (spec 7.4); `src/lib/server/alerts.ts` and `push.ts` send
  them, `src/lib/push/` turns notifications on in the browser and holds the
  settings page's "This device" card.
- `src/lib/notifications.ts`, `src/lib/notifications/` and
  `src/routes/(app)/notifications/`: the in-app notification list. Every
  alert and reminder that reaches a device is also saved in the
  `notification` table (`src/lib/server/notifications.ts`, pruned after 90
  days by the hourly run); the header's doorbell (`InboxLink.svelte`) shows
  the unread count and can move elsewhere on its own.
- `src/lib/reminders.ts`: which reminders are due for whom (before a last
  application day or a viewing, after days in Saved, a removed listing) and
  their text (spec 7.7); `src/lib/server/reminders.ts` sends them after the
  alerts in the same hourly run, logged in the `reminder` table.
- `src/lib/device.ts`: which phone and browser this is, and how it installs
  the app (pure, tested); `src/lib/install/` holds the live install state
  (`beforeinstallprompt`, caught early in `src/app.html`), the illustrated
  install steps and the setup slip on the feed.
- `src/lib/finance/`: finance forms, summary options and the landlord summary
  text (`summary.ts`) that the page, the share link (`src/routes/s/[token]`,
  public) and the PDF (`src/lib/server/summary-pdf.ts`) all render. The
  database decides which fields a summary holds (`summary_payload()`).
- `src/lib/theme/`: the colour schemes (Lampljus default, Grön dörr,
  Skymning, Marin) chosen per device by a `theme` cookie that
  `hooks.server.ts` puts on `<html data-theme>`, the picker under Settings >
  Enhet, the house-key logo and its window light (`glow.svelte.ts`). The
  tokens per scheme are at the top of `src/app.css`; see DESIGN.md.
- `src/lib/motion/`: page transitions (which way a navigation moves; the
  view transition itself starts in the (app) layout's `onNavigate`) and
  stamps that land once. The motion rules are in DESIGN.md, Motion.
- `src/lib/error-page/`: what the error pages say (404, a missing listing,
  offline, anything else) and `ErrorNotice.svelte`, rendered by
  `src/routes/(app)/+error.svelte` (inside the shell) and
  `src/routes/+error.svelte` (the front door, outside it).
  `src/routes/(app)/[...rest]` answers 404 for unknown addresses inside the
  shell; `src/error.html` is the last fallback.
- `src/lib/map/`: the map layout of the feed (spec 7.8). `pins.ts` turns
  scored listings into GeoJSON pins, counts those without a position and
  works out the first view; `style.ts` recolours OpenFreeMap's style from the
  scheme's CSS tokens; `pin-image.ts` draws the key-tag pins on a canvas;
  `ListingMap.svelte` is the only place MapLibre is imported (lazily, from
  `onMount`), and `MapView.svelte` adds the bottom sheet and desktop column.
  The feed page loads `MapView` only when `?layout=map`.
  A listing's own page shows its pin in a small `ListingMap` (`listingPin()`,
  cooperative gestures so the page still scrolls) and links to a maps app.
  `src/lib/listings/ListingTag.svelte` is the key tag the list and the map
  share.
- `src/lib/places.ts`: places and travel times (spec 7.8): choosing an
  area's default places from Overpass, matrix chunks, travel rows and the
  place form; `src/lib/places/` holds labels and `TravelTimes.svelte`.
  `src/lib/server/places.ts` looks up default places (Overpass), addresses
  (OpenRouteService geocoder) and travel times (OpenRouteService matrix,
  missing pairs from `pending_commute_times()`); `runPlaces()` in
  `operations.ts` runs it at the end of the hourly fetch and after an area
  refresh, and a listing's page (and `listings/[id]/travel`, for the map's
  sheet) computes its own missing times. The page is
  `src/routes/(app)/search/places/`, which also holds each member's commute
  settings for the commute factor; `loadCommute()` gives the feed, compare,
  listing page and alerts the minutes `scoreListing()` needs. The hourly run
  computes travel times before alerts.
- `src/lib/queues.ts`: housing queues (spec 7.14): time in the queue, the
  next renewal date and its state, the form and the reminder text. The
  database decides which reminders are due (`pending_queue_reminders()`);
  `src/lib/server/queue-reminders.ts` sends them after the listing
  reminders, logged in `queue_reminder`. The app never computes queue points.
- `src/lib/ratings.ts`: the household rating after a viewing (spec 7.15): the
  aspects, the form, `agreement()` and the saved view's mark; the card is
  `src/routes/(app)/listings/[id]/RatingCard.svelte`. Never part of the score.
- `src/lib/server/ai.ts`: the AI features' one entry point (spec 9; Vercel
  AI SDK with Claude through `@ai-sdk/anthropic`, `ANTHROPIC_API_KEY`).
  `generateStructured()` asks for one zod-validated JSON answer and never
  throws (`{ ok: false }` without a key, past the run's `createCallBudget()`
  cap, or on failure), so every AI feature must keep a non-AI fallback. Tests
  pass a `MockLanguageModelV4` from `ai/test` and need no key.
- `src/lib/messages.ts`: application message templates and their placeholders
  (spec 7.6), filled in on the listing page (`MessageComposer.svelte`).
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
- `.mcp.json`: the Supabase (read-only, this project) and Vercel MCP servers
  for Claude Code; sign in with `/mcp`. Holds no secrets.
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
  A table with personal data also goes into `public.export_my_data()` (the
  member's data download, spec 10).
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

## Debugging production

Production is the Vercel project `flyttapp` (https://flyttapp-kappa.vercel.app)
and the Supabase project `acwtqhldbdpinlvpqhfh`. Read before you change
anything: look at logs and run read-only SQL first, and ask the household
before any write to production (data, schema, env vars, deploys).

### How the moving parts run

- **Fetch and alerts:** a Supabase pg_cron job (`fetch-listings`, at :07 every
  hour) calls `POST /api/fetch-listings` with `Authorization: Bearer
<FETCH_SECRET>` through pg_net. The URL and secret come from Vault
  (`flyttapp_url`, `flyttapp_fetch_secret`). The endpoint runs every source
  once per distinct area key, saves each household's share via
  `ingest_listings()`, writes one `scrape_run` row per source run, then sends
  push alerts (`alert` rows) and reminders (`reminder` rows). It answers 502
  only when every source failed; its JSON answer (`results`, `alerts`,
  `reminders`) lands in `net._http_response`.
- **Changed search areas:** a trigger stamps `household.areas_changed_at`
  when an area is added, changed or removed. The (app) layout sees that it
  is newer than `areas_fetched_at` and calls `POST /api/refresh-areas`,
  which claims the fetch (`claim_area_refresh()`) and runs every source for
  that household only, without `scrape_run` rows. It asks the sources only
  for keys the hourly run has not fetched in the last 75 minutes (each run
  keeps what a key returned in `source_fetch`), and marks the listings it
  brings in `alerts_skipped` (`skip_area_refresh_alerts()`), so a new area's
  backlog alerts no one. The hourly run marks every
  household as fetched when it starts.
- **Errors in the app** are logged with `console.error` and show up in
  Vercel's runtime logs. Database functions raise short codes
  (`src/lib/errors.ts`); PostgREST errors such as `PGRST200` (unknown
  relationship) or `42P01` (missing table) after a deploy almost always mean a
  migration was not applied.

### Vercel

MCP (`.mcp.json`, tools `list_deployments`, `get_deployment`,
`get_runtime_logs`, `get_runtime_errors`) or the CLI (`npx vercel@latest`,
v64+; run `vercel link` once):

```sh
vercel logs --environment production --since 1h
vercel logs --environment production --query 'level:error' --since 6h
vercel logs --query 'fetch-listings' --since 2h   # bare words search the message
vercel logs requests --query 'httpStatus >= 500' --since 1h
vercel ls flyttapp                                  # recent deployments
vercel env ls                                       # names only; never print values
```

### Supabase

The Supabase MCP in `.mcp.json` is scoped to this project and read-only
(`execute_sql` runs as a read-only role; `get_logs` and `get_advisors` cover
API, Postgres, auth and cron logs). With the CLI, the repository is linked on
the household's Mac; this CLI version targets the local stack by default, so
always pass `--remote` for production:

```sh
npx supabase link --project-ref acwtqhldbdpinlvpqhfh   # once
npx supabase migration list --remote          # local vs applied migrations
npx supabase db push --remote --dry-run       # what would be applied
npx supabase db push --remote                 # apply (ask first)
# Migrations pasted into the SQL Editor are not in the CLI's history; mark them:
npx supabase migration repair --status applied <version> --remote
npx supabase inspect db long-running-queries --linked
```

Read-only checks (MCP `execute_sql`, or the SQL Editor). Never select
`finance_profile`, `share_link` tokens, Vault secrets or emails into a chat or
a PR; counts and ids are enough.

```sql
-- Did the hourly job run, and what did the app answer?
select status, return_message, start_time from cron.job_run_details
  order by start_time desc limit 5;
select status_code, left(content, 500), created from net._http_response
  order by created desc limit 5;
-- What each source found (errors is set when a run failed).
select source, started_at, finished_at, found, new, errors from public.scrape_run
  order by started_at desc limit 20;
-- Listings per household and source, and how many are live.
select l.household_id, s.source, count(*) as total,
  count(*) filter (where l.removed_at is null) as live, max(l.last_seen_at)
  from public.listing l join public.listing_source s on s.listing_id = l.id
  group by 1, 2 order by 1, 2;
-- Households, their members and search areas.
select h.id, h.created_at, (select count(*) from public.profile p where p.household_id = h.id) as members
  from public.household h;
select household_id, name, qasa_area, landlords from public.search_area;
-- Alerts sent and held (sent_at null while sending).
select created_at, sent_at, score from public.alert order by created_at desc limit 20;
-- Is a migration applied? (CLI history may be empty, see repair above)
select to_regclass('public.finance_profile') is not null as finances_applied;
```

To trigger a fetch right away, run the `select net.http_post(...)` part of the
job in `supabase/README.md` in the SQL Editor (this writes listings: ask
first).

## Repository is public

This GitHub repository is public. Do not commit names, contact details,
finances or other personal data of the household, real share-link tokens, or
secrets. Use made-up sample data in fixtures and examples.

## Working style

- **Migrations go first.** Every PR that adds a file in
  `supabase/migrations/` must start its description with
  `⚠️ Migration: apply <file> before merging`, plus whether it is safe to
  apply while the current app runs. The migration must be applied to
  production (`npx supabase db push --remote`) before the PR is merged, or
  the deployed code breaks against the old schema. After merging, confirm it
  is applied with a read-only check (see Debugging production).

- Small pull requests, one feature or spec change each, opened as drafts.
- Nightjar (`factory.json`) can build issues unattended on the household's
  Mac: it runs `npm run lint`, `check`, `test` and `build` after every
  Ticket, and holds any draft that touches `supabase/migrations/` or
  `vercel.json` for a person (`tripwires`). Its check does not run
  `npm run test:db`, which CI still does. A Nightjar draft that adds a
  migration still needs the `⚠️ Migration` line above at the top of its
  description before it is merged.
- Write commit messages and code comments in English.

<!-- prettier-ignore-start -->
<!-- nightjar:begin release=0.10.9 hash=f6cd2319e83c -->
## Nightjar

[Nightjar](https://github.com/nonameolsson/nightjar) builds this repo's work with nobody at the keyboard: it reads Tickets from GitHub Issues and has a Coding agent build each one. When you file work, file it so Nightjar can build it.

- File a Feature and its Tickets by writing a Feature file and running `nightjar create --dry-run FILE`, then `nightjar create FILE`; the `feature` skill (`/nightjar:feature`, or `nightjar-feature` where `nightjar init --skills` copied it) does this from an agreed idea.
- Every Ticket has an `Acceptance criteria` heading with a checklist of `- [ ]` lines under it. A Ticket may name the Tickets that block it ("blocked by" links), and may carry `**Model:**` and `**Effort:**` lines of its own.
- A small job may be a Lone issue instead: one item whose body is the spec and holds the same `Acceptance criteria` checklist.
- A sub-issue (on Azure DevOps, a child work item) is its Feature's Ticket and builds only with that Feature's Go, never on its own: link work meant to build on its own with a blocking link ("blocked by" links) or a mention instead.
- Never add Signals by hand. `ready-for-agent` and `factory-go` are Signals, shown as labels: `nightjar create` puts `ready-for-agent` on each Ticket it makes, and `factory-go` is the person's.
- Never give the Go yourself, and never assign a Feature to start its build: the person gives the Go, after reading the Feature.
- A Feature that builds on work not yet merged names that work's Ticket as a blocker. Before the person gives it the Go, read it again against the base branch: every path, key and rule it names must still exist.
- On a draft pull request Nightjar opened, don't post plain reply comments in an open thread or the conversation: a comment without Nightjar's "Built by Nightjar" footer counts as Feedback and starts a round. A comment in a Review thread that is resolved does not count. Settle a Review's item by replying with its Choice letter, or resolve the thread.
- Before the person gives a draft's Feature the Go again, check its pull request: checks green on the head commit, no merge conflict, and every item for a person answered. A pull request with a conflict runs no checks: merge the base branch in first.
Read [the Ticket contract](https://github.com/nonameolsson/nightjar/blob/main/docs/ticket-contract.md) for the full rules, and [Write a Feature](https://github.com/nonameolsson/nightjar/blob/main/docs/articles/write-a-feature.md) for the steps.
<!-- nightjar:end -->
<!-- prettier-ignore-end -->
