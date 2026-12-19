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

The repository holds only the spec and README. No code, framework or tooling
has been chosen yet. Until it is:

- Do not scaffold an app, add dependencies or pick a framework unless asked.
- The proposed stack (spec section 9) is Next.js + TypeScript as a PWA on
  Vercel, with Supabase (Postgres, Auth, row-level security, Storage). It is
  **not final** (open question 12).
- When a stack is chosen, update this file with the build, test, lint and dev
  commands, and the folder layout.

## Spec conventions

- Open questions are marked **❓ Open** inline and collected in section 12.
  When one is answered, update both places and keep the list numbering stable
  (mark it answered rather than deleting it).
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
- Secrets (API keys, VAPID keys) live in the host's environment variables,
  never in the repository.

## Repository is public

This GitHub repository is public. Do not commit names, contact details,
finances or other personal data of the household, real share-link tokens, or
secrets. Use made-up sample data in fixtures and examples.

## Working style

- Small pull requests, one feature or spec change each, opened as drafts.
- Write commit messages and code comments in English.
