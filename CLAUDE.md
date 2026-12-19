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

The repository holds only the spec and README. No code has been written yet.

- The stack is decided (spec sections 9 and 13): **SvelteKit with TypeScript**
  as a PWA, **Supabase** (Postgres, Auth, row-level security, Storage), a
  scheduled job that fetches listings, and Web Push for alerts.
- Hosting is **Vercel** (`@sveltejs/adapter-vercel`). Listings are fetched
  **hourly**, triggered by a free Supabase scheduled job (pg_cron + pg_net)
  that calls a protected fetch endpoint on Vercel (Vercel Hobby cron only runs
  daily). Keep the fetch logic behind that one endpoint so the trigger can move
  to Vercel Pro cron later if needed.
- Do not scaffold the app or add dependencies unless asked.
- When the app is scaffolded, update this file with the build, test, lint and
  dev commands, and the folder layout.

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
