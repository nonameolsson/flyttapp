# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two adults in one household who move together and search for a rental home,
starting in Simrishamn, Skåne. Each has their own login. They share listings,
statuses, notes and finances; slider weights, alert threshold and language are
personal.

The main scene is the phone: a push alert arrives, the user opens the listing,
judges it in seconds and acts (save, apply, hide) before other applicants do.
Rentals go fast, so speed of decision matters. The desktop is a secondary scene
for comparing listings side by side and for the finance and landlord summary
work.

Others see the app only briefly. A landlord opens a shared summary link or PDF
(spec 7.5) and sees only the fields the household chose. Someone who helps with
the move opens a link that says where each box goes (spec 7.19). A visitor
without an account opens the public page (spec 7.22), usually on a phone, to
learn what the app does and whether it covers their town before giving an email
address.

### Personas

These are situations, not invented people, and one person can be in several.
They are **assumptions**: no interviews stand behind them yet. Correct them when
a real user says something else, and note here what was learned.

Today the app is used by the household that builds it. The goal is that others
can use it too. So a feature is built for persona 1 first, and must still make
sense to personas 2 to 5.

1. **Moving together** (first). Two adults who search, decide and move as one
   household. They need to agree quickly and not do the same thing twice. It
   goes wrong when one of them ends up doing all the searching.
2. **Searching alone.** One member in the household. Needs the whole app
   without a partner. It goes wrong when a page waits for, or talks to, a
   second person who does not exist.
3. **The invited partner.** Did not set the app up and opens it from a notice.
   Wants to see a home and answer in seconds. It goes wrong when they must
   learn the app or set something first.
4. **Must move soon.** A contract ends or a job starts. Needs to apply first and
   will accept less than a perfect match. It goes wrong when a suitable home is
   hidden, comes late or takes long to apply for.
5. **Waiting in queues.** Searches for months or years. Needs renewals and the
   rare good home, and quiet in between. It goes wrong when the app nags, or a
   place in a queue is lost.

Use them to question an idea, never as proof that someone wants it:

- Which persona has this problem, and at what point: searching, applying,
  signed or moved in?
- How do they manage today, and what does it cost them?
- Whom does it get in the way of?
- What would show that it helped?

## Product Purpose

Flyttapp is a private web app that anyone can sign up for (installable PWA) that helps one
household find a rental home and keep track of the move. It collects rental
listings from several sources into one feed, scores each listing 0–100 against
each user's own weights, alerts on strong new matches, tracks each application
from New to Signed, and produces a landlord-ready finance summary.

Success: the household sees every relevant rental in one place, hears about a
strong match quickly, applies early, and never loses track of where an
application stands.

## Positioning

A personal search tool, not a marketplace. It ranks listings from many sources
by the household's own priorities (per-user sliders, transparent score
breakdown), and it ties the whole search together: alert, decision, application
message, status, viewing and landlord summary. It never applies on the user's
behalf; it links out to the source.

## Operating Context

- Mostly used on a phone, often right after a push notification, sometimes on
  the move.
- Listings come from Qasa and Simrishamns Bostäder (fetched hourly), plus manual
  entry and pasted Facebook posts. More sources and towns come later.
- Listing text is shown as collected (usually Swedish), with no translation.
- The two users coordinate through shared statuses and notes, not through chat
  in the app.
- Landlords receive a summary as a shareable link (expires, revocable) or PDF.

## Capabilities and Constraints

- Full spec: [docs/SPEC.md](docs/SPEC.md). Section numbers (for example "7.4
  Alerts") are the shared names for features. Milestones are in spec section 11.
- Built so far: sign-in (magic link and optional personal password), household
  with two members, per-user settings, listing feed with manual entry and
  Facebook paste, hourly fetching, per-user scoring with sliders. Status and
  notes finish milestone 1.
- Stack: SvelteKit 3 with TypeScript as a PWA, Supabase (Postgres, Auth,
  row-level security), hosted on Vercel.
- UI in Swedish (default) and English, switchable per user. Every string exists
  in both languages.
- Terminology: "listing" (annons), "household" (hushåll), "score" (0–100),
  statuses New, Saved, Applied, Viewing booked, Offered, Rejected, Declined,
  Signed.
- Rentals only, never property for sale.
- Scam-flagged listings stay visible with a warning and reasons; they are never
  hidden on a flag alone.
- Listings over budget are shown with a note up to a user limit, not hidden.
- Never store personal identity numbers, bank details, ID copies or payslips.
- The repository is public: no names, contact details, finances or other
  personal data of the household in code, fixtures or design files. Use made-up
  sample data.

## Brand Commitments

- Name: Flyttapp.
- Voice: calm, plain and practical. Short, everyday Swedish words. No jokes, no
  sales language, no exclamation marks. Warnings (scam flags, over budget,
  removed at source) are direct and state the reason.
- Existing assets: PWA icons in `static/icons/`, manifest in
  `static/manifest.webmanifest`.

## Evidence on Hand

- Product spec: `docs/SPEC.md`.
- Real listing data comes from the live sources at runtime only. No
  testimonials, metrics or user quotes exist; do not invent them.

## Product Principles

1. Fast decision on the phone: a listing's key facts (score, rent, rooms, area,
   status) are readable at a glance.
2. Show, don't hide: over-budget and scam-flagged listings stay visible with a
   clear reason; the household decides.
3. The score is explainable: every score can be broken down per factor, and
   missing data is marked, not guessed.
4. Shared truth, personal priorities: data is shared by the household, while
   weights and alerts belong to each user.
5. Privacy first: personal and financial data stays behind login, and a landlord
   sees only what the household chose to share.

## Accessibility & Inclusion

No specific needs reported. Baseline: WCAG 2.2 AA, Swedish and English.
