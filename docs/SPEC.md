# Flyttapp – Product specification

Status: **Draft v0.1** (2026-12-19)
Open questions are marked **❓ Open** and collected in [section 12](#12-open-questions).

## 1. Summary

Flyttapp is a private web app that helps one household find a rental home in
**Simrishamn, Skåne** and keep track of the search. It collects rental listings
from as many sources as possible, scores every listing against the household's
own priorities, alerts the household when a strong match appears, and keeps
track of where each application stands. It also stores the household's finances
so a tidy summary can be shared with landlords.

## 2. Goals and non-goals

### Goals

- See every relevant rental listing in and around Simrishamn in one place.
- Rank listings by a score (0–100) that each user tunes with sliders.
- Be notified quickly when a new listing scores above a chosen threshold.
- Track each listing from "saved" to "applied", "viewing booked" or "rejected", with notes.
- Produce a landlord-ready summary of the household's finances in one click.
- Work well on phones (installable PWA) as well as on desktop.

### Non-goals

- Buying property. Only rentals are in scope.
- A public service for other households. The app serves one household.
- Applying to listings on the user's behalf. The app links out to the source.
- Storing personal identity numbers (personnummer) or other ID documents.

## 3. Users

| User | Description |
| --- | --- |
| Household member A | One of two adults moving together. Has their own login. |
| Household member B | The other adult. Has their own login. |

Both users belong to one **household**. Listings, statuses, notes and finances
are shared by the household. Slider settings and alert thresholds are personal.

## 4. Search criteria (defaults)

| Criterion | Default | Notes |
| --- | --- | --- |
| Area | Simrishamn | Flexible: nearby villages can be included at a distance penalty. ❓ Open: which villages and max radius (e.g. Kivik, Borrby, Hammenhög, Gärsnäs, Tomelilla?). |
| Tenure | Rental only | First-hand and second-hand contracts both allowed. ❓ Open: are short-term / furnished sublets acceptable? |
| Type | Apartment or house | Townhouse/radhus counts as a house. |
| Rooms | 2–4 rooms | Swedish counting (rooms excluding kitchen). |
| Rent | ~8,000–10,000 SEK/month | Soft limits: flexible depending on location and condition. ❓ Open: hard maximum, and whether utilities (el, värme) are included in the comparison. |
| Pluses | Garden, balcony | Not required, but raise the score. |
| Move-in date | — | ❓ Open: target move-in window. |

All defaults are editable in the app's settings.

## 5. Listing sources

The app collects listings automatically on a schedule. Each source has its own
adapter that turns its data into the common listing model (section 8).

| Source | Content | Method (proposed) | Notes |
| --- | --- | --- | --- |
| Qasa | Private and company rentals. Took over Blocket's rental listings when Blocket's housing category closed in 2025. | Public search pages / JSON used by the site | Check terms of use. |
| Boio | Landlord listings, including Simrishamns Bostäder | Scrape public listing pages | Applying via Boio needs a subscription; the app only links. |
| Simrishamns Bostäder (municipal housing company) | First-hand rentals | Own website / Boio | May require queue registration. ❓ Open: is the household registered? |
| Other local landlords | First-hand rentals | One adapter per landlord site | ❓ Open: list of landlords to cover (research task). |
| Hemnet | Mostly homes for sale; few rentals | Low priority | Hemnet's terms restrict automated collection. Include only if rentals appear and terms allow. |
| Blocket (general) | Occasional rental ads outside the housing category | Search for keywords | Blocket's housing category no longer exists. |
| HomeQ, Samtrygg, Bostad Direkt and similar | Rental platforms | Adapter per site if they have Simrishamn listings | Check coverage before building. |
| Facebook groups / Marketplace | Many local private rentals | **Manual** | Facebook does not allow scraping. Users paste a link or text, and the app creates a listing from it. |
| Manual entry | Anything else (notice boards, tips) | Form or "paste link" | Always available. |

Requirements for collection:

- Run at least every 30 minutes for primary sources. ❓ Open: acceptable frequency per source.
- Respect each site's terms of use and robots.txt, use a modest request rate, and identify the client honestly. Prefer official APIs or feeds where they exist.
- Detect duplicates across sources (same address, rent and size) and merge them into one listing with several source links.
- Keep a listing after it disappears from the source and mark it "removed at source" with the date.
- Store the original URL so users can always open the source.
- Store images by URL (not copied) unless a source requires otherwise.
- Log adapter failures and show a small "source health" status in the app, so a broken scraper is noticed.

## 6. Scoring

Each listing gets a score from 0 to 100, computed **per user** from that user's
slider weights. The household view can show both scores and their average.

### Factors

| Factor | How the sub-score (0–1) is computed (proposed) |
| --- | --- |
| Price | 1.0 at or below the low budget mark (8,000), falling linearly to 0 at a hard maximum (e.g. 12,000). |
| Size | Based on rooms and m². 1.0 inside the preferred range, lower outside it. |
| Freshness | 1.0 for a listing posted today, decaying over ~14 days. Captures "new listing, apply early". |
| Newness of the home | 1.0 for newly built or renovated, lower for older buildings. Uses build year or keywords when available. |
| Balcony / garden | 1.0 for garden, 0.7 for balcony or patio, 0 for neither. |
| Distance to center | 1.0 within ~500 m of central Simrishamn, falling to 0 at the max radius. |

> ❓ Open: "newness" was mentioned on the call. It can mean how recently the listing
> was posted (freshness) or how new the building is. Both are included above as
> separate factors until this is settled.

### Formula

```
score = round(100 × Σ(weight_i × subscore_i) / Σ(weight_i))
```

- Each factor has a slider from 0 (ignore) to 10 (very important).
- Missing data gives a neutral sub-score (0.5) and a "missing data" marker on the listing.
- Changing a slider re-ranks the list immediately (computed on read or recalculated in the background).
- ❓ Open: should any criteria be hard filters (e.g. rent above X is hidden) instead of only lowering the score?

## 7. Features

### 7.1 Accounts and household

- Two separate logins (email magic link or passkey; no shared password).
- A household is created by the first user, who invites the second by email.
- Both users see the same listings, statuses, notes and finances.
- Each user has their own slider weights, alert threshold and language choice.

### 7.2 Listing feed

- List and map views of listings, sorted by score by default.
- Filters: source, type, rooms, rent, status, "new since last visit".
- Listing card: photo, address/area, rent, rooms, m², score with a breakdown, source badges, posted date.
- Listing detail: all collected data, photos, source links, score breakdown per factor, status, notes, history.

### 7.3 Status tracking and notes

- Statuses: **New → Saved → Applied → Viewing booked → Offered → Rejected / Declined / Signed**.
  The call agreed on saved, applied, viewing booked and rejected; the others are proposed additions.
- Status changes record who made them and when.
- Notes: free text per listing, shared within the household, with author and time.
- Viewing booked: date and time field, with an optional calendar file (.ics) download.
- Hide / "not interested" removes a listing from the feed without deleting it.

### 7.4 Alerts

- Web push notifications through the installed PWA (works on Android and on iOS 16.4+ when added to the home screen).
- A user is alerted when a **new** listing reaches their personal score threshold (default 70).
- Alert text: score, rent, rooms, area, and a link to the listing in the app.
- Quiet hours per user. ❓ Open: wanted, and which hours?
- Fallback channel if push fails. ❓ Open: email, or nothing?
- Optional daily digest of everything new.

### 7.5 Finances and landlord summary

Stored per household member:

- Employer, position, type of employment (permanent, probationary, self-employed, etc.) and start date.
- Monthly income before tax.
- Savings (total, as one number or ranges).
- Optional: references, current housing and landlord, pets, smoking.

Not stored: personal identity numbers, bank details, copies of ID, or payslips.
❓ Open: should payslips or an employment certificate be uploadable as attachments for the summary?

**Landlord summary page**

- Generated from the finance data: household members, employment, combined income, rent-to-income ratio for a given rent, savings, and a short personal introduction.
- Users choose which fields to include each time.
- Shared as a private link with an expiry date (e.g. 30 days) that can be revoked, and as a printable / PDF version.
- Available in Swedish and English.

### 7.6 Language

- Full UI in **Swedish and English**, switchable per user. Swedish is the default.
- Listing text is shown as collected (usually Swedish). ❓ Open: automatic translation wanted?

### 7.7 Settings

- Search criteria (section 4), slider weights, alert threshold, quiet hours, language.
- Source on/off toggles.
- Household members and invitations.

## 8. Data model (outline)

| Entity | Key fields |
| --- | --- |
| `household` | id, name, created_at |
| `user` | id, household_id, email, display_name, language |
| `user_preferences` | user_id, weights per factor, alert_threshold, quiet_hours, criteria overrides |
| `listing` | id, title, description, address, lat/lng, area, type, rooms, size_m2, rent_sek, utilities_included, balcony, garden, build_year, available_from, contract_type, first_seen_at, last_seen_at, removed_at |
| `listing_source` | listing_id, source, external_id, url, posted_at, raw_payload |
| `listing_image` | listing_id, url, position |
| `listing_status` | listing_id, household_id, status, changed_by, changed_at |
| `listing_note` | listing_id, author_id, body, created_at |
| `listing_score` | listing_id, user_id, score, breakdown (JSON), computed_at |
| `push_subscription` | user_id, endpoint, keys, created_at |
| `alert` | listing_id, user_id, sent_at, channel |
| `finance_profile` | user_id, employer, position, employment_type, employment_start, monthly_income, savings |
| `share_link` | household_id, token, fields included, expires_at, revoked_at |
| `scrape_run` | source, started_at, finished_at, found, new, errors |

## 9. Technical approach (proposed)

| Part | Proposal | Alternatives |
| --- | --- | --- |
| Frontend | Next.js (React, TypeScript) as a PWA, with i18n (sv, en) | SvelteKit |
| Hosting | Vercel | Cloudflare Pages / Workers |
| Database and auth | Supabase (Postgres, Auth, row-level security per household, Storage) | Cloudflare D1 + an auth provider |
| Scheduled collection | Supabase scheduled Edge Functions or Vercel Cron calling source adapters | Cloudflare Cron Triggers; GitHub Actions on a schedule |
| Headless browsing (if a source needs it) | Playwright in a separate worker | Hosted scraping service |
| Push | Web Push with VAPID keys from a server function | — |
| Maps and distance | OpenStreetMap tiles, geocoding via Nominatim or similar (cached) | Mapbox, Google Maps |
| PDF summary | Print stylesheet, or server-side rendering to PDF | — |

❓ Open: final choice of host. Vercel + Supabase is proposed because it covers
auth, database, cron and storage with free tiers suitable for two users.

## 10. Privacy and security

- Every table is scoped to the household with row-level security; no data is public.
- Finance data is visible only to the household and to holders of an active share link, limited to the fields chosen.
- Share links use long random tokens, expire, and can be revoked. Views are logged.
- No personal identity numbers are stored.
- Data can be exported and deleted on request (GDPR), including all scraped data once the search is over.
- Secrets (API keys, VAPID keys) live in the host's environment variables, never in the repository.

## 11. Milestones (proposed)

1. **MVP:** login for two users and household, manual listing entry, one or two source adapters (Qasa, Boio), scoring with sliders, status and notes, Swedish/English UI.
2. **Alerts:** PWA install, web push on high scores, more source adapters, duplicate detection.
3. **Finances:** finance profiles, landlord summary page, share links, PDF.
4. **Polish:** map view, source health view, digest, remaining adapters.

## 12. Open questions

1. Which nearby villages count, and what is the maximum distance from central Simrishamn?
2. Hard maximum rent, and are utilities included when comparing rent?
3. Are second-hand, short-term or furnished contracts acceptable?
4. Target move-in date or window?
5. Is the household registered in Simrishamns Bostäder's queue (and other local queues)?
6. Which local landlords should get adapters? (Research task.)
7. Does "newness" mean how fresh the listing is, how new the building is, or both?
8. Should some criteria be hard filters rather than only score factors?
9. Default alert threshold, quiet hours, and a fallback channel (email)?
10. Should documents (payslips, employment certificate) be uploadable for the landlord summary?
11. Automatic translation of listing text into English?
12. Final hosting choice: Vercel + Supabase, or Cloudflare?
13. How often may each source be checked, given its terms of use?
