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
`leave_household()`, wrapped by `src/lib/server/household.ts`, which notifies the member who stays; the person who goes sees why on `/onboarding`, from `profile.left_household_*`; delete their own account, `src/lib/server/account.ts`; and download their data, `export_my_data()`), and per-user settings. An invited person counts as a member from the moment the email is sent and shows as waiting until they sign in (`household_waiting_members()`; `waitingInvite()` in `src/lib/household.ts` says whether an email has gone out, `WaitingInvite.svelte` what can be done); someone with a household of their own is asked in the app instead (`my_household_invitation()`, `InvitationCard.svelte`). On top of it: listings (manual entry with
Facebook paste, hourly fetching from Qasa and Simrishamns Bostäder) and
per-user scoring with sliders, and status tracking, shared notes and "not
interested" per listing (spec 7.3). That completes milestone 1 (spec section
11). Milestone 2 has started with push alerts (spec 7.4): after each hourly
fetch the same endpoint sends web push for new listings above each member's
threshold, holding them during quiet hours, and reminders before a last
application day or a viewing (spec 7.7). Search areas (spec 7.10) are
built early: each household picks its towns from a list of Swedish towns and
sets Qasa areas and local landlords under Sökning > Områden, and receives only its own areas' listings. Boio is a
third source (every area, by name), MKB Fastighets AB (Malmö), HKM, Stångåstaden (Linköping), Stena Fastigheter (its first-come homes) and Thule Fastigheter have
landlord adapters, landlords on the same system as Simrishamns Bostäder share
`rental-object-list.ts` (Telge, Sollentunahem and Sveafastigheter in `rental-object-landlords.ts`), Balder (`balder.ts`, a page per municipality and each new home's own page; a new municipality goes in its list and in the catalog), Bostadsförmedlingen i Stockholm (`bostadsformedlingen.ts`, a housing agency
turned on like a landlord, keyed by the area's municipality), and the ingest merges the same home from
several sources into one listing (spec 5, `private.find_duplicate()`);
admins split a wrong merge off or mark a broken listing removed under Admin >
Annonser (`admin_find_listings()`, `admin_split_listing_source()`, issue #121;
`listing.removed_by_admin_at` keeps the fetch from bringing it back), and
pause a broken source under Admin > Hämtning (`source_pause`, issue #120;
the fetch skips it and logs `scrape_run.skipped = 'paused'`).
Finances and the landlord summary (spec 7.5, milestone 3) are built early
too: finance profiles per member, a summary with chosen fields as a PDF and
as share links that expire and can be revoked, a "Redo att söka" checklist of
the documents each member has ready (never the documents themselves;
`application_check`, `src/lib/finance/readiness.ts`, `loadReadiness()`; what is left is also said on a home's page, `BeforeApplying.svelte`), and a one-tap
"Underlaget som PDF" on each listing that uses the household's saved default
summary options (`/finances/summary.pdf?listing=<id>`). Application messages (spec
7.6) are built early too: household templates under Vi > Ansökan and a
message composer on each listing. Each listing also shows an estimated monthly
cost and how many times the rent the household's income is (spec 7.2, 7.5;
`src/lib/costs.ts`; a fact, never a verdict, and the income itself stays on the
server), with the estimates changed with "Justera" beside them
(`CostAdjust.svelte`, `saveCosts()`), what the landlord asks for in its own
policy's words (`src/lib/landlord-notes.ts`, `LandlordAsks.svelte`; a note says
when it was read, and an unknown landlord is said to be unknown), and a
move-in cost (first rent with fees and the deposit read from the listing text;
`moveInCost()` in the same file). The feed's map (spec 7.8) has places and travel times:
own places and each search area's default places (OpenStreetMap) under
Vi > Platser, and walking, cycling and driving times per listing from
OpenRouteService (`ORS_API_KEY`), cached in `commute_time`; commute time is
a scoring factor with per-member places, mode and target times
(`commute_minutes()`, `loadCommute()`; a place still being looked up is
`undefined` and marks the score incomplete, `commuteStops()` names the places). Bus and train times to own places come
from ResRobot (`RESROBOT_API_KEY`, issue #197) as the mode `transit`. Housing queues
(spec 7.14) are built early: each member notes their queues and renewal
interval under Vi > Köer and is reminded before a renewal, in the same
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
- Vercel does not build: `vercel.json` turns off its Git integration, because
  builds on Vercel used up the Hobby plan's 3 hours of build CPU a month and
  paused the account. GitHub Actions builds (`vercel build`) and uploads the
  output (`vercel deploy --prebuilt`): each pull request gets a preview and
  each merge to main goes to staging (`flyttapp-staging.vercel.app`), both
  with Vercel's Preview variables and the staging Supabase project
  (`.github/workflows/ci.yml`). Production is deployed only by the Release
  workflow (`release.yml`, on a published GitHub release, or by hand).
  Staging and releases apply new migrations to their Supabase project
  themselves before deploying (`.github/actions/supabase-migrate`,
  `SUPABASE_DB_URL` per GitHub environment); nobody runs `db push` by hand.
  Pushes that only touch docs, tests, scripts or migrations skip the app
  deploy (`scripts/ci/app-changed.sh`). See `docs/deployments.md`.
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
  `onboarding/` (the first-run setup wizard: household, town, wishes,
  invitation and device, or the new home's address in place of town and wishes, `src/lib/onboarding.ts`,
  what it knows in `src/lib/server/onboarding.ts`; the (app) layout sends a
  member there until `profile.onboarded_at` is set) and `logout/` sit outside it.
- `src/hooks.server.ts`: language (Paraglide), the Supabase client per request,
  and the login guard. Public paths are listed in `src/lib/auth.ts`.
- `src/lib/server/`: server-only code (Supabase clients, locale cookie).
- `src/lib/rent-comparison.ts`: a listing's rent per m² beside that of similar
  homes (spec 7.2). `private.comparable_rent()` decides what is alike and counts
  fetched homes of every household, each once, never entered or pasted ones
  (the low-rent warning of issue #21 is to use it too); members get only the
  median, the quartiles and the count (`rent_comparison()`), and the
  household's own alike homes from `similar_listings()`, which repeats the
  rule: change both together. `listing.municipality` is filled by a trigger
  from the town table. The listing page's two rows are `RentComparison.svelte`
  and `RentRules.svelte` (who has to agree to a second-hand letting and which rent rule
  applies; read the laws before changing it).
  With too few alike homes the row shows SCB's median rent per m² in the
  municipality (`src/lib/rent-scb.ts`, built by `scripts/rents/build-scb.mjs`
  and renewed each October), with no verdict.
- `src/lib/server/sources/`: one adapter per listing source, mapping into the
  common listing model (`home-pages.ts` reads what is only on a home's own page, once per home:
  floor plans, left as `floorPlans` in the raw record for `src/lib/listings/floor-plans.ts`); `index.ts` runs them for `/api/fetch-listings` once per
  distinct area key and saves each household's share through the
  `ingest_listings()` database function.
- The tabs are Flytten (`/move`, first and only while there is a move, see `src/lib/move-plan.ts` below; once a member's search is over only it and Vi show, `tabsShown()`, and Hitta's and På gång's pages count under Vi), Hitta (`/`: the feed of homes nobody has acted on), På gång
  (`/ongoing`: those the household has, `src/lib/listings/ongoing.ts` sorts them by what
  they ask for, `src/lib/server/ongoing.ts` loads them, scores the saved ones and counts what is due today for
  the tab's dot; `status-actions.ts` beside it has the form actions it shares with the feed; also `compare/`, `shortlists/`) and Vi (`/us`: a list of the pages about
  the household and the app). `src/lib/nav/tabs.ts` says which tab and section menu a page
  belongs to, whatever its address (add a new page there); a home belongs to the tab it was opened from
  (`home-tab.svelte.ts`). Section menus use `#lib/sections/SectionLayout.svelte`, in each
  folder's `+layout.svelte`:
  `src/routes/(app)/search/` (under Hitta: Önskemål on `/search`, a member's own rent,
  rooms, distance and move-in; `areas/` a list, and `areas/[id]` to add or
  edit one; `landlords/` suggestions; `towns/` the town picker's API; but `places/`, own and
  default places for travel times, and `queues/`, housing queues, are under Vi),
  `finances/` (Om er on `/finances`: the checklist, work and income, the
  housing reference, the combined income and the household's size; `summary/`
  Ansökan: the landlord summary, share links, introduction and message
  templates; `costs/` and `templates/` only redirect) and `settings/` (Notiser on `/settings`, `household/` members and
  invitations, `device/`, `account/`). All pages under Vi share one menu,
  `src/lib/us/UsSections.svelte`, on a wide screen only; a row on `/us` says how things stand, for both
  members (`queuesAnswer()`, `papersLeft()`), and is red only when the member must act. `household/[...rest]/+server.ts`
  redirects the old `/household/...` addresses (`src/lib/legacy-routes.ts`).
  A home saved in Hitta stays in the list until the member goes to another tab
  (`acted-on.svelte.ts`, `inFeedView()`). The app opens on På gång (or Flytten, for a moving task) once a day when something is due.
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
  (`src/lib/server/adapter-issue.ts`, needs `GITHUB_ISSUES_TOKEN`) that is
  given to Nightjar at once (the admin's tap is the Go, the one place the app
  gives it). Its agent has no network, so `setup` in `factory.json` first runs
  `scripts/landlords/evidence.mjs` (rules in `src/lib/landlord-evidence.ts`),
  which reads the landlord's site into `landlord-evidence/`. Landlords that list vacancies as plain text need no adapter: an
  admin stores the page as `landlord.vacancy_url`, and
  `src/lib/server/sources/vacancy-page.ts` reads it hourly (listings get the
  landlord's id as source; `sourceText()` in `labels.ts` shows its name).
  Each read also hashes the page's other text (`pageFingerprint()`); when
  it changes without a new listing, `src/lib/server/vacancy-pages.ts`
  records it (`record_vacancy_page()`) and tells the households that follow
  the landlord after the queue reminders, linking to
  `/landlords/[id]/vacancies`, a page with a link on to the landlord's page
  (issue #51). The page's text is kept too (`pageText()`, the change's
  `before_text` and `after_text`), and before the notices go out the small
  AI model describes what changed in one sentence (issue #160,
  `describeVacancyPageChanges()`, `src/lib/vacancy-page-change.ts`), within
  the hourly run's call budget, which the summaries stage shares.
  Landlords on Boio are seeded from Boio's landlord directory
  (`scripts/landlords/build-seed.mjs`) with `landlord.boio_slug` and their
  `municipalities`; their homes come through the Boio source (`viaBoio()`).
- `src/lib/scoring.ts`: the score (spec 6). Pure, so the feed recomputes it
  in the browser when a slider moves.
  Its hard filters (`hidden`) are rent, distance and the member's answer about
  second-hand homes (`secondHandRuledOut()`), which also leaves them out of the
  digest. Whoever loads listings to score needs `contract_type` and
  `available_to`, `pending_alerts()` and `pending_digests()` included.
- `src/lib/listings/feed.ts`: the feed's rules (spec 7.2): what counts as new,
  the order (homes that ended last, `hasEnded()`, also in `sortItems()`), the stamp,
  when a tag names the last application day (`closing()`) and the filters in the URL.
  The feed page builds 30 homes at a time (`buildMore()`), so a home may not be in
  the page yet; an action that removes what had focus calls `keepPlace()`.
- `src/lib/alerts.ts`: which listings alert whom, quiet hours and the
  notification text (spec 7.4); `src/lib/server/alerts.ts` and `push.ts` send
  them. `src/lib/digest.ts` is the daily digest (issue #54, per member under
  Notiser: off, only, or with alerts): the database says whose digest time
  has passed and what is new since their last one (`pending_digests()`,
  recorded in `digest`), `src/lib/server/digests.ts` sends it after the
  alerts in the hourly run; `src/lib/push/` turns notifications on in the browser and holds the
  settings page's "This device" card and the line on Notiser that says whether
  this device gets any (`DeviceState.svelte`).
- `src/lib/notifications.ts`, `src/lib/notifications/` and
  `src/routes/(app)/notifications/`: the in-app notification list. Every
  alert and reminder that reaches a device is also saved in the
  `notification` table (`src/lib/server/notifications.ts`, pruned after 90
  days by the hourly run); `notifications/notice.ts` words each row as of now, from its listing (days, status, "Snart"); `read_at` is seen (the count), `opened_at` opened (the "Ny" mark, `/api/notifications/open`, also called by the service worker for a tapped push); the header's doorbell (`InboxLink.svelte`) shows
  the unread count and can move elsewhere on its own. The same count is the
  number on the app's icon (`app-badge.ts`): `unread.svelte.ts` holds it in the
  browser and asks again when the app comes back on screen and at most once a minute while
  moving between pages, and a push carries
  it to the service worker (`unread`, the last argument of `deliver()`, from
  `unreadWith()`; pass it from every new sender).
- `src/lib/reminders.ts`: which reminders are due for whom (before a last
  application day or a viewing, after days in Saved, a removed listing) and
  their text (spec 7.7); `src/lib/server/reminders.ts` sends them after the
  alerts in the same hourly run, logged in the `reminder` table.
- `src/lib/follow-up.ts`: the day to ask whether a landlord has answered an
  application (issue #220), one rule for the reminder (kind `follow_up`), the listing
  page's Now card and På gång (`isSilent()`). Counted from Applied, the latest sent
  letter (`isSentNote()`; `pending_reminders()` knows such notes by their first words),
  the last application day or `listing.kept_waiting_at` (`keep_waiting()`; `kept_waiting_by` is who chose to).
- An offer's last day to answer is `listing_status.answer_by`, only with
  `offered` (issue #270): reminded as kind `answer`, and what saying no or
  signing costs is `offerRulesFor()` in `src/lib/landlord-notes.ts`, only as a
  landlord's own rules say it. Saying no to an offer, or signing one with such
  a rule, shows `OfferRules.svelte` and saves only on confirming (in
  `StatusChoices.svelte` and the listing page's steps: a new way to change a
  status must do the same). Its reminders go at 09:00 (`answerSendTime()`), and
  an open offer is a step on På gång.
- `src/lib/home-changes.ts`: what a source changed about a home (issue #219,
  spec 7.2, 7.4): the wording, several changes as one (`netChanges()`), the
  feed's mark, the listing page's earlier rent and its moved dates
  (`recentChange()`); `notification.change_id` lets the in-app list close a
  notice once the home says something else. `ingest_listings()` records them in
  `listing_change` (`private.record_listing_changes()`, comparing a source
  with its own last values, `listing_source.stated_*`);
  `src/lib/server/home-changes.ts` sends what `pending_listing_changes()` says
  after the reminders, logged in `listing_change_notice`. A new version of
  `ingest_listings()` must keep both.
- `src/lib/status-notices.ts`: telling a member when the other one changes a
  status or books a viewing (spec 7.4): the text, what was taken back and
  what counts as important (`wantsToKnow()`). A
  trigger on `listing_status` queues each change in `status_notice`
  (`pending_status_notices()` gives what has settled);
  `src/lib/server/status-notices.ts` sends it. Call `tellOtherMember()` after
  every `saveStatus()` in a route: it sends about 17 seconds later with
  `waitUntil()`, and the hourly run sends what was held or failed.
- `src/lib/listings/opinions.ts`: asking the other member about a home (spec 7.3, issue #406): what is
  asked at which stage (`opinionStage()`), where the two stand and the wording; pure. `opinion-changes.ts`
  beside it holds the changes at the tap, `src/lib/server/opinions.ts` the form actions, and
  `Opinions.svelte` on the listing page shows it (`#question`). Written only through the database functions,
  which queue the notices (`opinion_notice`, `src/lib/opinion-notices.ts`, sent by `status-notices.ts`).
  An answer never changes a status, hides a home or moves the score.
- `src/lib/device.ts`: which phone and browser this is, and how it installs
  the app (pure, tested); `src/lib/install/` holds the live install state
  (`beforeinstallprompt`, caught early in `src/app.html`), the illustrated
  install steps and the setup slip on the feed.
- `src/lib/contact.ts`: a member's phone number (`parsePhone()`, stored
  compact) and how many will live in the home, both for the landlord summary.
  Contact details (`contact`) are never in `AI_SUMMARY_FIELDS`.
- `src/lib/admin-forms.svelte.ts` (`AdminForms`): how the admin pages send a form:
  one at a time, and the keyboard's place goes back to the button, or to the
  answer (`data-answer`) when the button is gone. Ask first with `confirmed()`
  before anything that cannot be undone. A `<details>` around a form binds its
  `open`, or it folds while the form is sent. A
  `<details>` that a page opens on a condition takes `keptOpen()`
  (`src/lib/kept-open.ts`), so it never folds under the member. `admin-dates.ts` writes the dates.
  Admin > Hushåll edits areas with the members' `AreaForm.svelte` (its `admin`
  prop).
- `src/lib/finance/`: finance forms, summary options and the landlord summary
  text (`summary.ts`) that the page, the share link (`src/routes/s/[token]`,
  public) and the PDF (`src/lib/server/summary-pdf.ts`) all render. The
  database decides which fields a summary holds (`summary_payload()`).
  A member's photo for landlords (`member_photo`, a small base64 JPEG in the
  database, not in Storage) is in that payload too, as a `data:` address in the
  `SummaryDoc`; `photo.ts` makes it small and `MemberPhotos.svelte` on Ansökan adds it.
  One photo of both (`of_both`, beside each member's own; `in_use` says which
  landlords see) is the payload's own `photo`, and no member has one then.
- `src/lib/theme/`: the colour schemes (Lampljus default, Grön dörr,
  Skymning, Marin) chosen per device by a `theme` cookie that
  `hooks.server.ts` puts on `<html data-theme>`, the picker under Vi >
  Enhet, the house-key logo and its window light (`glow.svelte.ts`). The
  tokens per scheme are at the top of `src/app.css`; see DESIGN.md.
- `src/lib/nav/`: the phone's shell (under 40rem, or a low touch screen;
  `PHONE_SHELL`): `top-bar.ts` gives each page
  its title and way back in the top bar (add a line for a new page; a test
  compares it with `src/routes`), `opened-from.ts` makes the arrow a real step
  back to whatever page opened this one (it keeps the tab of the page behind), `tab-places.ts` lets each tab open
  where it was left, `TabIcon.svelte` holds the icons of the tab bar at
  the bottom. The layout is CSS (`.app-header`, `.tab-bar` in `src/app.css`);
  anything that floats at the bottom of the screen uses `bottom: var(--dock)`.
  `tab-stack.ts` keeps only the open tab's pages in the browser's history, from an entry called
  the base (`openAtBase()` and `layBehind()` in the (app) layout), so that the swipe back follows the
  arrow: change tab only through `openTab()`. A page pushed without a tap is skipped by an iPhone's swipe.
  A task that comes up from below with Cancel is named in `isTask()` (`top-bar.ts`).
  `last-place.ts` is where the member was when the phone closed the app; the service worker starts there.
- `src/lib/install/startup-images.ts`: the installed app's splash screen (spec 9):
  the iPhone screen sizes (also those of Display Zoom's Larger Text) with four pictures
  each in `static/startup` (light and dark, upright and sideways); `hooks.server.ts` puts the links in `src/app.html`. A new iPhone size is a line there and a run of
  `node --experimental-strip-types scripts/startup-images/build.mjs`. Android draws
  its own from the manifest's `background_color` and icon
  (`icon-maskable-512.png`, drawn by the same script).
- `src/lib/no-page/`: what the service worker shows when a page does not come:
  `/offline` (no connection) and `/slow` (no answer for 10 seconds), both
  `NoPage.svelte`, prerendered and in both languages, shown at the address that did not come (so `paths.relative` is off in
  `vite.config.ts`). `late-page.ts` holds the
  time limit and keeps the late page, which `/slow` opens when it comes; an
  address that must be asked for only once goes in `mayBeSlow()`. `start-page.ts` is the house key
  an iPhone's home screen app shows until its first page has come (`isStarting()`), one string of HTML
  in the service worker, drawn as `static/startup` is: change both together.
- `src/lib/motion/`: the open tab's mark sliding to the next tab
  (`tab-mark.ts`, `{@attach travellingMark}` on every row of tabs), page transitions (which way a navigation moves; the
  view transition itself starts in the (app) layout's `onNavigate`), stamps
  that land once, and `atRest()`, which heavy work on a new page waits for
  so that the page does not stutter on its way in
  (`at-rest.ts`, which also passes on taps made while a page moves). The motion rules are in
  `.impeccable/design-full.md`, Motion (DESIGN.md is its short map).
- `src/routes/welcome/`: the public page (spec 7.22), where `hooks.server.ts` sends
  whoever opens `/` signed out. `Sentence` (`sentence.svelte.ts`) is what the visitor has filled in, shared by the two `SentenceForm.svelte`. `src/lib/visitor.ts` holds its form and the
  example homes, scored by `scoreListing()`: a new required scoring preference goes in
  its `visitorPreferences()` too. `src/lib/server/visitor-wishes.ts` keeps the answers in a cookie for the
  wizard, `src/lib/kept-sentence.ts` keeps them in the tab through a reload, `visitor-towns.ts` searches towns with the secret key. `static/og.png`
  (shared links) is the page's own top at 1200×630; take it again when that changes.
  Its motion is its own: `lamp.ts`, `transitions.ts` and `arrive()` (`src/lib/motion/arrive.ts`), which
  puts away what is below the screen until it is scrolled to; never put text in it.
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
  `place-marks.ts` lays the household's own places out around the homes' tags
  each time the map has moved (`arrange()` in `ListingMap.svelte`).
  "Near me" (issue #194) is `near.ts` (distances, what to keep in view) and
  `near-me.svelte.ts` (watches the position while the map is on screen); the
  position never leaves the browser, and `sessionStorage` keeps only that it
  is on.
  The feed page loads `MapView` only when `?layout=map`.
  A listing's own page shows its pin in a small `ListingMap` (`listingPin()`,
  cooperative gestures so the page still scrolls) and links to a maps app and
  Street View (`OutsideMaps.svelte`, also on the chosen home in the feed's map).
  `src/lib/listings/ListingTag.svelte` is the key tag the list and the map
  share.
- `src/lib/camera/`: the camera view of nearby homes, opened from the map (spec
  7.8). `look.ts` is the arithmetic (how the phone is held, where on the screen
  a direction is, which homes show and on which row), `sight.svelte.ts` the
  camera, position and compass, `CameraView.svelte` the view. An iPhone's compass
  (`webkitCompassHeading`) is believed only while the phone is not upright
  (`compassHolds()`); its angles keep north from there. `Sight.start()` must be
  called straight from a tap.
- `src/lib/places.ts`: places and travel times (spec 7.8): choosing an
  area's default places from Overpass, matrix chunks, travel rows and the
  place form; `src/lib/places/` holds labels,
  `TravelTimes.svelte` and `PlaceArrival.svelte` (a place's arrival time, which
  saves itself).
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
- `src/lib/geocode.ts`: the position of fetched homes that come without one
  (issue #260, spec 5): tidying the address and judging the geocoder's matches
  (right street and house number, own town or municipality);
  `src/lib/server/home-positions.ts` looks up what `pending_geocodes()` lists,
  first in the hourly run's places stage, and saves each answer, also "not
  found", with `save_geocoded_address()` (table `geocoded_address`, shared by
  all households). A trigger on `listing` puts a looked-up position back when
  a fetch writes none and sets `listing.position_looked_up`; a source's own
  position always wins (`ingest_listings()`). A member can remove a wrong
  looked-up one from a home (`listing.position_rejected_at`,
  `set_listing_position_rejected()`, "Fel plats? Ta bort läget" on the listing page);
  nothing is looked up for the home while the mark is set.
  An admin's correction of a fetched home (`listing.corrected_*`,
  `admin_correct_listing()`, Admin > Annonser) wins over both: the same trigger puts
  it back after each fetch and drops it when the source gives another address.
  `scripts/geocode/try-addresses.mjs` tries addresses with a key.
  A looked-up position is a guess: pass it to `autoHidden()` (it never hides a
  home), say `listing_position_short` where it counts, and give outside maps
  links the listing itself (`externalMapUrl()` then searches by address).
- `src/lib/surroundings.ts`: about the area (spec 7.18, issue #198): the
  Overpass query, what is saved per place and `areaProfile()`, the distances
  from one home; `src/lib/sun.ts` computes possible sun hours and
  reads which way the balcony faces from the listing's text (pure; a member's
  own pick is `listing.facing`, `set_listing_facing()`), and
  `src/lib/surroundings/AboutArea.svelte` shows both on the listing page.
  `src/lib/server/surroundings.ts` looks places up, a few per hourly run
  (`runSurroundings()`) or when a listing's page lacks its own, into
  `surroundings`, shared by homes within about 100 m; only
  `private.surroundings_cell()` rounds positions. All Overpass calls go
  through `queryOverpass()` in `src/lib/server/overpass.ts` (`OVERPASS_URL`).
- `src/lib/transit.ts`: bus and train times (spec 7.8, issue #197): the day to
  ask about, the ResRobot question and reading its answer;
  `src/lib/server/transit.ts` looks up what `pending_transit_times()` lists,
  one call per home and own place, capped per run and per month
  (`API_MONTHLY_QUOTA`, `api_usage_this_month()`), in the hourly run and on a
  listing's own page. Kept apart from OpenRouteService: `MATRIX_MODES`,
  `pending_commute_times()` and `travelPending()` know nothing of `transit`.
- `src/lib/queues.ts`: housing queues (spec 7.14): time in the queue, the
  next renewal date and its state, the form and the reminder text. The
  database decides which reminders are due (`pending_queue_reminders()`);
  `src/lib/server/queue-reminders.ts` sends them after the listing
  reminders, logged in `queue_reminder`. The app never computes queue points. No interval means not known
  unless `never_renew` is set. `src/lib/queue-visits.ts` keeps which pages were opened today (cleared at sign-out).
  `src/lib/queue-suggestions.ts` suggests queues to join from `landlord.has_queue` and `queue_url`, set
  by an admin who has read the landlord's own page (null: not known, never suggested).
- `src/lib/move-plan.ts`: the moving plan of a signed home (spec 7.19): the
  starting tasks and their dates (`suggestedDate()`, `noticeAdvice()`), what
  moves with the move-in date, the forms and the reminder text. It stands on Flytten,
  `MovePlan.svelte` in `src/lib/move-plan/` (the next four, or all); `src/routes/(app)/listings/[id]/move/` shows
  it only for another signed home and otherwise redirects there; `src/lib/server/move-plan.ts` picks
  the home the tab Flytten is about (`currentMove()`; `loadMoveTab()` for the tabs, in the browser `unread.move`)
  and `src/lib/move-next.ts` what is next (`planSlip()`, pure, so a tick on Flytten shows at once; the plan's form actions are `src/lib/server/plan-actions.ts`, for both pages). `src/routes/(app)/move/` is the tab: the plan, then `AnswerRows`
  (shared with Vi), at most six. A new part of the move is a row there that comes when it is needed;
  `src/lib/server/move-reminders.ts` sends what `pending_move_reminders()`
  says is due, after the queue reminders, logged in `move_reminder`.
  A task's `home_of` says whose old home it is about, `assignee_id` who does it;
  titles (`taskTitle()`) need the reader and the members' names.
  Who to call (issue #396) is `src/lib/move-calls.ts` (pure: `isResting()` is a task that waits for an answer,
  which whatever asks what is next or late must leave out), `TaskContact.svelte` and `ContactForm.svelte`; `move_contact` is written only through
  `set_move_contact()`, and a contact that no task is about is deleted by a trigger.
  Adding and handing over (issue #397): `QuickAdd.svelte`, with `dateInWords()` in `src/lib/date-words.ts` (pure, rules per language;
  the first that matches decides). Giving a task queues `move_task_notice` by trigger, worded by `src/lib/task-notices.ts` and sent by
  `status-notices.ts`: call `tellOfGivenTask()` after every save that can change `assignee_id`. A form that changes a task sends what
  it was opened with (`was_*`), and only `changedFields()` are saved. `done_by` is set by a trigger, never by the app.
  In `MovePlan.svelte` a task whose call was just changed keeps its place (`held`); use `placed` for order, `tasks` for what is shown.
  `user_preferences.alerts_paused` (search over) stops alerts, digests and
  vacancy page notices for that member, never reminders, and takes away the tabs for searching;
  asked once per signed home (`search_asked_listing_id`), changed only through `src/lib/server/search-over.ts`.
- `src/lib/inspection.ts`: the move-in inspection (issue #224, spec 7.19),
  `src/routes/(app)/listings/[id]/move/inspection/`: rooms, meters, keys, faults
  found later and what the browser keeps until it is saved;
  `src/lib/server/inspection.ts` saves one change at a time, and
  `inspection-sync.svelte.ts` beside the page is its queue. It is started with
  `start_move_in_inspection()`. Its photos (`inspection_photo`) share the
  viewing photos' bucket, removal queue (`queue_viewing_photo_removal()`) and
  `PhotoQueue` (`src/lib/viewing/photo-queue.svelte.ts`, `scope: 'inspection'`
  in `kept-photos.ts`). Its PDF for the landlord is made on request, never stored:
  `src/lib/inspection-report.ts` (what it holds and the email text),
  `src/lib/server/inspection-pdf.ts` (draws it with `summary-pdf.ts`'s writer) and
  `inspection/report.pdf`, which streams it, as Vercel refuses a larger response
  that is not streamed.
- `src/lib/move-lists.ts`: the shared lists for a move (issue #394, spec 7.19), what to buy,
  what to get rid of and who to tell the new address (issue #395; `withoutOwn()`, `WhoKnows.svelte`, whose text is from
  Skatteverket's page, as are the names in `toldAnyway()`; `AddressMessage.svelte`, with the full address in
  `move_plan.new_address` and the changed text kept by `src/lib/address-message.ts`) (table `move_item`), `src/routes/(app)/listings/[id]/move/lists/`: what the lists
  say and what the browser keeps; `src/lib/server/move-lists.ts` saves one change at a time from
  `list-sync.svelte.ts`, which is the boxes' queue without its questions: the last change to a field
  counts, the first tick does. The open list is `?list=`, which `load` does not read.
- `src/lib/moving-boxes.ts`: numbered moving boxes (issue #354, spec 7.19),
  `src/routes/(app)/listings/[id]/move/boxes/`: rooms, search, labels and what the
  browser keeps; `src/lib/server/moving-boxes.ts` saves one change at a time from
  `box-sync.svelte.ts`. The number is picked in the browser, and
  `moving_box_number_key` decides: on a 409 with `taken` the box gets a new one and
  `pending.renumbered` tells the member until the box itself is changed. `pending.lost` holds a text whose box the other member removed (`lostTexts()`). The open box
  is `?box=` (id in links, number on labels), which the server's `load` must never
  read, or opening one would need reception. `src/lib/server/label-pdf.ts` draws the
  labels; what is in a box is never on them. `src/lib/viewing/follow.ts` decides how
  often this page and the inspection ask what the other phone has done; the boxes' answer has an
  ETag, and a tick is answered with the changed rows only (`loadChanged()`, `withRows()`). Photos (`moving_box_photo`) share the
  viewing photos' bucket, removal queue and `PhotoQueue` (`scope: 'boxes'`).
  A page that announces a change itself passes `said` to `UndoSlip.svelte`, or it is read out twice.
  The page itself is `boxes/BoxesPage.svelte`: `+page.svelte` shows it with the server's data, and
  `NoPage.svelte` (`src/lib/no-page/`) with the copy kept on this phone (`keepBoxesCopy()`,
  `boxesCopy()`), the one page that opens without reception. So it takes all it needs as props,
  never from `page.data`. Change `COPY_VERSION` when the shape of `BoxesCopy` changes.
- `src/lib/moving-day.ts`: each room's letter and tape, the code on a label, and ticks
  (issues #378, #379, #355), on the boxes' page. The database gives the letters
  (`private.letter_moving_room()`) and keeps the ticks in step
  (`private.stamp_moving_ticks()`; `shownTicks()` repeats its rules for what is not sent
  yet: change both together). Ticks and tape wait in `pending.quick`. `DayView.svelte` is
  `?day=out|in`, which `load` must not read either. `src/lib/scan/` is the scanner, for any
  page: `jsqr` is imported only there, lazily. `src/lib/server/box-papers.ts` draws the door
  signs and the list on paper. Unpacking (issue #380) is `UnpackView.svelte`, `?unpack` (a box opened from it: `?unpack&box=`, which leads back there): what became of a box is
  `done_as` (`private.stamp_moving_done()`; `shownDone()` repeats its rules), and
  `add_boxes_task()` adds the plan's task `boxes` (called by the app, never by a trigger) and
  `private.follow_moving_boxes()` ticks it.
- `src/lib/day-screen.ts`: moving day on one screen (issue #360, spec 7.19; pure), `src/routes/(app)/listings/[id]/move/day/`:
  the times (`dayEntries()`: tasks with a date and the invite's parts, no list of its own), what leads (`nextUp()`: the clock, never
  the ticks alone), what is left to prepare and what the phone keeps. `src/lib/server/day-screen.ts` loads it, `day-sync.svelte.ts`
  beside the page sends the ticks. `+page.svelte` and `NoPage.svelte` both show `DayPage.svelte`, so it takes all it needs as props.
  Door codes are only in `DayOwn` in localStorage: never give `DoorCode.svelte` a name, a form or a request (a test checks it).
  A queue that sends to a `+server.ts` asks with `accept: application/json`, which gets a 401 when signed out (`asksForData()` in `src/lib/auth.ts`); without it SvelteKit answers 200.
- `src/lib/moving-stage.ts`: what Flytten leads with around the move (`moveStage()`), how many boxes
  a home usually fills and which box unpacking shows (`nextToUnpack()`; the box that shows is pinned in
  `unpackAt`). On the boxes' page `packRoom` is the room being packed and `fresh` the box just made for it.
  `src/lib/screen-on.ts` keeps the screen on; call it in an `$effect` and return what it returns.
- `src/lib/helper-link.ts`: the link for those who help with the move (issue #356, spec
  7.19): the form and what `src/lib/helpers/WhereTo.svelte` needs, which both the public page
  `src/routes/helpers/[token]/` and the preview on `listings/[id]/move/helpers/` show. The page
  reads only `shared_helper_page()`: a field it should show is added in
  `private.helper_payload()` (boxes) or `private.move_part_payload()` (the invite), never read from the
  tables, and never a street address, who comes or what is in a box. `src/lib/server/helper-link.ts` keeps an opened link in a cookie, so
  that `hooks.server.ts` can answer a label's code with the room in place of the login page.
  `helpers/[token]/now` answers a page that is open already, without counting a view.
  `src/lib/helpers/copy.ts` keeps the page on the helper's phone and `static/helpers-worker.js` shows it
  without reception, for two days at most: change both together. The front door in the sketch is
  only the one a member has chosen (`plan_door.is_front`), put in a wall by `frontOf()`.
- `src/lib/invite.ts`: the invite on the same link (issue #452, spec 7.19): parts of the move, who
  comes, both forms and the notice's text; pure. The friend's side is `src/lib/helpers/InviteAnswer.svelte`, the
  members' `InviteParts.svelte` and `InvitePeople.svelte` on `listings/[id]/move/helpers/`, with the
  actions in `src/lib/server/invite-actions.ts`. A friend writes only through `answer_move_invite()`, known by
  a cookie (`helper_guest`) whose id the members never get. `move_helper.message` is the friend's words and
  `note` the members', which the friend must never see. `move_helper_part` keeps the day and time of the yes: compare
  it with the part's (`was`, `moved`). What shows from when (`move_invite`, issue #453) is decided in
  `private.move_part_payload()` and never in the page: what does not show yet is not sent. It is set on
  `helpers/shows/`, whose previews come from `preview_move_invite()`. A friend's own times (`stays`, issue #454) are saved as said: what is left of them inside the part is always `partStay()`, and `handsOver()` counts the hands; `notThen()` says that none is left, and then they are not counted. `src/lib/server/helper-answers.ts` tells the members hourly and deletes the
  people 14 days after the last part (stage `helper_answers`).
  What friends bring and eat (issue #455) is `src/lib/bring.ts` (pure), `FriendBrings.svelte` for the friend and `BringCard.svelte`
  for the members: saved by `save_move_brings()`, all at once, and also only in `my_move_answer()`. A thing they can bring is a
  `move_item` with `from_friends` (never its price on the link); who no longer comes loses `brought_by` by trigger. Send only what was
  changed on a form (`had-*`), as the other side may have answered meanwhile. `food` is empty for "no food" and null for "not said".
  The day itself (issue #456) is `FriendDay.svelte` for the friend (`partsToday()` picks the part, `LateForm.svelte` asks for it and for the next; `say_move_late()` takes only minutes, and the
  time is worked out by `private.move_clock()`, the one clock to replace in a test) and `WhoIsHere.svelte` and `VanLink.svelte` on the members' moving
  day page. `src/lib/server/late-notices.ts` tells the members (`tellOfLateFriend()` after a friend's tap, and hourly). Who is not ticked is never said to be missing.
  Jobs in a part (issue #412) are `PartJobs.svelte` for the members and `FriendJobs.svelte` for the friend, who takes one only through
  `take_move_job()`. They come with the friend's own answer (`my_move_answer()`), never in `shared_helper_page()`. Who counts
  is `private.helps_then()` in the database and `notThen()` with `unconfirmed` in the browser: change both together.
- `src/lib/invite-messages.ts`: messages to those friends, ready to change and send (issue #420, spec 7.19): which
  are offered, their text, the addresses' tick and what a member has changed (kept in localStorage, `dropInviteMessages()` at
  sign-out); pure, shown by `src/lib/helpers/InviteMessages.svelte`. `withPlan()` lays a changed text beside what the app would write
  now: never show a kept text without it. A yes is for its day (`newDay()`, `standing()`, `hp.day = p.day` in `private.invite_payload()`):
  count with them, never by whether there is a row. `src/lib/ics.ts` makes calendar files and Google's link (viewings too), and
  `src/lib/invite-calendar.ts` what a friend's has. The notice the evening before is `pending_move_eves()`, in the stage `helper_answers`.
- `src/lib/forecast.ts`: the weather for a part of the move (issue #457, spec 7.19): what of SMHI's forecast is
  about its hours (`weatherOf()`), the line, and what is a clear risk (`CLEAR`); pure. `src/lib/server/forecasts.ts` asks SMHI
  hourly (stage `forecasts`) for the towns in `pending_forecasts()`, by the town's position, never an address, into
  `town_forecast`. Members read it through `move_forecasts()` and friends as `forecast` in `private.move_part_payload()`, both from
  `private.part_forecast()`. The notice two days before is `pending_move_weather()`, sent by `helper-answers.ts`.
- `src/lib/memories.ts`: photos of a move (issue #436, spec 7.19), from friends through the helpers' link and the members' own: groups,
  counts, when friends can send and the notice; pure. `src/lib/server/move-photos.ts` takes a friend's photo: it is always drawn anew
  with `sharp` (`remade()`), so nothing of the file's own data is kept. What has not arrived is worded by `notArrived()`, for both. `FriendPhotos.svelte` is the friend's side and
  `listings/[id]/move/memories/` the members'. Photos (`move_photo`) share the viewing photos' bucket, removal queue and `PhotoQueue`
  (scopes `'move'` and `'friend'`); `saved_at` null is a friend's photo that nobody has saved, deleted after 30 days. The friend's browser
  is known by a cookie of its own (`helper_photos`), never tied to the answer. `src/lib/viewing/taken.ts` reads when a photo was taken.
- `src/lib/move-recap.ts`: the recap of a move on a link of its own (issue #436, spec 7.19): the order, the moments and the
  numbers; pure. Made on `listings/[id]/move/memories/share/`; `src/lib/recap/Recap.svelte` draws the public page
  (`src/routes/memories/[token]/`) and the preview. The page reads only `shared_move_recap()`: a field it should show is added in
  `private.recap_photos()` or `private.recap_numbers()`, which also decides when too few ticks stand behind a number. A photo
  on any shared page goes through `sharedPhoto()` (`src/lib/server/shared-photo.ts`). The thank-you is the kind `thanks` in `invite-messages.ts`.
  What is changed on the page and not saved is kept by `src/lib/kept-recap.ts` (`dropRecapDrafts()` at sign-out).
- `src/lib/move-costs.ts`: what the move costs (issue #425, spec 7.19): the lines (`costsOf()`), the sum, who owes whom
  (`balanceOf()`) and the form; pure. `listings/[id]/move/costs/` is the page and `src/lib/server/move-costs.ts` loads it, also for
  the plan's one line (`inShort()`). A `move_cost` row is only what a member has said about a line: what the app knows is worked out
  each time, never saved. Written only through the database functions, which are given what the member saw (`p_seen`, `p_sum`) and
  refuse with `cost_changed`. Never on a shared link. The notice before a friend's name is deleted is `pending_cost_names()`, in the stage `helper_answers`.
- `src/lib/ratings.ts`: the household rating after a viewing (spec 7.15): the
  aspects, the form, `agreement()` and the mark on På gång; the card is
  `src/routes/(app)/listings/[id]/RatingCard.svelte`. Never part of the score.
  A row with `not_there` is a member who missed the viewing: it opens the other's rating like a rating does, so
  ask `haveISaid()` or `onlyRating()`, never whether there is a row. The notice that the other has rated is
  `rating-notices.ts` (`rating_notice`, sent by `status-notices.ts`), never with values.
- `src/lib/viewing.ts`: the page used during a viewing (issue #193, spec
  7.15), `src/routes/(app)/listings/[id]/viewing/`: the standard checks and their marks, the
  shared items (`viewing_check`), what the browser keeps until it is saved,
  and when the page is offered. The page has four steps (`VIEWING_STEPS`), all in the page with
  one shown; go to something in a step with `show(step)` first. A check that the home has none of
  ("Finns inte") is `done` without a mark; who marked and who wrote is worked out by `signRows()`. Its last step is the home's
  `RatingCard.svelte`, whose form actions both pages take from `src/lib/server/rating-actions.ts`,
  with `reload` in place of SvelteKit's own. `viewing-sync.svelte.ts` beside the page is
  the queue that sends one change at a time to `+server.ts` and tries again;
  it never reloads through SvelteKit, whose error page would replace the
  checklist without reception. `src/lib/viewing/ViewingSlip.svelte` is the
  feed's slip and the only place that reads the position (in the browser
  only). `/login?signed_out` clears what is kept; an expired session does not.
  Photos (`viewing_photo`, bucket `viewing-photos`): `src/lib/viewing/photo.ts`
  makes two JPEGs of each in the browser (full size, and small for the grid),
  `PhotoQueue` (`src/lib/viewing/photo-queue.svelte.ts`) sends them (waiting
  ones in IndexedDB, `kept-photos.ts`) to `listings/[id]/photos/[photo]`, which also
  redirects to a signed link (`?size=small`). The row comes before the files,
  and a deleted row queues them in `viewing_photo_removal`; only
  `removeQueuedPhotoFiles()` (`src/lib/server/viewing-photos.ts`, after a removal
  and hourly) removes files, never SQL. A photo taken on a check carries its
  key (`viewing_photo.item`, `itemLabel()`). `PhotoGrid.svelte` shows them
  small (grid, strip or preview) and one `PhotoStage.svelte` per page at full
  size. Their texts follow
  `setPhotoLanguage()` on a page that a link opens. A removal hides the photo (`PhotoQueue.hide()`) and reaches the
  server when its undo has passed. `unsent.svelte.ts` lets the rating page
  follow photos still being sent (`UnsentPhotos.svelte`).
- `src/lib/server/ai.ts`: the AI features' one entry point (spec 9; Vercel
  AI SDK with Claude through `@ai-sdk/anthropic`, `ANTHROPIC_API_KEY`).
  `generateStructured()` asks for one zod-validated JSON answer and never
  throws (`{ ok: false }` without a key, past the run's `createCallBudget()`
  cap, or on failure), so every AI feature must keep a non-AI fallback. Tests
  pass a `MockLanguageModelV4` from `ai/test` and need no key.
  The first feature is the listing summary (issue #55): `src/lib/listings/summary.ts`
  (prompt, schema, language) and `src/lib/server/listing-summary.ts` (made in
  the hourly run by `runSummaries()`, or on the listing page when missing; kept
  in `listing_summary`, remade when `listing_text_hash()` changes).
  The second is "Ask your listings" (issue #23, spec 7.17): a streamed chat
  at `src/routes/(app)/listings/ask/` (`@ai-sdk/svelte`'s `Chat` on the page,
  `+server.ts` streams the answer), with read-only tools over the household's
  listings, status history and notes in `src/lib/server/listing-chat.ts`
  (as the member, RLS) and the filtering, instructions and the answer's
  Markdown subset in `src/lib/listings/ask.ts`. Nothing of a chat is stored;
  the browser keeps it in memory, saves in flight included (`askSession()`,
  `ask-session.svelte.ts`).
  It can also suggest a status, a viewing time or a note (issue #157):
  `src/lib/server/listing-actions.ts` holds those tools (without `execute`:
  the chat only suggests) and `actionApproval()`, which asks for the member's
  tap on `ActionCard.svelte`. The tap saves through `listings/ask/changes`
  (`saveAction()`, which also undoes), and its outcome goes into the chat as the
  tool's result; `src/lib/listings/ask-actions.ts` has the input, the outcome
  and the cards' state. A new tool that writes must be listed in
  `actionApproval()`. Saves go through `src/lib/server/listing-changes.ts`,
  shared with the feed and listing page.
  `src/lib/listings/ask-cards.ts` (issue #156) turns the tools' results into
  key tags for the listings an answer links to, and reads the follow-up
  questions off the answer's end (lines starting with `>>>`).
  The third is wishes from a description (issue #158): on the wizard's
  wishes step and under Sökning > Önskemål a member describes what they want,
  `src/lib/server/describe-wishes.ts` (the `describe` form action on both
  pages) asks the small model, and `src/lib/wishes/describe.ts` checks the
  answer against the form's limits; `DescribeWishes.svelte` shows the
  proposal, and the page's own form saves it (weights as `weight_*` fields,
  `parseWeightOverrides()`).
  The fourth is the application draft (issue #22, spec 7.6): "Skriv med AI"
  in the listing's `MessageComposer.svelte` posts `?/draft`;
  `src/lib/listings/draft.ts` (prompt, form, checks) and
  `src/lib/server/application-draft.ts` (as the member, finance facts only
  from `preview_summary()` for the ticked fields). Nothing is saved.
  The fifth is the condition rating (issue #18, spec 6): `src/lib/listings/condition.ts`
  (levels and their values, prompt, checks) and `src/lib/server/listing-condition.ts`
  (rated from the text and first photos by `runConditions()` before the
  alerts, kept in `listing_condition`). Scoring never reads the table:
  whoever loads listings to score passes `conditionFor()` (or
  `withConditions()`) as `condition`, which falls back to `detectCondition()`.
  The sixth is the landlord's reply (issue #159, spec 7.3): the listing page's
  `ReplyReader.svelte` posts a pasted email to `?/reply`;
  `src/lib/listings/reply.ts` (prompt, quote and date checks,
  `suggestedStatus()`) and `src/lib/server/landlord-reply.ts`. The member saves
  each suggestion through `?/status`, `?/lastDay` (`set_listing_last_day()`;
  `listing.closes_at_confirmed_at` keeps the fetch from changing it) or
  `?/note`. The text is never stored on the server; the field keeps it in
  localStorage until the member is done (`parseKeptReply()`), and the login
  page clears it (`dropKeptReplies()`).
  The seventh is pasted listings (issue #19, spec 5): `/listings/new` has the
  small model read a pasted or shared post into the entry form,
  `src/lib/listings/paste-ai.ts` (prompt, schema, checks) and
  `src/lib/server/listing-paste.ts`; the rules (`pasteFormValues()`) are the
  fallback. A share made while signed out is kept in a cookie through sign-in
  (`src/lib/server/return-path.ts`); iPhone uses a Shortcut
  (`docs/ios-shortcut.md`).
  The same page reads a photo of a rental note (issue #195) through `?/photo`:
  `src/lib/listings/shrink-photo.ts` redraws it smaller in the browser,
  `src/lib/listings/sign.ts` (prompt, schema) and `src/lib/server/listing-sign.ts`
  read it into the paste flow; nothing of the photo is stored, and there is no
  fallback without AI. `position.svelte.ts` is "Jag står här", the phone's
  position as the listing's. What is not saved yet is kept in localStorage
  (`new-draft.ts`, never the photo; cleared by the login page at sign-out), and
  `typed` on the page names the fields no reading may replace.
  The eighth is the summary of a comparison (issue #161, spec 7.3): "Sammanfatta
  skillnaderna" on `src/routes/(app)/compare/` posts `?/summarize`;
  `src/lib/listings/compare-rows.ts` builds the table's rows once for the page
  and the prompt, `src/lib/listings/compare-summary.ts` holds the prompt and
  the checks (every claim names a row), and `src/lib/server/compare.ts` loads
  it all, with the other member's weights from `compare_preferences()`.
  Nothing is saved.
  The ninth is the spoken impression (issue #196, spec 7.3, 7.15): "Berätta hur
  det var" (`ImpressionField.svelte` in the listing's `RatingCard.svelte`)
  posts `?/impression`; `src/lib/listings/impression.ts` (prompt, quote checks,
  the text kept in localStorage) and `src/lib/server/impression.ts`. The note
  is saved through `?/note`; the values only fill the card's form (`picks`).
  What is picked and not saved is kept in localStorage (`keptRatingKey()`),
  cleared with the text at sign-out.
  `src/lib/speech/` is the microphone button (the browser's speech
  recognition; `dictation.svelte.ts`), also on the viewing page's note.
  Voice mode (docs/decisions/2027-01-01-voice-mode.md) is so far only a test page for admins
  (`src/routes/(app)/admin/ai/voice/`): `src/lib/voice/` is the microphone, the connection to
  Soniox and the phone's own voice (`Listener.start()` must be called straight from a tap; whatever makes it deaf or stops it
  is said on the page: `muted`, `stopped`, `problem`), and
  `src/lib/server/soniox.ts` hands out a key per connection (`SONIOX_API_KEY`, EU region only).
  The tenth is the scam warning signs the rules miss (issue #21, spec 7.9):
  asked for in the listing summary's call for the homes `checkedForSigns()`
  names (`src/lib/listings/ai-signs.ts`), saved in
  `listing_summary.warning_signs` and added to the rules' signs by
  `withAiSigns()` in `warning-signs.ts`; `runWarningSigns()` reads new homes
  before the alerts.
  Admin > AI (`src/routes/(app)/admin/ai/`) has the off switch
  (`app_setting.ai_enabled`, read by `aiSwitchedOn()`), the summary counts
  (`admin_ai_overview()`) and `remakeListingSummary()`.
- `CHANGELOG.md` and `src/lib/changelog/`: what the app gained, one entry per
  feature (spec 7.16), read by `entries.ts` and shown on
  `src/routes/(app)/settings/changelog/` (Nyheter); `seen.svelte.ts` marks the
  Vi tab while the member has unseen entries, on any device
  (`profile.changelog_seen`, moved only forward by `/api/changelog-seen`), and
  `pages.ts` names the pages an entry can link to (its `Page:`).
- `src/lib/autofill/form.ts`: filling in a landlord's own form with an iPhone shortcut
  (spec 7.20): which detail a question asks for (rules, then the small model, which sees
  only the questions), what is never answered (`NEVER`) and the answers. The shortcut's
  scripts are in `scripts/autofill/`, the signed files in `static/shortcuts/`
  (`docs/ios-shortcut.md`: sign them again on a Mac after a change); it calls
  `/api/autofill` with a member's key (`autofill_key`, `autofill_data()`). Set up on
  `src/routes/(app)/finances/autofill/`. `OPEN_FORMS` names landlords with an open form.
- `src/lib/ai-work/`: how the app shows AI (spec 9, AI at work), the same for every AI feature:
  `AiMark.svelte` on the button that asks (`working` while it does) and, still, beside what AI
  made; `AiButtonLabel.svelte` is a button's two texts, which keep its width;
  `AiWorking.svelte` where the answer will come, when no button was pressed (`long` when it takes
  most of a minute); `AiSlow.svelte` under the button. Both say when the wait is long. Never a percentage. The light over a floor plan is
  `reading` on `PlanBoard.svelte`.
- `src/lib/messages.ts`: application message templates and their placeholders
  (spec 7.6), filled in on the listing page (`MessageComposer.svelte`), and the
  changed letter kept in localStorage for a week (`dropKeptMessages()` at sign-out).
  `src/lib/template-draft.ts` keeps a new template that is not added yet in
  localStorage; the login page clears it at sign-out.
- `src/lib/autosave/`: forms that save as a field is left. A form longer than
  the screen passes `slip: true`, so a save that did not arrive is also said in
  `FailureSlip.svelte`.
- `src/lib/optimistic/`: changes that show at the tap (spec 7.3).
  `Optimistic` lays unsaved changes over the server's data (`over()`) and its
  `submit()` is the `use:enhance` handler: it sends changes to the same thing
  in order, reloads after a save (`fresh.ts`) and on a failure takes the change
  back and says so (`FailureSlip.svelte`, in the (app) layout). Use it for a
  new quick action instead of awaiting `update()`; `src/lib/listings/listing-changes.ts`
  (status, hidden; shared by the feed, map and listing page) and
  `note-changes.ts` hold the changes, `rating-changes.ts` the member's own
  rating (never the other's, which the database keeps blind). A key names what
  a change replaces: a later change with all the same keys silences the
  earlier one's failure, so something new (a note) adds its own id as a second
  key. A form that disappears at the tap gets its input back in `onfailed`. A button that takes another's place
  checks `sameTap()`, so a double tap does not press it. Ask before a form is
  sent with `confirmed()`: `use:enhance` ignores a prevented submit event.
  A form that waits for the server uses `kept()`, so a request without an
  answer (no reception) keeps the page and what was typed.
- `src/lib/shortlist.ts`: a list of homes shared by link (spec 7.3): the form
  and the wording of the public page `src/routes/homes/[token]/`. Picked in the
  list on På gång with "Välj" (only in the address, `?compare=`), made and revoked on
  `src/routes/(app)/shortlists/`. The page reads only `shared_shortlist()`: a
  field it should show is added there, never read from the tables. `previewHome()` repeats what that function picks (photo,
  ad) for the sender's preview: change both together. A link preview's fetch
  (`isLinkPreview()`) is not counted as a view. One home's own page ("Länk för andra"
  in `ShareListing.svelte`, `listings/[id]/share/+server.ts`, `share_home()`) is such a list
  with `whole_home`: `shared_shortlist()` then adds `whole`, drawn by `WholeHome.svelte`.
  What it shows is chosen on `listings/[id]/share/choices` (`shortlist.parts` of the ad, and the household's own `photo_ids` and `note_ids`, picked one by one: never a whole kind, or one added later would leak); its photos go through `homes/[token]/photos/[photo]` (`shared_home_photo()`, server only).
- `src/lib/model-link.ts`: a home's 3D view shared by link (spec 7.21): the form and
  what `PlanModel.svelte` needs. Links are made on `listings/[id]/furniture/share/`;
  the public page is `src/routes/3d/[token]/`, and `SharedHome.svelte` draws it and the
  preview. The page reads only `shared_model()`: a field it should show is added in
  `private.model_payload()`, never read from the tables.
- `src/lib/typed-number.ts`: reads a number as people type it ("11.000 kr",
  "10 km"); use it for every typed amount instead of a regex of its own.
- `src/lib/autosave/slip-size.ts`: put `{@attach slipSize}` on every `.save-bar`
  slip. It keeps a field in focus clear of the slip and stops one that would
  cover more than a third of the screen from floating.
- `src/lib/autosave/leaving.ts`: `saveOnLeaving()` for a page with an autosaving
  form, so leaving it never loses a change: what is typed is sent, a wrong field
  is asked about, and a save that fails afterwards is said in the failure slip.
  Sökning > Önskemål and Notiser use it.
- `src/lib/wishes/wishes.ts`: what Sökning > Önskemål works out in the browser:
  the ranges that are held back together (`pairOf()`) and how many homes the
  limits leave and which hides the most (`countShown()`, by `scoreListing()` and `autoHidden()`, so a new
  hard filter counts there too when its columns are in `loadCounted()`).
- `src/lib/listings/ListingFields.svelte`: the fields of a home entered by hand (spec 5),
  shared by `/listings/new` and `/listings/[id]/edit` ("Ändra uppgifter", only homes with
  `created_by`; a fetched home is its source's). A new field goes there, in `form.ts`
  (`parseListingForm()` and `listingFormValues()`) and in the edit page's `select`.
- `src/lib/app-can.ts`: the lines of Vi > Det här kan appen (`src/routes/(app)/us/features/`, spec 7.13), in place
  of a tour: a new feature joins or replaces a line there, at most six to a group, and its link opens the feature
  itself. An `AnswerRow` without `href` is only said, not linked; give it `later`, when it opens.
- `src/routes/(app)/us/furniture/`: Vi > Era möbler, the household's furniture list (spec 7.21), the only
  place where furniture is added, changed or removed. `?home=<id>&plan=n` is the drawing it was opened from.
  What becomes of a piece (issue #358) is `furniture.choice` (`src/lib/furniture-choice.ts`); `coming` follows it by
  trigger, and so does its row on the shared lists (`move_item.furniture_id`, `private.list_furniture()`): never write
  either from the app. Sold and the like is `isGone()`, also when its row is tidied away. What is not in the new home is left out of every drawing, its place kept.
- `src/lib/furniture.ts`: "Does our furniture fit?" (spec 7.21): the scale a member
  sets with a line (`drawingWidthCm()`), positions as shares of the drawing, the
  forms. The page is `src/routes/(app)/listings/[id]/furniture/`: `PlanBoard.svelte`
  is the drawing with what is moved on it (something new to move goes in its `held`, so that
  the arrows, a tap and screen readers get it too), `place-sync.svelte.ts` sends each move
  to `+server.ts` and tries again, also after the page is left (`placeSync()` keeps one per
  drawing). `FurniturePlan.svelte` is one picture, one main button and rows (`Fold.svelte` with `row`): a new correction
  is an item under "Rätta ritningen", never a block beside the picture, and the rows are away while `working`.
  Moves and turns by a member go through `shift()`, which makes them undoable, never straight to `put()`. A form there that saves is `.spread` with its buttons in a `.bar`, which stays above the tabs.
  It has one board for all three steps (scale, rooms, furniture)
  and passes it what stands above (`head`) and beside (`tools`). `gapsTo()` is how far a
  piece is from its room's walls. A plan is known by its address in the ad and shown from
  `FloorPlan.picture`: a PDF is drawn as a PNG by `src/lib/server/plan-picture.ts`
  (`listings/[id]/plan-picture`), which the AI's reading uses too.
  AI suggests the scale and rooms: `src/lib/plan-reading.ts` (prompt, picture sizes,
  checks) and `src/lib/server/plan-reading.ts`, asked once per plan by the page through
  `furniture/reading/+server.ts` (`claim_plan_reading()`, table `plan_reading`); a member's
  corrected rooms are `plan_rooms` and win. The furniture already drawn on a plan is hidden: AI's
  boxes (`furniture` in the reading, null when read before it looked) or the member's own
  (`plan_cleared`), covered by `src/lib/plan-clear.ts` in `ClearedPlan.svelte`, which reads the
  drawing's colours from `plan-picture`, since another site's picture may not be read.
  The home in 3D is `PlanModel.svelte`; it, `RoomFurniture.svelte` and `src/lib/plan-scene.ts` (the
  furniture's shapes) are the only places three.js is imported (lazily, by `FurniturePlan.svelte` and `RoomPhoto.svelte`); where its walls, doors and
  furniture's shapes are is worked out in `src/lib/plan-model.ts` (rooms closer than 2 cm are open to each other; space no room has goes to one as `extras`, and AI's `wardrobes` stand on floor of their own; `windows` and `lights` are where light comes in).
  Walking in it is `src/lib/plan-walk.ts` (pure: where one can stand, a step that walls stop, the way through the doors, and what the
  camera sees along it). In `PlanModel.svelte` every change of view goes through `go()`, `walkTo()`, `stepBy()` or `glideOn()`, never
  straight to the camera; `inside` says whether the walls are built whole, and is the same in every room so that nothing is built on the way.
  The sun in it is `src/lib/plan-sun.ts` (north, which rooms are lit when; pure, on top of `src/lib/sun.ts`), `home-sun.svelte.ts`
  beside the page (what is picked, and where north comes from: `plan_scale.north`, else the reading's, else the balcony's way) and
  `SunTools.svelte`; north is turned in the picture's place (`NorthPicture.svelte`, `NorthTools.svelte`). A part added to the reading needs a migration that lets `claim_plan_reading()` ask for it again. The model answers in pixels of the size it
  sees (`seenSize()`), and everything kept is in shares of the drawing.
  "Går den in?" is `src/lib/plan-way.ts` (pure: `wayTo()` the way from the front door, `carry()` whether a piece gets along it),
  `way-in.svelte.ts` beside the page (the household's doors, the answer, and `levels`: how every placed piece looks, worked out one at a time when idle) and `WayTools.svelte`. What a member says about a door
  (measured width, which is the front one) is `plan_door`, known by the door's place in the reading (`doorKey()`); 3D uses the widths too.
  What its floors, walls and kitchen are made of is `src/lib/plan-materials.ts` (prompt, checks; a room's
  look is known by a point in it, `looksOf()`) and `src/lib/server/plan-materials.ts`, asked through
  `furniture/materials/+server.ts` when 3D is first opened (table `plan_materials_reading`, by the ad's
  photos, `photosHash()`); a member's corrections are `plan_materials`: only the changed rooms, laid over the reading (`mergeMaterials()`). `RoomLooks`
  (`room-looks.svelte.ts`) holds both for the page, `MaterialTools.svelte` corrects them (`LooksState.svelte` says what is known and starts it), and
  `src/lib/plan-surfaces.ts` draws the patterns (three.js too, only for `PlanModel.svelte`).
  Which outer walls stand whole from above is `splitWalls()` in `src/lib/plan-windows.ts` (pure, also a window's
  parts); `PlanModel.svelte` builds those walls twice, low and whole, and shows one by the heading. On the way into a room
  `grow()` lets the low ones grow. The sky and trees
  outside are drawn by `src/lib/plan-outdoors.ts` (three.js too), never the home's real view, and the picture says so.
  The real surroundings (when the house, floor and north are known: `HomeOutside` in `home-outside.svelte.ts`, asked for in
  `ViewTools.svelte`) are `src/lib/outside.ts` (pure: the Overpass question, what is kept, `viewFrom()` one home), `src/lib/server/outside.ts`
  (looked up once per place through `furniture/outside/+server.ts`, table `outside_view`) and `src/lib/plan-surroundings.ts` (three.js too;
  a scene of its own, drawn before the home by `draw()` in `PlanModel.svelte`). The shared link never gets them: they show where the home is.
  Light in a room comes from a fixed number of lamps at its windows (`light()`, every picture; `sharesOfLight()` mixes two rooms in a doorway; another number makes the phone
  prepare every material again). Soft shadows are painted on: `src/lib/plan-shades.ts` says where (pure, also the
  skirting boards) and `src/lib/plan-painted.ts` draws them (three.js too). What must keep its exact colour is `toneMapped: false`.
  A photo of the household's own is never sent for this.
  Measured lengths (issue #346) are taken on the viewing page (`viewing/MeasurePart.svelte`, saved by
  `ViewingSync`, table `plan_measure`, `src/lib/server/plan-measures.ts`) and correct the plan in
  `src/lib/plan-measure.ts` (`correctPlan()`, pure): never saved over the rooms. A change sends what the member
  saw (`was`), so that a wall the other one measured meanwhile is asked about (`unseen()`, `settleMeasure()`). Doors are measured there too: a `Measure` with
  a point and no room (`isDoor()`), saved in `plan_door`; `src/lib/plan-doors.ts` names and orders them. Whatever shows a plan's
  rooms or scale takes them from there (`corrected` in `FurniturePlan.svelte`).
  Suggested layouts are `src/lib/furnish-room.ts` (rules and measurements, pure; `furnish()` is a generator so
  that `inTurns()` lets the page live between its steps, and it counts tries instead of time, so the answer is
  always the same), `furnishing.svelte.ts` beside the page and `FurnishTools.svelte`. While one is looked at,
  `placeOf()` and `put()` in `FurniturePlan.svelte` read and change the suggestion, and nothing is saved:
  a new tool that moves furniture must go through them, and remember nothing from a suggestion for the real drawing.
  What is not so good about a layout is `flawsOf()`; the `SERIOUS` ones are shown only when there is nothing
  else. A corner sofa is an L everywhere (`src/lib/corner-sofa.ts`; `armAt()` guesses which way it bends), names on
  the drawing are placed by `src/lib/plan-labels.ts`, and `src/lib/kept-layout.ts` keeps the work on a
  suggestion in sessionStorage (`dropKeptLayouts()` at sign-out).
  The feed's estimate of whether the furniture has room (issue #344) is `src/lib/furniture-estimate.ts`
  (`withoutRoom()` places the pieces, `estimateFor()` picks scale and rooms and says why there is no answer;
  pure), `src/lib/server/furniture-estimate.ts` loads it for the feed and the listing page, and
  `src/lib/room-text.ts` words it: never that something fits. `src/lib/server/plan-ahead.ts` reads plans in the
  hourly run (`pending_plan_readings()`, stage `plan_readings`) and looks up the shape (`ratio`) of older drawings.
  Rooms, windows, doors and the balcony are corrected together (issue #399) in `openings.svelte.ts` beside the page (the draft; `OpeningTools.svelte`
  under the picture, `things` on `PlanBoard.svelte`) with the rules in `src/lib/plan-openings.ts` (pure: what goes to which wall,
  `movedBalcony()`, `withRoomSides()` what goes with a moved wall, `OUTSIDE` in `furniture.ts` how far outside the landlord's picture a balcony may be, as in the database's checks: clamp a place in the home with `byDrawing()`, and only what is on the picture itself, as the scale's line, with `onDrawing()`; `paper` in `PlanBoard.svelte` is the empty paper shown around it, `leftOut()`, `withOwn()` lays them over the reading), saved in `plan_correction` by `save_plan_openings()`, which also
  moves the doors' `plan_door` rows. Every change to the draft goes through `#change()`, which makes it undoable; `src/lib/kept-openings.ts` keeps it in
  sessionStorage (`dropKeptOpenings()` at sign-out), and `marksOf()` is what the drawing shows of a saved correction. A mirrored plan is only `plan_correction.mirrored`: everything is saved as the landlord's drawing has it,
  turned when it is loaded and back when it is saved (`src/lib/plan-mirror.ts`). Whoever loads something with a place on a plan turns it
  too, a form that saves one has `PlanInput.svelte`, and whatever shows the picture flips it.
  Photos that show what is wrong on a plan (issue #403) are `src/lib/plan-photos.ts` (prompt, checks, `placeSuggestion()` what a
  suggestion does to the plan as it is now; pure), `src/lib/server/plan-photos.ts` and `furniture/photos/+server.ts`; beside the page
  `plan-photos.svelte.ts` holds the questions and `PhotoSuggestions.svelte` asks them, inside the correction. A yes goes through
  `accept()` in `openings.svelte.ts`, never to the database, and a no is `plan_photo_no`. The household's own photos are sent only
  here, those picked for that one question, and nothing about them is stored.
  The furniture on a photo of a room is `RoomPhoto.svelte` and `RoomPhotoTools.svelte`, which share
  `RoomPhotos` (`room-photos.svelte.ts`): `src/lib/photo-camera.ts` works out the camera from the
  far wall's marked corners and the room's size (pure, tested), and `src/lib/photo-marks.ts` keeps
  the marks in localStorage (`dropPhotoMarks()` at sign-out). `RoomFurniture.svelte` draws on the photo,
  also large (`RoomPhotoLarge.svelte`). `RoomPhotos.step` is what is asked: the room and wall, then the rings, then
  the furniture is shown. Never guess a room or wall for the member: a wrong one gives a believable picture.
- `src/lib/listings/compare-plans.ts`: two homes' floor plans at the same scale (issue #345,
  spec 7.21, 7.3), `src/routes/(app)/compare/plans/`: which drawings are shown (`plansToShow()`),
  the part of each (`scaledPlan()`), the rows that match rooms by kind (`roomRows()`) and the free
  floor (`floorSum()`); pure. `src/lib/server/compare-plans.ts` loads it, and `canComparePlans()`
  decides whether the compare page has the link. `PlanDrawing.svelte` only shows: its width is a
  share of `commonFrame()`, which is what keeps the scale the same, also enlarged (`PlansLarge.svelte`).
  Never call an SVG part or anything else in `main` just `back`: `src/app.css` hides that class on phones.
- `src/lib/plan-print.ts`: the furniture plan on paper (spec 7.21, 7.19): the numbers and lists per
  room, where a number goes on the drawing (`placeLabels()`), which part of the picture to print
  (`partToPrint()`) and what there is to print (`furnishingOf()`, for all of the home's drawings). `src/lib/server/plan-print.ts` loads it and makes the picture black and white with
  `sharp` (imported only there), `src/lib/server/plan-pdf.ts` draws both PDFs, `furniture/print.pdf`
  streams them, and `src/lib/move-plan/PrintFurnishing.svelte` has the buttons on the furniture page and the moving plan
  (task `furnishing`).
- `src/lib/listings/`: listing text parsing (Facebook paste, condition
  keywords), the manual entry form, status and notes helpers (time zones,
  .ics) and display labels.
  The listing page is built by stage (spec 7.2): the tag, the "Now" card with the one next step
  (`now()` on the page; an answer there goes through `answerWith()`, which asks, saves and says a failure on the card), and at most six rows, ordered by `pageRows()` (`page-rows.ts`). A row is a
  `Fold.svelte` with `row`, an answer and, when something needs a look, an `alert` in red; its subjects
  are folds inside it. Add a feature as a subject in a row, never as a seventh row or an open block,
  and never put a fold in a subject: two levels are the most, in the whole app.
  `Questions.svelte` lists what to ask the landlord; its button puts them in the
  letter (`addQuestions()` in `src/lib/messages.ts`, `ask()` on the composer). What the ad
  leaves out is asked by `ownQuestions()` (`src/lib/listings/questions.ts`).
  Radio buttons that save at once take `keyboardPick()` (`keyboard-pick.ts`), so
  arrow keys do not save every step they pass.
  A row whose subject needs something the household has not added offers it in its answer
  (`rowOffers()`, `offers.ts`), never a tip or a pop-up: nothing is remembered about it.
  Go to a fold from elsewhere with its `show()` (it opens the row around it), never
  `scrollIntoView()` right after opening it. `applicationFirst` (applied for when the page
  opened) decides the layout.
  Rows in a fixed menu (`AnswerRows`, a `Fold` with `row` on the listing page) take an icon from
  `src/lib/RowIcon.svelte`: add one there for a new row.
  `score-reasons.ts` picks what raises and lowers a score, for the sentence above
  the feed's breakdown. A status changed on a tag goes through `changeStatus()` in
  `listing-changes.ts`, whose `onchanged` gives the slip what its undo needs.
  `factor-detail.ts` writes the listing page's score lines (the home's value
  beside the member's wish). The status history is append-only except for
  `undo_listing_status()`, behind the listing page's undo slip.
  `swipe.ts` lets the feed's tags be swiped (right saves, left hides; touch
  only): it submits the tag's own forms, so undo and failures stay shared.
  `share.ts` and `ShareListing.svelte` are Dela on the listing page: the text
  (only what the ad says, nothing private) and which ad to link to.
  A home's link opened while signed out is kept through sign-in (`return-path.ts`).
  `PhotoViewer.svelte` shows photos at full size; pass `small` (the page's own
  picture of a photo) so it grows out of it and goes back (`photo-flight.ts`).
  It enlarges a photo itself (`photo-zoom.ts`), never through the page's zoom.
  Show a listing's small photo with `ListingPhoto.svelte`: `thumbnail()` in
  `images.ts` asks Vercel's image service for hosts in `image-service.ts`
  (also read by `vite.config.ts`), with the original as the fallback.
- `src/lib/supabase/database.types.ts`: hand-written types for the schema;
  update them with every migration.
- `src/env.ts`: environment variables (SvelteKit 3 `defineEnvVars`), read via
  `$app/env/public` and `$app/env/private`.
- `src/lib/instant/`: pages that open at the tap (spec 9, Instant pages).
  `src/hooks.client.ts` puts `KeptPages` (`kept-pages.ts`) in place of
  `window.fetch`, where SvelteKit asks for a page's data: a page kept in memory
  is answered at once and checked with the server, and `pageOpened()` in the
  (app) layout reloads it when there was news. Any request that is not GET drops
  everything kept, except those in `HARMLESS`. Only pages in `KEPT_ROUTES` are
  kept: add a page there unless old data in it could do harm (a form with
  another member's data read once), with the number of layouts above it (a test
  compares it with `src/routes`). `ahead.ts` fetches the tabs, the open tab's
  sections and the homes on screen, with `WARM_HEADER`: a `load` that makes
  something costly must not do so for such a request (see `listings/[id]`).
  `glimpse.ts` and `HomeGlimpse.svelte` are what shows of a tapped home until its page has come, read from
  the open page's `listings`, `homes`, `notifications` or `columns`: a new list of homes is found there only
  under those names. `awaited.svelte.ts` holds that page's question when it fails or is late, so that the error page does
  not replace the list. The glimpse has a history entry of its own (the way back closes it), which the
  (app) layout's `arrive()` steps off before it opens the page.
- `src/lib/pull/`: pull down to refresh the feed (spec 7.2), only in the installed
  app. `pull.ts` is the arithmetic, `PullToRefresh.svelte` the touch and the tag.
  It calls `reloadPage()` (`src/lib/instant/instant.ts`), which asks the server
  first and hands the answer to SvelteKit's own reload: `refreshAll()` without
  an answer replaces the page with the error page.
- `src/lib/sheet/drag.ts`: dragging the phone's bottom sheets (spec 7.2, 7.8):
  the chosen home and the nearest homes in `MapView.svelte`, and the feed's
  weights and filters. `draggableSheet()` is an attachment; mark the sheet's bar
  `data-sheet-handle` with `touch-action: none`, its closing button
  `data-sheet-close` (lit while letting go would close), and keep a button for
  everything a drag does. A tall sheet reveals more under what the low one
  shows; it never swaps it. `Grip.svelte` is the mark in the bar.
- `src/lib/zoom/`: the installed app's pages do not zoom (spec 9). The rule is
  `touch-action` in `src/app.css`; `page-zoom.ts` adds iPhone's gesture event and
  the way back from an enlarged page. A dialog that should enlarge gets
  `data-zoomable`, as the photo viewer has. Text follows the phone's text size
  instead (`src/app.html`: a script for iPhone, `text-scale` for Android).
- `src/service-worker/`: PWA service worker; `static/manifest.webmanifest`.
  Keeps the app's own files (this version's and the one before), never pages
  or data. `src/lib/install/worker.ts` registers it, never on a page that a link opens
  (`LINK_PATHS` in `src/lib/auth.ts`).
- `messages/sv.json`, `messages/en.json`: UI text (Paraglide). Swedish is the
  base locale. Add every new string to both files.
- `.claude/`: Impeccable design skills (`/impeccable`, see impeccable.style),
  its subagents and its design-check hook. Vendored; refresh with
  `npx impeccable update`, don't edit by hand.
  `skills/laws-of-ux/` (`/laws-of-ux`) audits UI against the 30 Laws of UX. It
  is a copy of `plugins/laws-of-ux/skills/laws-of-ux` in
  `nonameolsson/laws-of-ux` (1.0.0, commit `b0dca63`), committed because cloud
  sessions do not load plugin marketplaces from `settings.json`. Change it
  there and copy it again, don't edit it here.
  `skills/web-design-guidelines/` (`/web-design-guidelines <files>`) checks UI
  code against Vercel's Web Interface Guidelines and lists findings by line.
  Vendored from `vercel-labs/agent-skills`, pinned in `skills-lock.json`;
  to refresh it, add it again with `npx skills add vercel-labs/agent-skills`
  (`--skill web-design-guidelines --agent claude-code --copy`), don't edit
  it by hand. Where its rules differ from the spec or DESIGN.md (Title Case
  headings, page zoom), the spec and DESIGN.md win.
  `skills/elegant-redo/` (`/elegant-redo`) is the household's own: it scraps a
  mediocre fix and builds the elegant one. So is `skills/plain-language/`
  (`/plain-language`): plain language writing (ISO 24495-1:2023). And
  `skills/context-audit/` (`/context-audit`): turns agent-facing text into
  checks and measures what the rest is worth.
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
- An `admin_*` function that changes something logs it with
  `private.log_admin_action()` (issue #122): add the action to
  `admin_action`'s check, `AdminActionName` and `src/lib/admin-log.ts`, and
  store ids only. Admin > Översikt shows the latest and `/admin/log` all
  of them (`ActionLog.svelte`).
- Database functions raise short error codes (e.g. `household_full`); map them
  to UI text in `src/lib/errors.ts`.
- New tables: enable RLS, scope rows to the household with
  `private.current_household_id()`, grant only what is needed (the API does
  not expose new tables automatically), and add SQL tests.
  A table with personal data also goes into `public.export_my_data()` (the
  member's data download, spec 10).
- Paraglide loads its plugins from cdn.jsdelivr.net at build time.
- Date and time fields have no native look (`appearance: none` in `src/app.css`):
  iPhone sizes its own ones without padding and border, so they leave the card,
  and Chromium does not show it.

## Spec conventions

- The spec describes v1. Markers: **✅ Decided** (agreed with
  the household), **🟡 Default** (chosen so building can start; may change),
  **⏭️ Later** (not in v1). Do not build ⏭️ items unless asked.
- Section 12 lists every question raised and its outcome; keep its numbering
  stable. When a default is confirmed or changed, update the inline text and
  section 12, and add the decision as a new file in `docs/decisions/`
  (`docs/decisions/README.md` has the form). Never add rows to the table in
  section 13.
- Keep the spec in English. The app UI is Swedish (default) and English.
- The spec has no version number and no list of changes. Leave its status line
  alone, and change only the sections your work is about: a line that every
  pull request edits makes them all conflict.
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
and the Supabase project `acwtqhldbdpinlvpqhfh`. Merges to main reach
production only through a published GitHub release (the Release workflow,
which also applies migrations); staging is
https://flyttapp-staging.vercel.app with its own Supabase project. Read before you change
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
  `reminders`) lands in `net._http_response`. Every stage after the fetch (travel
  times, weather for moves, condition ratings, alerts, reminders, listing changes, queue reminders, friends' answers, vacancy pages, status notices, pruning, removed photos, AI
  summaries, what is around homes) also leaves a `job_run` row with its counts and errors
  (`recordStage()` in `src/lib/server/job-runs.ts`, issue #118), shown on
  Admin > Översikt.
- **What needs an admin** is decided in one place, `attentionItems()` in
  `src/lib/admin-attention.ts`, computed in the admin layout: the overview's
  slips list it and the section menu counts it. A check that could not be
  read is named in `unread`, so the page never says all is well on a failed
  read. Add a new check there.
- **Usage and quotas** (issue #123) are on Admin > Översikt:
  `admin_usage()` gives sign-ups per week, active households and push
  members; OpenRouteService calls are counted per UTC day in `api_usage`
  (`recordApiUsage()`, `src/lib/server/api-usage.ts`) against the free
  plan's quotas in `src/lib/usage.ts`; AI calls per run come from the
  summaries stage's `job_run` counts (`calls`, `cap`).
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
npx supabase db push --remote                 # the deploy jobs do this; by hand only if asked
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

## Changing what members see

Before you add or change a feature, look at what it does to the rest of the
app from a member's point of view, not only in the code:

- Find the pages and workflows it touches, and check that the app still makes
  sense as one experience. Follow a workflow that exists instead of adding a
  second way to do the same thing.
- Prefer improving, merging or moving something that exists over adding
  something new. Look for what can be simplified or removed: taking something
  away can also make the experience better.
- Suggest a removal and wait for a yes before you take away something members
  can use today, unless the request already covers it.
- Say briefly in the plan or the pull request which other parts of the app are
  affected, and what you changed, simplified or suggest removing because of it.

**Keep the public page true, not complete** (`/welcome`, spec 7.22). When a
pull request changes what members can do or see, check the page and correct
anything that is no longer true, including its pictures of the app. Mention a
new feature only if it would help a visitor decide to sign up, and then reword
or replace a line before adding one. Never mention what members don't have yet,
such as admin tests. Most features need no change: write
`Public page: no change` in the pull request.

## Working style

- **Migrations deploy themselves, and must suit the running app.** A
  merge to main applies new migrations to staging, and a release applies
  them to production, each just before the new app goes live (see
  `docs/deployments.md`). For a short while the app already deployed runs
  against the new schema, so a migration must not break it: add first, and
  drop or rename only in a later release. Every PR that adds a file in
  `supabase/migrations/` starts its description with
  `⚠️ Migration: <file>`, plus whether the running app is fine with it. Use
  a version newer than every migration on main. Don't apply migrations by
  hand; if the job fails, fix it with a new migration (or `migration
repair`) rather than by editing the database. Name a new migration by the
  current UTC time to the second (`date -u +%Y%m%d%H%M%S`), not a round
  hour: parallel threads picking the next round hour have collided.
  `scripts/ci/migration-versions.sh` (CI) fails on a version used twice or
  a new migration not newer than main's newest; a clash between two merged
  migrations is repaired by renaming the one no environment has applied.

- **A feature carries its changelog entry.** A pull request that changes what
  a member can do or see adds an entry at the top of `CHANGELOG.md` (in
  Swedish; the app shows it under Vi > Nyheter, spec 7.16), or
  says `Changelog: none, <why>` in its body. The `Changelog` workflow checks
  it. See `docs/agents/changelog.md`.

- Small pull requests, one feature or spec change each, opened as drafts.
- Nightjar (`factory.json`) can build issues unattended on the household's
  Mac: it runs `npm run lint`, `check`, `test` and `build` after every
  Ticket, and holds any draft that touches `supabase/migrations/` or
  `vercel.json` for a person (`tripwires`). Its check does not run
  `npm run test:db`, which CI still does. A Nightjar draft that adds a
  migration still needs the `⚠️ Migration` line above at the top of its
  description before it is merged.
- Write commit messages and code comments in English.

## Issues and pull requests

Keep the GitHub issue you are building up to date:

- **Start:** set its Status to "In Progress" (or the closest one) on its GitHub
  Projects board. If it is on no board, or you cannot change the board, add the
  label `in progress` instead, and create the label if it is missing.
- **Pull request opened:** link the issue in the description, with
  `Closes #N` only if the pull request finishes the whole issue, otherwise
  `Part of #N`. Move the issue to the board's review status if it has one.
- **Merged:** check that a finished issue is closed, set its board status to
  "Done" and remove the `in progress` label. If parts remain, leave the issue
  open and comment what is left.
- **Stopped or put aside:** move the status back, or remove the label.

A pull request with UI changes has before and after screenshots from the
start, with made-up data:

- Mark each change in the pictures with a number, and put the detailed summary
  below the picture it belongs to, as a list with the same numbers.
- Mark by colour, the same in every pull request, and say in the description
  what the colours mean: **blue** for the feature's own changes, **green** for
  changes from Laws of UX, **purple** for changes from an Impeccable critique
  or audit.

A pull request with changes from a review (Laws of UX, an Impeccable critique
or an audit) also lists each of those changes as it was before and as it is
after. For Laws of UX, name the law behind each change.

Wherever you mention a law from Laws of UX, link its name to its page, e.g.
[Mental Model](https://lawsofux.com/mental-model/).

<!-- prettier-ignore-start -->
<!-- nightjar:begin release=0.10.11 hash=f6cd2319e83c -->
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
