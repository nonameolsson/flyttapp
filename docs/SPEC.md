# Flyttapp – Product specification

Status: **v1.55 – a landlord's reply can be pasted on a listing's page: AI reads out a viewing time, a last application day, an offer or a rejection and the documents asked for, each with the landlord's own words, and the member confirms each one before it is saved; the text is not stored (7.3, 7.5, 7.7, 9, 10); v1.54 – a Facebook post reaches the manual entry form without copying: on Android the installed app is a share target (Share > Flyttapp), and on a computer a bookmarklet sends the selected text and the page's link; the member still checks and saves, and is warned when the household already has a listing with the same link (5); v1.53 – the feed's controls take less of a phone screen and every action can be undone: tools beside the search field, the list header with New, the order and the count, grouped weights, hide many under a score, undo for save and "Clear all" (7.2); v1.52 – new listings are easy to find in the feed: a listing counts as new from the previous visit on this device but always for at least a day, a "New" chip shows only those, and the list can be ordered newest first by when listings were first seen; on a phone the listings start near the top, with weights and filters in a sheet over the list, undo at the bottom of the screen and keyboard shortcuts on a computer (7.2); v1.51 – the message composer remembers each member's last template and language, folds the choices into one line above the letter, swaps a new summary link into the member's own text and warns before it expires (7.6); v1.50 – an AI draft of the application message: from the message in the composer, the listing and only the finance fields the member ticks, written by the larger model in the message's language, nothing saved, edited before it is sent (7.6, 10); v1.49 – search in plain words on the feed: a member writes what they want ("a three-room flat under 9,000 kr with a balcony") and it becomes the feed's filters, shown as chips they can remove or change; listings that do not state a searched value are counted rather than silently dropped; the AI only reads the text, and simple rules read it when AI is off (7.2, 9, 10); v1.48 – when a followed landlord's vacancy page changes without a new listing, the notice says in one AI sentence what changed ("A two-room flat on Storgatan was added"), from the page's own text before and after, labelled as AI; without it the notice reads as before (5, 7.4, 7.10, 9); v1.47 – wishes from a description: in the setup wizard and under Search > Wishes a member can describe what they are looking for in their own words, and the AI proposes their wishes and slider weights, shows what it filled in and what it could not use, and saves nothing until the member does (7.1, 6, 7.13, 9, 10); v1.46 – ask your listings: a chat where a member asks about the household's listings in plain words and gets a short answer with links to the listings it names, from the household's own listings, statuses and notes only, read-only and not saved (7.17, 10); v1.45 – a daily digest per member, off by default: once a day at a chosen time (default 08:00, held by quiet hours), one notification with the number of new listings in the household's areas since the last digest and the best three by the member's own score, opening the feed with them marked; instead of or next to one alert per listing (7.4); v1.44 – each listing gets a short AI summary in plain words and the things worth asking the landlord about, each quoting the listing, made once from the listing text and shown on the listing page and, shortened, on the feed card (7.2, 9, 10); v1.43 – a changelog: every feature that changes what a member can do or see gets a short Swedish entry in `CHANGELOG.md`, shown in the app under Settings > What's new, with a dot on the Settings tab for entries this device has not seen (7.16); v1.42 – the town picker lists every populated place in Sweden, villages and hamlets included, not only places with 1,000 or more inhabitants (7.10); v1.41 – a first-run setup wizard takes a new member from sign-up to a feed from their own town in a few short steps: the household and a town (required), own wishes, an invitation and this device; an invited member answers their name, wishes and device (7.1); v1.40 – when a followed landlord's vacancy page changes without a new listing, the household's members are told to look at the page themselves, and admins see the changes (5, 7.4, 7.10); v1.39 – Stångåstaden (Linköping) fetched automatically (5); v1.38 – ready to apply: a checklist per member of the documents landlords ask for (ID, employment certificate, proof of income, references, and optionally a credit report and a letter from the current landlord), tracked as ready or not with a date and a note, never stored; a one-tap application PDF from each listing with the household's saved default summary, the listing's rent and address, and an optional "Sent separately" section naming the documents ready (7.5); v1.37 – household rating after a viewing: each member rates a listing on their own, overall and per aspect (light, layout, condition, kitchen and bathroom, quiet, neighbourhood, balcony or garden, storage), sees the other's rating only once they have rated themselves, and the listing page shows where the two agree; the saved view and the compare page show the mean; the rating never changes the score (7.15); v1.36 – the AI SDK is set up for the AI features: the Vercel AI SDK with Anthropic's Claude, optional (the app works without a key), one structured call per task, a capped number of calls per hourly run, and what may be sent to the provider (9, 10); v1.35 – someone who was removed, left, or whose household was deleted is told so on the create-household page, and the member who stays is notified in the app when the other member leaves (7.1, 7.4); v1.34 – housing queues: each member notes the queues they are in, since when and how often each must be renewed, and gets reminders 30 and 7 days before the renewal date, on the day and a week after; the app does not compute queue points (7.14); v1.33 – commute time is a scoring factor with its own slider: each member picks the places it counts to, a travel mode and a target and maximum time (6, 7.8); v1.32 – places and travel times: each household adds its own places (work, school, family) by address or coordinates, each search area gets default places from OpenStreetMap (grocery stores, health care, town centre, bus station) that members can hide, and every listing shows walking, cycling and driving times to them, on its page and on the map (7.8); v1.31 – a changed search area fetches only its new keys, reusing what the hourly run fetched for the others, and the listings it brings in do not alert (7.10, 7.4); v1.30 – the feed has a map layout: Lista / Karta, with listings as pins coloured by score on OpenFreeMap tiles (7.8); v1.29 – a member can download their own data as a JSON file under Settings > Account (7.1, 10); every member with a household gets alerts and reminders in the in-app list, with or without push (7.4, 7.7); the app is regrouped by task: Search (wishes, areas, landlords), Finances (incomes, costs, summary, templates) and Settings (notifications, household, device, account) (7.10); every alert and reminder is also kept in an in-app notification list with unread state, reached from the header, for 90 days (7.4); a member can change their sign-in email, confirmed from both addresses (7.1); a member can delete their own account under Settings > Account (7.1, 10); a member can remove the other member or leave the household; the last member leaves by deleting it (7.1); HKM (Simrishamn) fetched automatically (5); two or three saved listings can be compared side by side (7.3); a changed search area is fetched at once, and listings outside the household's areas leave the feed (7.10); each listing shows a move-in cost: first month's rent and fees, the deposit (read from the listing text, otherwise the household's usual number of rents, default none), moving help and other one-time costs (7.5); each listing shows an estimated monthly cost (rent plus electricity, heating, water, internet and the household's other costs) and whether the combined income meets the landlord's rule, default 3× the rent (7.2, 7.5); reminders before a last application day or a viewing, after days in Saved, and when a saved listing is removed (7.7); the landlord catalog is seeded with about 200 landlords from Boio's public directory, each with its municipalities, shown as "fetched via Boio" (7.10); open sign-up with a privacy notice (7.1, 10); a landlord's plain-text vacancy page can be read without an adapter (5, 7.10); new landlords without an adapter open a GitHub issue that Claude builds the adapter from (7.10); feed views All, Saved and Hidden (7.3); milestone 2: guided install and notification setup per device (7.4); finances (7.5) and application messages (7.6) built early; landlord catalog managed by admins (7.10); MKB in Malmö fetched automatically (5); search areas picked from a list of Swedish towns (7.10)** (2026-12-21)

Markers used in this spec:

- **✅ Decided**: agreed with the household; logged in [section 13](#13-decisions).
- **🟡 Default**: not discussed in detail; a sensible default chosen so building can start. Change it any time without reworking the design.
- **⏭️ Later**: deliberately left out of v1.

Every question raised while writing the spec is listed with its outcome in [section 12](#12-open-questions).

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
- Make applying fast with ready-made application messages.
- Warn about suspicious (likely scam) listings.
- Work for other towns than Simrishamn, and let a household share its setup with others.

### Non-goals

- Buying property. Only rentals are in scope.
- A public service with marketing, plans or payments. ✅ Decided (2026-12-19): anyone can create an account and their own household (7.1), so several households share one installation; there is no other public face beyond sign-up and the privacy notice.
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
| Area | Simrishamn, **15 km** radius from the town center | ✅ Decided: the radius is configurable, default 15 km. Nearby villages inside the radius are included, with a lower distance score. |
| Tenure | Rental only | First-hand and second-hand contracts both allowed. 🟡 Default: all contract types (including short-term and furnished) are shown, with the contract type as a label and a filter. |
| Type | Apartment or house | Townhouse/radhus counts as a house. |
| Rooms | 2–4 rooms | Swedish counting (rooms excluding kitchen). |
| Rent | **8,000–10,000 SEK/month** | ✅ Decided: configurable, default 8,000–10,000. Listings up to ~10% over the max (about 11,000 by default) are still shown, with an "over budget" note, and are not hidden. ✅ Decided: utilities (el, värme) are a user setting; by default they are added to the rent when the listing states them. ✅ Decided: how far over the max a listing may be before it is hidden is a user setting, default 10%. |
| Pluses | Garden, balcony | Not required, but raise the score. |
| Move-in date | Target date (set by the user) | ✅ Decided: a target move-in date setting. Listings available around that date rank higher (see section 6). |

All defaults are editable in the app's settings.

## 5. Listing sources

The app collects listings automatically on a schedule. Each source has its own
adapter that turns its data into the common listing model (section 8).

✅ Decided: start with one or two big Swedish rental sites, and add more sources
later. A scheduled job fetches the listings. 🟡 Default: the first two are **Qasa**
and **Simrishamns Bostäder's own site**. Boio was proposed, but it had no
Simrishamn listings when checked (2026-12-19) and Simrishamns Bostäder publishes
its vacancies on its own site.

| Source | Content | Method (proposed) | Notes |
| --- | --- | --- | --- |
| Qasa | Private and company rentals. Took over Blocket's rental listings when Blocket's housing category closed in 2025. | The public GraphQL search the site itself uses, for the area only, hourly | Built (milestone 1). robots.txt allows the plain area search. |
| Boio | First-hand listings that many landlords publish there, in most towns | The public town page (`boio.se/hyra/<town>`) and each listing page, read through the schema.org data the pages publish, hourly | Built (milestone 2). robots.txt allows these pages and disallows the API, which is not used; its terms do not forbid it. 🟡 Default: runs for every search area, by the area's name (a village leads to its municipality's page); a big town is filled in over a few hours: each run reads at most 10 new listing pages and up to 5 town pages (240 listings). A listing's page is read only the first time it is seen, so a quiet hour is one request per town; when Boio answers "too many requests" (HTTP 429) the run is skipped for that hour without marking anything removed or showing a failure. In Simrishamn (2026-12-19) its 8 listings were all Simrishamns Bostäder's, but it has carried other landlords' homes there before. |
| Simrishamns Bostäder (municipal housing company) | First-hand rentals | The JSON list behind "Lediga lägenheter" on simrishamnsbostader.se, hourly | Built (milestone 1). Gives the last day to apply. May require queue registration; members track their place in its queue (and others) under Search > Queues (7.14). |
| MKB Fastighets AB (Malmö's municipal housing company) | First-hand rentals in Malmö | The "Lediga lägenheter" page on mkbfastighet.se, which lists every vacancy on one server-rendered page (coordinates from the page's map), hourly: one request | Built. robots.txt allows /vill-hyra/; the site publishes no terms of use that restrict reading it. Runs only for areas that turned MKB on. The list page has no description or application deadline; people apply through Boplats Syd, linked from each listing. |
| HKM (private landlord, Simrishamn) | First-hand rentals in Simrishamn | The "Lediga lägenheter" page on hkm.nu and one page per flat (rooms, size, rent, balcony, coordinates), hourly: one request, plus one per new flat (at most ten a run, saved flats are not read again) | Built. robots.txt disallows only /wp-admin/; the site publishes no terms of use that restrict reading it; vacancies need no login. Runs only for areas that turned HKM on. No available-from date or application deadline; rent changes on a saved flat are not picked up. Commercial premises are not read. |
| Stångåstaden (Linköping's municipal housing company) | First-hand rentals in Linköping, let by queue points | The JSON list widget that "Lediga bostäder" on stangastaden.se loads from marknad.stangastaden.se (every vacancy in one request), and for each new flat its detail widgets (last day to apply, postal code and town), hourly: one request, plus one per new flat (at most ten a run) | Built. robots.txt on stangastaden.se disallows only site search; marknad.stangastaden.se has no robots.txt; the site publishes no terms of use (checked 2026-12-20). Vacancies need no login; applying needs an account in Stångåstaden's queue. Boio does not carry its homes. Runs only for areas that turned Stångåstaden on. No coordinates; links and image ids change on every request, so listings are keyed on the object number. |
| Landlords' vacancy pages (any small landlord, set per landlord by an admin) | First-hand rentals listed as plain text, one paragraph per home | The page an admin stored as the landlord's vacancy page, read as text hourly: one request per landlord. Each paragraph with a rent and a size or number of rooms becomes a listing (address, rooms, size, rent and move-in date read like a pasted Facebook post) | Built. 🟡 Default: an admin checks robots.txt and the terms before storing the page. No coordinates or images. First use: Fastighets AB Västerbro (Trelleborg), which Boio does not carry. Whether a site lets Vercel's servers in shows after the first run (source health). When the page's other text changes without a new listing, the households that follow the landlord are told to look themselves, with an AI sentence about what changed when there is one (7.4). |
| Other local landlords | First-hand rentals | One adapter per landlord site | 🟡 Default: ⏭️ Later. Build after the first two sources; research which landlords to cover when setting up each town (7.10). |
| Hemnet | Mostly homes for sale; few rentals | Low priority | Hemnet's terms restrict automated collection. Include only if rentals appear and terms allow. |
| Blocket (general) | Occasional rental ads outside the housing category | Search for keywords | Blocket's housing category no longer exists. |
| HomeQ | First-hand rentals from many landlords | Not collected | Had 10 listings around Simrishamn (2026-12-19), but its terms of use forbid automated collection without written consent. Cover its landlords through their own sites instead (see "Other local landlords"). |
| Samtrygg, Bostad Direkt and similar | Rental platforms | Not collected | Samtrygg had no Simrishamn page and its robots.txt disallows search (2026-12-19); Bostad Direkt is a paid membership service. |
| Facebook groups / Marketplace | Many local private rentals | **Manual** | Facebook does not allow scraping. Users paste a link or text, and the app creates a listing from it. 🟡 Default (built 2026-12-21): to save copying, the installed app is a Web Share Target on Android (Share > Flyttapp opens the entry form filled in from the shared text and link; iPhone has no share targets for web apps), and a bookmarklet on a computer sends the selected text and the page's address the same way. Both run only when the member acts on one post; nothing reads Facebook on its own. The form is filled in with a heading from the post's first line (skipping links and Facebook's "See more"), the street when the post names one, and the area when it names one of the household's search areas (never guessed), so a pasted post saves without typing. A pasted or shared link that the household already has warns before saving and links to that listing (Facebook links are compared without tracking parameters or the mobile host); the member can save anyway. |
| Manual entry | Anything else (notice boards, tips) | Form or "paste link" | Always available. |

Requirements for collection:

- ✅ Decided: check for new listings **every hour**. 🟡 Default: each adapter checks the source's terms and robots.txt when it is built and uses a lower frequency if they require it.
- Respect each site's terms of use and robots.txt, use a modest request rate, and identify the client honestly. Prefer official APIs or feeds where they exist.
- Detect duplicates across sources (same address, rent and size) and merge them into one listing with several source links. 🟡 Default (built 2026-12-19): the same home means the same street address with a house number (written the same way after normalizing, e.g. "54 A" and "54A"), rooms that agree, size within 2 m² and rent within 5% (sites add fees differently). Two listings from one source are never merged. The source that found the home first keeps its details up to date; later sources only fill in what is missing. A fetched listing also joins a home a member entered by hand, without overwriting it. Entering a home by hand that is already fetched does not merge yet.
- Keep a listing after it disappears from the source and mark it "removed at source" with the date. A merged listing is removed only when every source has dropped it.
- Store the original URL so users can always open the source.
- Store images by URL (not copied) unless a source requires otherwise.
- Log adapter failures and show a small "source health" status in the app, so a broken scraper is noticed.

## 6. Scoring

Each listing gets a score from 0 to 100, computed **per user** from that user's
slider weights. The household view can show both scores and their average.

### Factors

| Factor | How the sub-score (0–1) is computed (proposed) |
| --- | --- |
| Price | 1.0 at or below the low budget mark (8,000), falling linearly to 0 at the max + 10% (11,000 by default). |
| Size | Based on rooms and m². 1.0 inside the preferred range, lower outside it. |
| Freshness | 1.0 for a listing posted today, decaying over ~14 days. Captures "new listing, apply early". |
| Newness of the home | ✅ Decided: mainly the **condition described in the listing** (keywords such as "nyrenoverad", "nyproduktion", "nytt kök", or the opposite such as "renoveringsbehov"). The construction or renovation year then adds to it. A missing year gives a neutral value, not a penalty. |
| Balcony / garden | 1.0 for garden, 0.7 for balcony or patio, 0 for neither. |
| Distance to center | 1.0 within ~500 m of the area's center, falling to 0 at the max radius. |
| Move-in fit | ✅ Decided: 1.0 when the listing is available around the user's target move-in date, lower the further away it is. Neutral (0.5) when no date is given. |
| Commute time (optional) | 1.0 at or below a target travel time to the user's chosen places, falling to 0 at a maximum (see 7.8). 🟡 Default (built, issue #99): averaged over the chosen places (all the household's own places when none are chosen) by the member's mode; defaults cycling, 15 and 45 minutes, weight 0. A place with no route counts as 0; without travel times the factor is neutral, and counts as missing data only when its weight is above 0. |

> ✅ Decided: "newness" means the condition of the home (described condition first,
> then construction or renovation year). How recently a listing was posted stays a
> separate factor (freshness).

### Formula

```
score = round(100 × Σ(weight_i × subscore_i) / Σ(weight_i))
```

- ✅ Decided: each factor has a slider from "don't care" (0) to "really important" (10), and the score is the plain weighted sum above. Start with this simplest version.
- Missing data gives a neutral sub-score (0.5) and a "missing data" marker on the listing.
- Changing a slider re-ranks the list immediately (computed on read or recalculated in the background).
- ✅ Decided (rent): listings over the max rent are shown with a note up to a user-set limit (default 10% over), and hidden beyond it.
- 🟡 Default: rent and search radius are the only hard filters. Everything else (rooms, type, balcony, etc.) only affects the score, and users can add filters in the feed (7.2).

## 7. Features

### 7.1 Accounts and household

- Two separate logins, each with an email magic link and, if the member sets one, their own password. ✅ Decided: personal passwords are allowed, never a shared one. Passkeys are ⏭️ Later.
- A household is created by the first user, who invites the second by email.
- ✅ Decided (2026-12-19): **open sign-up**. Anyone can create an account on the sign-up page with their email address (link and six-digit code, like sign-in). A new account without an invitation creates its own household; an address with an open invitation joins that household instead. The page never reveals whether an address already has an account.
- A public privacy notice (section 10) is linked from sign-up and names who runs the installation.
- Both users see the same listings, statuses, notes and finances.
- 🟡 Default (built 2026-12-19): under Settings > Household a member can **remove the other member** or **leave** the household. The person who goes keeps their account and personal settings and is asked to create a new household, as after sign-up (or can be invited to another one). Their finance details are deleted so the household no longer sees them; listings, statuses and notes stay with the household. The last member can leave only by deleting the household and everything in it, which they confirm explicitly. Nobody is emailed about a removal. The person who goes sees why on the create-household page ("You were removed from the household …", "You left …", or "The household … has been deleted"), without who removed them; the note clears when they create or join a household. When a member leaves (themselves, or by deleting their account), the member who stays gets an in-app notification (7.4) with the leaver's display name, never their email; removing someone notifies no one, since the stayer did it.
- 🟡 Default (built 2026-12-19): a member can **delete their own account** under Settings > Account (also from the create-household page, for someone without a household). They leave the household as above, then the account goes with their profile, email address, personal settings, finance details and devices. Listings, statuses and notes they wrote stay for the other member, without their name. The last member's household is deleted too, which the confirmation names. Nothing is kept afterwards.
- 🟡 Default (built 2026-12-19): a member can **change their sign-in email** under Settings > Account. A link goes to both the current and the new address, and the address changes only once both are opened, so a session left open somewhere cannot take over the account.
- 🟡 Default (built 2026-12-20): a **first-run setup wizard** follows sign-up. The person who creates a household answers five short steps, one question group per screen: their name and the household, a town (picked from the town list; saving it fetches at once), their own wishes (highest rent, fewest rooms, move-in date), an invitation, and this device (home screen and notifications). Someone invited into a household answers three: their name, their wishes and the device. Only the household and the town are required; the rest can be skipped and keeps its defaults. Each step saves as the member goes on, and coming back opens the first unanswered step. Finished steps hang as key tags showing what was chosen. Incomes, places, more towns, queues and templates stay out of it and are found in their sections. Members who already had a household never see it; joining or creating a new household shows it again.
- 🟡 Default (built 2026-12-21, issue #158): on the wizard's wishes step and under Search > Wishes a member can **describe what they are looking for** in their own words ("a quiet two-room flat with a garden near the centre, at most 9 000 a month, from March"). One call to the small model (9) maps the text onto the wishes form (rent range and allowance, utilities, rooms, distance, move-in date) and the slider weights (6), leaving out anything the text does not say and any value outside the form's limits. The member sees which fields would be filled in, with their values, and the wishes the text holds that the app cannot use ("quiet", "pets allowed"), and then uses or discards the proposal: in the wizard it fills the step's fields and is saved with Continue; on the wishes page it fills the fields and saves, as an edit does. Only the text and today's date are sent, nothing is stored, and without `ANTHROPIC_API_KEY` (or with AI switched off) the field is hidden and the forms work as before.
- Each user has their own slider weights, alert threshold and language choice.

### 7.2 Listing feed

- List and map views of listings, sorted by score by default (map details in 7.8).
- Filters: source, type, rooms, rent, status, "new since last visit".
- 🟡 Default (built 2026-12-21): a listing still at "new" is marked **New** when it was first seen after this device's previous visit to the feed, and always when first seen within the last 24 hours, so a quick look does not wipe the marks; listings from the alert or digest that opened the feed come first, marked "From your alert". Above the list, a "New" chip with the count shows only those (with "Mark as seen" to clear the marks), and the order is one choice beside it: "Best first" (by score, the default) or "Newest first" (by when listings were first seen; the tags then say "Found" with that date instead of "Posted"). It is the same order the search sets: a search for "cheapest first" or "largest first" adds that order to the choice until it is changed, so the score stays the order the feed offers. Both are kept in the URL (`show=new`, `sort=newest`).
- 🟡 Default (built 2026-12-21): on a phone the feed starts with the listings, not its controls: the views and List / Map share one row of tabs; the search field has two icon buttons beside it, search and the weights and filters, which open together in a sheet over the list (from the bottom on a phone, at the right on a wide screen), so a slider visibly re-ranks the tags behind it; the list's own header holds "New", the order and the count ("4 of 5 listings" when something keeps listings out of sight, so it never disagrees with the tab). The sheet groups the sliders (price and size, the home, location, timing) and can hide every listing in view under a chosen score at once. Every action has an undo in a slip at the bottom of the screen: Save, Hide, hiding many and "Clear all"; the slip stays while it is pointed at or focused. Hide stands at the far end of a tag from Save. On a computer, j and k move between tags, s saves, d hides the one in focus and u undoes. A tag shows its source on the date line and how much data is missing on the score stub, and the score breakdown says "not used" for a factor with weight 0 or no wish behind it. Search words that no listing mentions are shown but do not filter, and a room range can be edited as "2–3" on its chip.
- Listing card: photo, address/area, rent, rooms, m², score with a breakdown, source badges, posted date.
- Listing detail: all collected data, photos, source links, score breakdown per factor, status, notes, history. 🟡 Default: the score stub opens the breakdown and shows how much data is missing, as on the feed; the breakdown starts by naming what is missing. Only factors the member uses count as missing.
- 🟡 Default (built 2026-12-19): each card shows an **estimated monthly cost**, and the listing page its breakdown: the rent, fees the listing states, and estimates for household electricity and heating (SEK per m²), water and internet (SEK per month) and other costs the household adds to every home (insurance, parking). The listing text decides what is included where it says so ("värme och vatten ingår", "el tillkommer", "inkl. bredband"); otherwise a flat or room is assumed to include heating and water but not electricity or internet, and a house to include none. Without a size the per-m² costs are unknown and the total says "at least". The estimates are a household setting under Finances > Costs (defaults 7 and 10 SEK/m², 200 and 350 SEK, 0 other). Commuting costs wait for travel distances (7.8). The score is unchanged: it still uses the rent (7.13 "include utilities").
- 🟡 Default (built 2026-12-20, issue #55): each listing gets an **AI summary**: one sentence in plain words about the home, and up to five things worth asking the landlord about before applying (rent or what it covers not stated, a short or unclear contract, odd conditions or fees, no viewing mentioned), each with the listing's own words it rests on. It is made by the small model (9) from the listing's text and facts only, once per listing, in Swedish and English at once, kept in `listing_summary` and made again only when the title or description changes; a listing that several households follow is summarised once. The hourly run summarises new listings within its AI call cap and time left; a listing's page makes a missing one when opened (for example right after a paste). The listing page shows it on the key tag, labelled as AI; the feed card shows the sentence, cut at two lines, and how many things to ask about. Without `ANTHROPIC_API_KEY` nothing is shown. Admins can switch every AI call off (saved summaries still show), see how many summaries were made and are waiting, and remake one summary that came out wrong under Admin > AI; spend is read in Anthropic's console. Scam warning signs (7.9) are not part of it.
- 🟡 Default (built 2026-12-21, issue #155): **search in plain words** above the feed. A member writes what they want, for example "trea under 9 000 kr med balkong", and the text becomes filters: type, rooms (from and to), highest rent, smallest size, place (part of the area or address), balcony, garden or patio, furnished, first- or second-hand contract, moved in by a date, words the listing text must contain (for things with no filter of their own, such as a dishwasher or a lift), and an order (cheapest, largest or newest first; otherwise by score). The small model (9) reads the text once into these filters; it never sees the listings and never decides what is shown. The filters are kept in the address, with what could not be used and who read the text, so a reload, the way back from a listing and a link keep them. Every filter in force, the search's and those picked under Filter, is shown as a chip, each removable on its own; rent, size and rooms can be changed on the chip itself, and one "Clear all" removes everything. What could not become a filter ("near the school") is shown as not used. The order is shown in the order choice above the list (7.2, new listings); listings an alert opened the feed for stay first in any order. A listing that does not state a value (no rent, balcony unknown) is left out but counted ("Not stated: balcony, 3"), and the member can show those listings, marked with what they do not state; one with no move-in date matches. When nothing matches, the feed offers to drop one filter and says how many listings each would bring back. Under the empty field the member finds their last three searches (kept on the device), a few examples and what the search can read. Words are matched on the server against the title, the text, the address and the AI summary. A single type from the search becomes the type under Filter; several stay with the search, and picking a type under Filter removes them, so the two never contradict. Without `ANTHROPIC_API_KEY`, with AI switched off under Admin > AI, or when the call fails, a few rules read the same text (numbers with rum, kr or kvm; words such as tvåa, balkong, möblerad, förstahand, billigast), and the page says which: AI off, or AI not reached.

### 7.3 Status tracking and notes

- Statuses: **New → Saved → Applied → Viewing booked → Offered → Rejected / Declined / Signed**.
  The call agreed on saved, applied, viewing booked and rejected; the others are proposed additions.
- Status changes record who made them and when.
- Notes: free text per listing, shared within the household, with author and time.
- Viewing booked: date and time field, with an optional calendar file (.ics) download.
- 🟡 Default (built 2026-12-21, issue #159): **The landlord's reply**, a field on the listing page where a member pastes an email or a text message. One call to the small model (9) reads what kind of reply it is (viewing, offer, rejection, request for documents, other), the viewing times, the last day and the documents asked for, each quoting the words it rests on; a suggestion whose quote is not in the text, or whose day has passed, is dropped. Each suggestion is confirmed on its own: the **status** (and viewing day and time, which can be corrected first; a day given without a time is kept, and the time must be filled in before it is saved; of several times none is chosen for the member, who is asked to save once a time is agreed and can copy a short answer to the landlord) through the ordinary status form, so the history and reminders (7.7) work as when it is typed in; the **last application day** on the listing; and, if wanted, a short summary as a **note**. A last application day on a listing nobody has saved also suggests saving it, since only saved listings are reminded of it. The documents are shown with who still lacks them on "Redo att söka" (7.5). A reply never suggests a step back: a viewing after an offer, or anything after a signed contract, leaves the status alone. What is saved can be corrected in place. The pasted text is never stored by the app; it and the suggestions stay on the member's own device (local storage) until they say they are done or sign out, for a week at most, so a phone that reloads the page loses nothing. Without AI the field is hidden.
- Hide / "not interested" removes a listing from the feed without deleting it.
- 🟡 Default: the feed has three views, **All**, **Saved** and **Hidden**, as tabs with counts. Saved holds every listing past "new", grouped by stage (offers, viewings soonest first, applied, saved only, closed); Hidden holds the hidden ones, each with "show again". New listings carry a Save button; a saved listing's status is a stamp that opens a picker on the coupon. The listing page shows the status as steps (Saved → Applied → Viewing booked → Offered → Signed) with the endings Rejected and Declined beside them.
- 🟡 Default: in the Saved view, two or three listings can be ticked and compared side by side: score, rent, monthly cost, move-in cost, rooms, size, distance, available from, last application day, the household's rating after a viewing (7.15), status, viewing and the latest notes. The best value in each row is marked. On a phone the label sits above each row's values; on a wider screen labels form a column.

### 7.4 Alerts

- Web push notifications through the installed PWA (works on Android and on iOS 16.4+ when added to the home screen).
- ✅ Decided: a user is alerted when a **new** listing reaches their personal score threshold. The threshold is per user, defaults to **70/100**, and each user can change it in settings.
- Alert text: score, rent, rooms, area, and a link to the listing in the app.
- ✅ Decided: quiet hours per user, default **22:00–07:00**. Alerts during quiet hours are held and sent in the morning. Each user sets their own hours.
- 🟡 Default: no fallback channel in v1; email fallback is ⏭️ Later.
- 🟡 Default: only fetched listings alert (not ones a member entered by hand), never ones outside a hard filter or marked "not interested", and only listings first seen after the member turned notifications on. Listings brought in by the fetch right after a search area changed (7.10) do not alert either. More than three alerts at once (for example after quiet hours) arrive as one summary notification. Notifications are turned on per device in settings.
- 🟡 Default: settings has a "This device" card with two steps: add the app to the home screen (the browser's own install button where it offers one, otherwise illustrated steps for the detected phone and browser: iOS Safari and other iOS browsers, Android Chrome, Samsung Internet, Firefox, desktop Chrome/Edge, Safari on Mac, and in-app browsers), then turn on notifications. Notifications show their state (not supported, needs the home screen app on iOS, blocked with how to allow them on that platform, on) and a test notification goes to this device only. The feed shows one dismissible slip with the next step (install on a phone, then notifications); "Not now" hides it on that device for 30 days.
- 🟡 Default: every alert and reminder that reaches a device is also kept in an in-app notification list (a doorbell in the header with the unread count), so it can be read after the push is dismissed. Opening the list marks it read; opening a listing marks its notifications read. Kept 90 days, in the language they were sent in.
- 🟡 Default: every member with a household gets alerts and reminders in that list, also without push on any device (an iPhone without the home screen app, a desktop-only user) and when push is not set up on the server. For a member without push, "notifications on" counts from when their account was created (at most three days back, as for everyone); the entry is saved at once, quiet hours do not hold it (the list is silent), and the same alert or reminder is never saved twice. A member who turns push on later is pushed only listings first seen after that. When a member has devices but none received a push, the alert is retried at the next hourly run and saved in the list once a push gets through.
- 🟡 Default (issue #51): when the text of a followed landlord's vacancy page (5) changes and the same hourly read brought no new listing, every member of each household with that landlord in a search area is told "Landlord X updated its vacancy page", with a link to the page, since the landlord may have written a vacancy the reader cannot see. Only the text outside the homes read from the page counts, without dates and times, so an edited rent, a home taken down or an "updated" stamp is no change. The first read only stores it, a landlord tells households at most once in 20 hours, and quiet hours hold the notice as for reminders. Admins see each page's changes on the landlord catalog, so the reader can be improved.
- 🟡 Default (built 2026-12-21, issue #160): the page's text outside its homes is kept with the hash, so a recorded change holds the text before and after. Before the notices go out, the small AI model (9) gets only the blocks added and removed (dates and times aside) and answers one sentence of at most 20 words in Swedish and English about what changed, for example "A two-room flat on Storgatan was added". The notice's text is that sentence, marked as written by AI; the notice opens an in-app page (`/landlords/[id]/vacancies`) with the sentences of the changes the member was told about in 30 days and a button to the landlord's page. Each change is described once, within the hourly run's AI call cap (shared with the listing summaries); without AI, a spent cap, a failed call or a change only in dates, the notice says what it said before.
- 🟡 Default (built 2026-12-21, ahead of milestone 5, issue #54): each member can choose a **daily digest** under Settings > Notifications: off (the default), the digest only (no alert per listing), or the digest and alerts above the threshold. It comes once a day at a time the member picks (default 08:00 in their time zone); a time inside quiet hours comes when they end. It says how many listings are new in the household's areas since the member's last digest (at most two days back; fetched listings only, not ones marked "not interested" nor a new area's first fetch) and names the best three within the member's hard filters, with score, rent, rooms and area; tapping it opens the feed with the new listings marked and first. A day without new listings sends nothing. Digests are sent by the hourly run and recorded so none goes twice, and kept in the in-app list like alerts. A member who leaves digest-only mode is alerted only to listings first seen after that.

### 7.5 Finances and landlord summary

Stored per household member:

- Employer, position, type of employment (permanent, probationary, self-employed, etc.) and start date.
- Monthly income before tax.
- Savings (total, as one number or ranges).
- Optional: references, current housing and landlord, pets, smoking.

Not stored: personal identity numbers, bank details, copies of ID, or payslips.
🟡 Default: no document uploads in v1, which matches the rule above. The household sends documents directly to a landlord when asked. Uploads are ⏭️ Later and would need a change to this rule.

**Landlord summary page**

- Generated from the finance data: household members, employment, combined income, rent-to-income ratio for a given rent, savings, and a short personal introduction.
- Users choose which fields to include each time.
- ✅ Decided: available **both** as a downloadable PDF and as a shareable link.
- The link expires after a set time, **default 7 days** (adjustable per link), and can be revoked at any time.
- Available in Swedish and English.
- 🟡 Default: both members can fill in and correct both finance profiles (finances are shared household data). The short introduction is one text per household.
- 🟡 Default: the field groups to choose from are names, introduction, employment, incomes, rent-to-income ratio (for a rent typed in each time), savings (exact, as a range such as 100,000–250,000 SEK, or not shown), current housing, references, pets and smoking, and documents sent separately (see "Ready to apply" below). A landlord sees only the chosen groups; the ratio can be shown without the incomes.
- 🟡 Default: a link shows the household's details as they are when it is opened (not a frozen copy), and lasts 1–90 days. The landlord can also download the PDF from the link page. A view is logged with its time and kind (page or PDF), no IP address; the household's own visits are not counted.
- 🟡 Default: the PDF is rendered on the server (pdf-lib, PDF standard fonts) in the app's ticket look, from the same text as the page.
- 🟡 Default: text that looks like a personal identity number (YYMMDD-XXXX) is refused, both in the app and in the database.
- 🟡 Default (built 2026-12-19): **rent-to-income check** on each listing card: the rent against the members' combined monthly income before tax, as "income meets 3×", "close to 3×" (rent up to 10% above the limit) or "below 3×". The multiple is a household setting (default 3). Members without an income are left out; with no income filled in, no badge is shown. The card and listing page never show the income, only whether it is enough (and, on the listing page, the highest rent it meets). A landlord-specific rule is ⏭️ Later.
- 🟡 Default (built 2026-12-19): each listing page shows a **move-in cost**, what moving in costs once: the first month's rent with the fees the listing states, the deposit, moving help and other one-time costs (such as move-out cleaning), with the deposit named as the part that comes back. The deposit is read from the listing text where it says so ("deposition 2 månadshyror", "deposition: 15 000 kr", "ingen deposition"); otherwise the household's usual deposit in monthly rents is used (default 0, since first-hand leases rarely ask for one). The estimates are household settings under Finances > Costs (defaults: no deposit, 5,000 SEK moving help, 0 other).

**Ready to apply**

- 🟡 Default (built 2026-12-20): a **"Redo att söka"** card at the top of Finances lists, per member, the documents landlords usually ask for: ID, employment certificate, proof of income (payslips or an income statement) and references, plus two optional ones that are shown but not counted: a credit report on oneself and a letter from the current landlord. Each has a checkbox, an optional date ("dated") and a short note, and a one-line hint on where to get it, without links. Either member can tick for either member. The card also shows what the finance profile still lacks, and a total such as "6 av 8 klart".
- The **documents themselves are never stored or uploaded** (the rule above stands): the app only records whether each is ready, since when, and a note that refuses personal identity numbers.
- 🟡 Default: references count as ready when the finance profile has references; an employment certificate is needed only with an employer (or an employment type that has one), proof of income only with an employer or an income. An employment certificate or proof of income dated more than **3 months** ago shows as stale and does not count.
- 🟡 Default: the household saves its **default summary options** (field groups, savings mode, language) on the summary page ("Spara som standard"); until then the built-in defaults apply (names, introduction, employment, incomes, ratio, savings as a range).
- 🟡 Default: each listing page has **"Ansökan som PDF"**: one tap downloads the PDF with the default options, the listing's rent as the rent for the ratio, and "Intresseanmälan för <address>" under the title. After the tap the message composer offers to add a line saying the summary is attached.
- 🟡 Default: the **documents** field group adds a last section "Bifogas separat" / "Sent separately" to the PDF, the preview and share links, listing the documents marked ready with the member's name and date (e.g. "Anställningsintyg (Alex), daterat 2 november 2026"). Never notes or contents.

### 7.6 Application message templates

- ✅ Decided: users can save their own message templates (e.g. a short intro about the household, "we have pets") and use them to pre-fill applications.
- ✅ Decided: application messages default to **Swedish**; the language can be changed per listing (e.g. English for an English-language listing). Templates can have a Swedish and an English version.
- Templates fill in placeholders from the listing and finance profile: `{address}`, `{rent}`, `{landlord}`, `{move_in}`, `{our_names}`, `{summary_link}`.
- One tap on a listing copies the filled message to the clipboard, or opens the source's contact form / an email draft, and offers to set status to **Applied**.
- The sent text is saved as a note on the listing, so both users see what was sent.
- 🟡 Default: copy to the clipboard, or open the user's own email app (mailto) with the message filled in. Sending email from the app is ⏭️ Later.
- 🟡 Default (2026-12-21): the main button, right under the message box, copies the message and opens the listing at its source, where it is usually pasted; the tab opens only once the text is on the clipboard. Plain Copy sits beside it, and the email app is a link below (Copy and email are the buttons when the listing has no source link); a text too long for a mailto link is copied and only the subject goes in. The box grows with the text, so the whole letter is seen before it is copied. The composer keeps the member's text, choices, undo and the "sent?" step per listing in the browser's session storage, so a phone that reloads the app while the member pastes elsewhere brings them back; it never leaves the device. Changing the template or language after the text was edited offers an undo (up to three steps) that brings back the text with the choices it was written under, in a notice above the message box that stays until it is used, closed or the message is saved as sent; plain template text never replaces it. A new summary link is swapped into the member's own text in place. The composer says when the chosen link is in another language than the message or stops working within 14 days. A text over the limit can still be copied, with a warning, but not saved as sent until it is shortened; "Not yet" closes the "sent?" step, and a save is stamped Sent, with the status when it became Applied. The listing page has a "Write to the landlord" action by its source links, and the composer starts open while the listing is new or saved.
- 🟡 Default (built 2026-12-19, ahead of milestone 4): templates are household data, both members edit them on a page under Finances > Templates; each template has a name and a Swedish and/or English text. Until the household writes one, a built-in standard message is used.
- 🟡 Default: `{landlord}` is filled only for listings from a local landlord adapter; `{move_in}` is the later of the listing's start date and the member's target move-in date; `{our_names}` comes from the members' display names (no finance data goes into a message); `{summary_link}` is an active share link the member picks on the listing (the newest one in the message's language by default). A line with a placeholder that has no value is left out.
- 🟡 Default: after copying or opening the email, the member can save the text as a note and, for a new or saved listing, set the status to Applied in one step. The composer starts from the template and language the member last copied or opened a message with, remembered per member (`user_preferences.message_template_id`, `message_language`), else the first template in Swedish; template, language and link fold into one line above the letter.
- 🟡 Default (built 2026-12-21, issue #22): **Write with AI** in the composer, below the message box and shown when AI is on (9). It names what goes to the provider first, then one line with the fields the draft may use; "Change" opens them as two groups, about the household and finances (the same groups as the landlord summary, 7.5, starting from the household's saved summary defaults) and the model rewrites the message as it stands in the box into a short, personal application for this listing, in the message's language, keeping its greeting, sign-off, names and links and using only the facts given. Sent to the provider: that message, the listing's facts and text, and the summary fields ticked, read as the member through `preview_summary()` with the listing's rent (10). The larger model (Claude Opus 5.5), one call per tap, no per-run cap; nothing is saved, and the draft replaces the text in the box, with an undo back to the text from before the first draft, so the member reads and edits it before the usual copy, email and save-as-note steps. A draft that drops a link gets it back at the end; one that is empty, too long or holds what looks like a personal identity number is refused. Without AI the composer works as before.

### 7.7 Reminders for saved listings

- When a saved (not yet applied) listing has a known closing date, the app sends a push reminder before it, e.g. 24 hours and 2 hours ahead.
- When no closing date is known, a reminder is sent if a saved listing is older than a set number of days, since many rentals go quickly.
- If the source removes a saved listing, users are notified so they can update its status.
- 🟡 Default: reminders 24 hours and 2 hours before a known closing date; when no date is known, a reminder after 3 days in Saved. Users can change these in settings.
- 🟡 Default (built 2026-12-19): the closing date is the listing's last application day, taken from the source where it gives one (Simrishamns Bostäder, Boio) or typed in for a manual listing; reminders count back from the end of that day. A booked viewing (7.3) gets reminders the same number of hours before it. Each member picks the hours (48, 24, 6, 2 or 1; none turns them off) and the days in Saved (1–14, or never) under Settings > Search and alerts. Reminders follow quiet hours: one that would fall in them is sent an hour before they begin instead (so "2 hours before midnight" arrives around 21:00), and one held by them waits for the morning while its moment is still ahead. When two reminders for a listing are due at once, one notification covers both; more than three at once arrive as one summary. A saved, applied, viewing-booked or offered listing that its source removed gives one notification, within three days of the removal. Reminders go out from the same hourly run as alerts and are logged per member in `reminder`, so each is sent once.
- 🟡 Default (built 2026-12-21, issue #159): a last application day a member confirms from the landlord's reply (7.3) replaces the source's own and stays when the source is fetched again. A day to answer an offer or send documents by is shown and goes into the note, but gives no reminder.

### 7.8 Map with commute times

- Map view showing listings as pins coloured by score, with a fixed panel for the selected listing.
- 🟡 Default (built 2026-12-19, issue #88): the map is a **layout of the feed** (Bostäder), switched with Lista / Karta next to the All / Saved / Hidden views and kept in the URL (`?layout=map`, and `selected=` for the chosen listing). It shows the same listings as the list: same view, source and type filters, hard-filter hiding and scores, so the sliders move the pins at once. Each pin is a small key tag with the score; strong matches (at the member's alert threshold) are lit, listings set aside are dashed, new ones get the "Ny" dot and acted-on ones a flag. Nearby pins form clusters showing the count and the best score. Each search area's center is a house-key mark with the member's search radius as a dashed ring. The selected listing's compact key tag sits in a bottom sheet on a phone and in a right-hand column, with the other listings sorted by score, on a wide screen. Listings without coordinates (in practice only manual ones) are counted under the map and open in the list. Tiles come from **OpenFreeMap** (free, no key) drawn with **MapLibre GL JS**, recoloured to the colour scheme; attribution stays visible. Travel times, places and commute scoring are not part of this step.
- 🟡 Default (built 2026-12-19, issue #50): places live under Search > Places. A member adds an own place (work, school, family or other) with a name and an address, which OpenRouteService's geocoder looks up near the household's first area and shows back, or with coordinates or a map link; at most 20 per household. Each search area gets **default places** from OpenStreetMap (Overpass) within 5 km of its center: the town centre (the area's own center), the three nearest named grocery stores, the nearest health centre and hospital, and the bus station. They are looked up when an area is added or its center moves, and a member can hide or show each one; hidden places get no travel times. For each listing with a position, **walking, cycling and driving** times to every visible place are computed once with OpenRouteService's matrix (`foot-walking`, `cycling-regular`, `driving-car`) and kept in `commute_time`: in the hourly run after alerts and reminders, after a place is added or shown, and when a listing's page or map sheet opens without them. A listing or place that moves loses its times, which are computed again. The listing page has a Travel times table; the feed's map draws the places as small rings (own places in the accent colour) and the selected listing's sheet shows its times. Without an OpenRouteService key (`ORS_API_KEY`) places can still be added with coordinates and default places still appear, but no times are computed. Commute time as a scoring factor came next (issue #99, below).
- 🟡 Default (built 2026-12-19, issue #99): commute time is a scoring factor **next to** distance to center, with its own Commute slider on the feed (default 0, so no score changes until a member turns it up). Each member sets, under Search > Places, the travel mode (walking, cycling or driving), a target and a maximum time (defaults cycling, 15 and 45 minutes) and which places count (any visible place; none chosen means all the household's own places). The sub-score is 1 at or below the target and falls linearly to 0 at the maximum, averaged over the chosen places. It uses the cached travel times, so the hourly run now computes new listings' travel times before it sends alerts, and alerts score with the commute too.
- ✅ Decided: users can add their own places (workplaces, school, family, etc.).
- ✅ Decided: each search area (town) also gets **default places**, such as grocery stores, the hospital or health centre, the town center and the bus station. Users can hide defaults they don't need.
- ✅ Decided: for each listing, show travel time to each place by **walking, cycling and driving** at launch.
- ✅ Decided: public transport times (Skånetrafiken data via Trafiklab / ResRobot) come in a **later phase**, not at launch.
- Commute time can be used as a scoring factor (section 6) in place of, or next to, distance to center.
- Travel times are computed once per listing and place, and cached.
- 🟡 Default: OpenRouteService for walking, cycling and driving times, and OpenStreetMap (Overpass) for default places. Both are free for this volume; results are cached.

### 7.9 Scam flagging

Each listing is checked against warning signs, and a flagged listing shows a clear warning with the reasons:

- Rent far below similar listings in the area (e.g. 30% below the median).
- Text or phrases typical of rental scams (landlord abroad, pay deposit before viewing, keys sent by post, payment by Western Union or crypto).
- Same photos or text found in another listing at a different address or city.
- Contact only by email or messaging apps, no viewing offered.
- Users can mark a listing as "suspected scam" by hand; the flag and reason are shared within the household.
- ✅ Decided: flagged listings **stay visible** with a warning label and the reasons; the app never hides or blocks a listing on a flag alone.

### 7.10 Other towns

- ✅ Decided: towns are added **one by one**, starting with Simrishamn. Each new town is set up deliberately: its center and radius, its default places (7.8), and a check of which sources actually have listings there.
- Search area is a setting, not hard-coded: a town or a point with a radius, plus a "center" point used for distance scoring.
- Several areas can be active at once (e.g. Simrishamn and Tomelilla), each with its own center.
- Source adapters take the area as input, so adding a town needs no code change when the source covers it.
- Local landlord adapters are tagged by town, so only the relevant ones run.
- 🟡 Default (built 2026-12-19, ahead of milestone 5): search areas are a household setting on the Search tab, under Areas (the tab also holds each member's own search wishes and the household's landlords). An area has a name, a center (coordinates pasted from a map), a Qasa area id (suggested from the name, e.g. `se/ystad`) and the local landlords turned on for it. The radius stays a per-user setting and is measured from the nearest center. At most ten areas per household.
- Each source is fetched once per distinct area, and each household receives only the listings for its own areas. A town that Qasa covers needs no code change; a new local landlord needs its own adapter (spec 5) to be fetched.
- 🟡 Default (built 2026-12-19): adding, changing or removing an area **fetches at once** for that household instead of at the next hourly run. The feed says it is fetching (up to a minute), and listings the areas no longer cover are marked removed in the same run. Moving only the center needs no fetch, since it only changes distance scoring. Only keys not fetched since the last hourly run (a new area's Qasa area, town name or landlord) are asked of the sources; the others reuse what the hourly run fetched, kept per source and key for a day. The listings such a fetch brings in show in the feed but alert no one (7.4): a new area's backlog is not news. The areas list says it is fetching too (issue #53).
- 🟡 Default (built 2026-12-19): local landlords are a **catalog in the database** (name, municipality, optional website), managed by app admins on the admin page. Households pick landlords from the catalog per search area. A landlord is fetched automatically only when the app has an adapter for its site; the others are shown with a link so the household checks the site itself, and the UI says which is which. Members can suggest a missing landlord (name, municipality, website); an admin adds it, links it to one already listed, or declines it, and the household sees the outcome.
- 🟡 Default (built 2026-12-19): a search area is **picked from a list of Swedish towns** as the member types. The list (table `town`) holds **every populated place in Sweden** from GeoNames' Sweden export (about 27,800 villages, towns and hamlets; CC BY 4.0, credited under the form) with their municipality (GeoNames' admin2 code, which is SCB's municipality code) and county (SCB's names). City districts, places without a name or a position, repeats of a bigger place of the same name in the same municipality, and places whose municipality cannot be told are left out (issue #52). Names are matched by prefix at the start of the name, of a word in it or of the municipality, through trigram indexes, so the search stays a few milliseconds. Picking a town fills in its center, suggests the Qasa area from its name and turns on the catalog's landlords in its municipality; every field can still be changed. A place that is not listed is typed in by hand with coordinates, as before.
- 🟡 Default: because listings follow each household's areas, several households can share one installation. The first person of a new household signs up (7.1) and creates the household and its areas.

### 7.11 Sharing a setup

- A household can export its **setup**: search areas, criteria, slider weights, alert threshold, sources and message templates (without personal data, finances or notes).
- Export as a link or file; another household can import it as a starting point.
- 🟡 Default: a setup is exported as a file or link that another household imports into their own copy of the app. Other households can now also sign up inside this app (7.1); importing a setup there is ⏭️ Later.

### 7.12 Language

- Full UI in **Swedish and English**, switchable per user. Swedish is the default.
- ✅ Decided: listing text is shown as collected (usually Swedish), with no automatic translation.

### 7.13 Settings

- Search areas (7.10), criteria (section 4), slider weights, alert threshold, quiet hours, language. The criteria and weights can also be proposed from a description in the member's own words (7.1).
- Places for commute times (7.8), message templates (7.6), reminder times (7.7).
- Source on/off toggles.
- Household members and invitations.

### 7.14 Housing queues

Many first-hand rentals, municipal ones especially, go by queue time, and many queues must be renewed (often just by logging in) once a year or the member is removed and loses their time.

- Each member notes the **queues** they are in under Search > Queues: a landlord from the catalog (7.10) or a queue typed by name (a municipal housing agency, for example), the day they joined, how often the queue must be renewed (empty: never), when they last renewed or logged in, a login page (defaults to the landlord's website) and a short note. Either member can add or edit a queue for either member, as with finance profiles.
- The page groups queues by member and shows the time in the queue (from the join date), the next renewal date (last renewal, or the join date, plus the interval) and its state: due within 30 days, or overdue. One tap on **"I've renewed / logged in"** sets the last renewal to today.
- ✅ The app **does not compute queue points or positions**: they belong to each landlord and their rules differ. It shows only what the member typed and links to the landlord's own page.
- 🟡 Default: a reminder **30 days and 7 days** before the renewal date, one on the day, and one more 7 days after it if the queue still is not renewed; then it stops (more than 14 days after the date nothing is sent). Only the member whose queue it is gets it, by push and in the in-app list (7.4), sent in the same hourly run as the listing reminders (7.7) and held during quiet hours. A queue added close to its date gets one notification for the reminders that have already come.
- A listing from a catalog landlord that a member queues with shows "<member> has been in <landlord>'s queue since <month>".
- No queue login, password, customer number or personnummer is stored. A member who leaves the household takes their queues along.

### 7.15 Household rating after a viewing

The score (6) says how well a listing matches each member's weights on paper. After a viewing the household knows much more (the light, the smell, the noise, the neighbourhood), and the two members may not agree.

- Each member **rates a listing on their own**, 1 to 5: an overall rating and, optionally, 🟡 eight aspects: light, layout, condition, kitchen and bathroom, quiet (noise), neighbourhood, balcony or garden, and storage, plus a short comment. Input is a row of five steps per aspect, not a slider: ratings are coarse. Every field is optional, but a rating needs at least one value or a comment.
- 🟡 Default, **blind until both have rated**: a member sees the other member's values only after saving their own, so the first rating doesn't anchor the second. The database enforces it (`listing_ratings()`); until then the card says "<member> has rated" without values. Removing one's own rating hides the other's again.
- The rating card is on the listing page from **Viewing booked** on (and for Offered, Signed and Declined); for Saved, Applied and Rejected a small "We've seen it" link opens it, since some viewings are never booked in the app. Once the booked viewing time has passed, the card moves to the top of the page as "How was the viewing?".
- Once both have rated, the card shows both values per aspect side by side, 🟡 grouped by where they **agree (a difference of at most 1)** and where they **differ (2 or more)**, with the mean overall and both comments.
- The Saved view (7.3) shows "4.5 ★ from you both" on a listing both have rated, or "1 of 2 have rated"; the compare page has a row "Your rating" with the mean and both overall ratings, the best mean marked.
- ✅ The rating **never feeds into the score or alerts**. A member who leaves the household takes their ratings along.
- ⏭️ Later: a reminder the morning after a viewing for a member who hasn't rated, and a shared viewing checklist with photos (issue #96, part 3).

### 7.16 What's new (changelog)

The household should see what the app has gained without reading pull requests.

- 🟡 Default: `CHANGELOG.md` at the repository root holds **one entry per feature**, newest first: a date, a kind (new, improved or fixed), a name, a one-sentence lead and at most five sentences more. Each feature's own pull request adds its entry; refactors, admin-only and CI changes get none.
- 🟡 Default: entries are written **in Swedish only**, the app's base language, and shown as written in both languages.
- The app shows them under **Settings > What's new** (Inställningar > Nyheter), grouped by day, with links to each entry.
- 🟡 Default: **per device**, the app remembers the newest entry seen (in the browser, not the database); newer entries put a dot on the Settings tab and a count on What's new until the page is opened. A device that has never opened it marks nothing.
- ⏭️ Later: pictures in entries, and release versions stamped on entries.

### 7.17 Ask your listings

Filters (7.2) answer the questions someone thought of in advance. A member should be able to ask anything else about the listings in plain words, for example "which three-room places near the centre have a balcony and a viewing this week?".

- 🟡 Default (built 2026-12-21, issue #23): a **chat page**, Bostäder > Ask about the listings (`/listings/ask`), linked from the feed when AI is on (9). The member types a question and the answer streams in.
- The model answers **only from the household's own data**, through tools that read as the signed-in member, so row-level security applies (10): a search over the listings (place, type, rooms, rent, size, balcony, garden, furnished, contract, status, viewing day, last application day, move-in, first seen, words in the text, hidden or removed), one listing in full (its text, the AI summary's things to ask, the status history and the notes, with who and when), and a search over the notes. Members are named by display name, never by email. The model is told to say it doesn't know rather than guess.
- Results are sorted by the asking member's own **score** (6) unless the question asks otherwise, so "the best" means their best.
- Every listing the answer names is a **link to its page**; the page renders only links to listings, bold and lists, so an answer cannot link out of the app.
- **Read-only**: the chat does not change statuses, notes or hidden listings, and says so.
- It answers in the member's **language** (7.12), Swedish or English.
- 🟡 Default: **nothing is stored**. The chat lives on the page and is gone when the member leaves it; the browser sends the earlier turns with each question (the last 20, text only, questions at most 1,000 characters).
- 🟡 Default: the **small model** (Claude Haiku 5.5, 9), since the tools do the looking up; at most six model steps and 1,500 output tokens per answer, one minute's timeout. Without `ANTHROPIC_API_KEY`, or with AI switched off under Admin > AI, the link is hidden and the page says AI is off.
- ⏭️ Later: changing a status or writing a note from the chat, and keeping chat history.

## 8. Data model (outline)

| Entity | Key fields |
| --- | --- |
| `household` | id, name, created_at, summary_intro, monthly cost estimates (electricity and heating per m², water, internet, other), income_multiple, move-in estimates (deposit in rents, moving help, other one-time costs), default summary options (summary_fields, summary_language) |
| `user` | id, household_id, email, display_name, language |
| `user_preferences` | user_id, weights per factor, alert_threshold, quiet_hours, target_move_in, rent_min, rent_max, over_budget_pct, include_utilities, radius_km, reminder times, criteria overrides, commute mode, target and maximum minutes, commute places |
| `listing` | id, title, description, address, lat/lng, area, type, rooms, size_m2, rent_sek, utilities_included, balcony, garden, build_year, available_from, contract_type, first_seen_at, last_seen_at, removed_at |
| `listing_source` | listing_id, source, external_id, url, posted_at, raw_payload, last_seen_at, removed_at |
| `listing_image` | listing_id, url, position |
| `listing_status` | listing_id, household_id, status, changed_by, changed_at |
| `listing_note` | listing_id, author_id, body, created_at |
| `listing_rating` | listing_id, household_id, user_id, overall, light, layout, condition, kitchen_bath, noise, neighbourhood, outdoor, storage (each 1–5 or null), comment, updated_at. Each member reads only their own row; `listing_ratings()` adds the other's once the caller has rated. |
| `listing_score` | listing_id, user_id, score, breakdown (JSON), computed_at. 🟡 Not stored in v1: scores are computed on read. |
| `push_subscription` | user_id, endpoint, keys, created_at |
| `alert` | listing_id, user_id, sent_at, channel |
| `finance_profile` | user_id, household_id, employer, position, employment_type, employment_start, monthly_income, savings, current_housing, reference_info, pets, smoking. The household's introduction is `household.summary_intro`. |
| `share_link` | household_id, token, label, fields included, rent_sek, language, expires_at, revoked_at |
| `application_check` | household_id, user_id, item (id, employment_certificate, income_proof, references, credit_check, previous_landlord), ready, ready_on, note, updated_by, updated_at. Never the document itself. The household's default summary options are `household.summary_fields` and `summary_language`. |
| `share_link_view` | share_link_id, kind (page or PDF), viewed_at |
| `search_area` | household_id, name, center lat/lng, qasa_area, landlords, town_id (the radius is per user, in user preferences) |
| `town` | GeoNames id, name, municipality, county, lat/lng, population (shared by every household, read-only) |
| `place` | household_id, search_area_id (set for a default place), name, category, lat/lng, address, is_default, osm_id, hidden, created_by. 🟡 Default places belong to the household's area, so each household hides its own. |
| `commute_time` | listing_id, place_id, mode, minutes (null when there is no route), distance_m, computed_at |
| `message_template` | household_id, name, body_sv, body_en (at least one), created_by, updated_at |
| `reminder` | listing_id, user_id, kind (deadline, viewing, saved, removed), target_at, lead_hours, sent_at |
| `housing_queue` | household_id, user_id, landlord_id or name, url, joined_on, renew_every_months (null: never), last_renewed_on, note |
| `queue_reminder` | queue_id, user_id, due_on, lead_days (30, 7, 0, −7), sent_at |
| `scam_flag` | listing_id, reason, source (rule or user), created_by, created_at |
| `setup_export` | household_id, token, payload (JSON), created_at |
| `scrape_run` | source, started_at, finished_at, found, new, errors |

## 9. Technical approach

| Part | Choice | Status |
| --- | --- | --- |
| Frontend | SvelteKit with TypeScript, as a PWA, with i18n (sv, en) | ✅ Decided (chosen over Next.js) |
| Hosting | Vercel (`@sveltejs/adapter-vercel`) | ✅ Decided (chosen over Cloudflare) |
| Database and auth | Supabase (Postgres, Auth, row-level security per household, Storage) | ✅ Decided |
| Scheduled collection | An hourly scheduled job runs the source adapters. Vercel Cron on the Hobby plan runs at most once a day, so the hourly trigger is a free Supabase scheduled job (pg_cron + pg_net) calling a protected fetch endpoint on Vercel. Move to Vercel Pro cron (~$20/month) only if this gets awkward | ✅ Decided |
| Headless browsing (if a source needs it) | Playwright in a separate worker | Proposed (alternatives: Hosted scraping service) |
| Push | Web Push with VAPID keys from a server function | ✅ Decided |
| Maps and distance | OpenStreetMap tiles, geocoding via Nominatim or similar (cached) | Proposed (alternatives: Mapbox, Google Maps) |
| PDF summary | Server-side rendering to PDF with pdf-lib (standard fonts, no font files) | ✅ PDF and share link both decided; 🟡 rendering method |
| AI features | Vercel AI SDK (`ai`) with Anthropic's Claude (`@ai-sdk/anthropic`), called only from the server (`src/lib/server/ai.ts`) with a server-side key (`ANTHROPIC_API_KEY`). One schema-validated JSON answer per call, a small model (Claude Haiku 5.5) for per-listing reads and a larger one (Claude Opus 5.5) where judgement matters, 30-second timeout, at most 40 calls per hourly run, results saved per listing so nothing is re-read on every fetch or page view. Optional: without a key, or when a call fails, the app keeps its rule-based scoring and regex paste parsing, and the forms the AI would fill in (wishes from a description, 7.1) work by hand | 🟡 Default (issue #17) |

✅ Decided: hosting on Vercel, with the hourly fetch triggered by a free
Supabase scheduled job rather than Vercel Pro. Start free and pay only if it gets
awkward.

## 10. Privacy and security

- Every table is scoped to the household with row-level security; no data is public.
- Finance data is visible only to the household and to holders of an active share link, limited to the fields chosen.
- Share links use long random tokens, expire, and can be revoked. Views are logged.
- No personal identity numbers are stored.
- A member can delete their own account under Settings > Account (GDPR), and download their data there as a JSON file (art. 15 and 20; `public.export_my_data()`). The file holds the member's own rows (profile, preferences, own finances, devices without their keys, alerts, reminders, notifications, admin flag, landlord suggestions, invitations they sent) and the household's shared data (household settings, areas, listings with sources, images, status history, notes and hidden state, templates, share links without tokens and with view times). The other member appears only as "other member"; their finances, preferences, devices and email, share-link tokens, push endpoints and keys, raw scraper payloads and operational tables are never in it. Deleting scraped data once the search is over is on request.
- A public privacy notice (`/privacy`, GDPR art. 13) says who runs the installation, what is stored and why (contract basis), who sees it (household, chosen share-link fields, Supabase and Vercel in the EU, push services), cookies (sign-in and language only), how long data is kept, and the user's rights. 🟡 Default (built 2026-12-19): deletion (7.1) and export are self-service.
- AI features (spec 9) send only what the task needs to the AI provider (Anthropic): listing text and photos, the public text of a landlord's vacancy page that changed (7.4), and for application drafts (7.6) the message as it stands in the composer and only the finance fields the member ticked. Search in plain words on the feed (7.2) sends only the member's search text and today's date, never listing data. Ask your listings (7.17) also sends the member's question, the household's statuses and notes on the listings it looks up, and the members' display names (never emails or finances). Wishes from a description (7.1) send only the member's own text and today's date, never their saved settings, and keep nothing of the text. A landlord's reply (7.3) sends the text the member pastes and today's date, so it can hold the landlord's name and contact details; the field says so, personal identity numbers in it are taken out first, the member is asked to remove account numbers, and neither the text nor the answer is stored on the server, only what the member confirms; both stay in the member's own browser until they are done or sign out, for a week at most. The app stores no personal identity numbers or bank details, so it has none to send. Calls go from the server with the household's key, never from the browser. Anthropic's commercial API terms say API inputs and outputs are not used to train its models; check this when creating the key. 🟡 Default.
- ✅ Decided: the GitHub repository is **public**. Therefore:
  - Finance data and other personal data never go in the repository; they live only in Supabase, behind login and row-level security.
  - Secrets (Supabase keys, VAPID keys, API keys) live only in the hosting provider's environment settings, never in the repository.
  - Fixtures and examples use made-up data.

## 11. Milestones

1. **MVP:** login for two users and household, manual listing entry, one or two source adapters (Qasa, Simrishamns Bostäder), scoring with sliders, status and notes, Swedish/English UI.
2. **Alerts:** PWA install, web push on high scores, more source adapters, duplicate detection.
3. **Finances:** finance profiles, landlord summary page, share links, PDF.
4. **Apply faster:** message templates, reminders for saved listings, scam flagging.
5. **Map and reach:** map with commute times (walking, cycling, driving) and default places, other towns (search areas built early, see 7.10), setup sharing, source health view, digest, remaining adapters.
6. **Later:** public transport travel times (Skånetrafiken). Housing queue tracking (queue time, renewal reminders) is built early (7.14).

## 12. Open questions (all resolved for v1)

Each question raised while writing the spec, and its outcome. Numbering is kept stable.

1. ~~Which nearby villages count, and what is the maximum distance from central Simrishamn?~~ **Answered:** configurable radius, default 15 km from the center. See section 13.
2. ~~Hard maximum rent, and are utilities included when comparing rent?~~ **Answered:** configurable range, default 8,000–10,000; over-budget cutoff is a user setting (default 10% over, shown with a note); utilities are a user setting, added to rent by default when stated.
3. ~~Are second-hand, short-term or furnished contracts acceptable?~~ **🟡 Default:** all shown, labelled and filterable.
4. ~~Target move-in date or window?~~ **Answered:** a target date setting; listings available around it rank higher.
5. ~~Is the household registered in Simrishamns Bostäder's queue (and other local queues)?~~ **Built (7.14):** first a later phase; now each member tracks their queues, join dates and renewals in the app and is reminded before a renewal. Registering in a queue still happens on the landlord's site.
6. ~~Which local landlords should get adapters?~~ **⏭️ Later:** research per town when it is set up; first build Qasa and Simrishamns Bostäder.
7. ~~Does "newness" mean how fresh the listing is, how new the building is, or both?~~ **Answered:** condition described in the listing first, then construction or renovation year; missing year is neutral.
8. ~~Should some criteria be hard filters rather than only score factors?~~ **🟡 Default:** only rent (with the over-budget cutoff) and search radius are hard filters.
9. ~~Default alert threshold, quiet hours, and a fallback channel (email)?~~ **Answered:** threshold 70/100 per user; quiet hours 22:00–07:00 per user, held until morning. **🟡 Default:** no email fallback in v1.
10. ~~Should documents (payslips, employment certificate) be uploadable for the landlord summary?~~ **🟡 Default:** no, not in v1 (⏭️ Later).
11. ~~Automatic translation of listing text into English?~~ **Answered:** no; original text only.
12. ~~Final hosting choice: Vercel or Cloudflare?~~ **Answered:** Vercel, with SvelteKit + TypeScript and Supabase. See section 13.
13. ~~How often may each source be checked, given its terms of use?~~ **Answered:** hourly via a Supabase scheduled job. **🟡 Default:** lower per source if its terms require it, checked when each adapter is built.
14. ~~Message templates: copy-and-paste only, or send email from the app?~~ **🟡 Default:** copy, or open the user's email app; sending from the app is ⏭️ Later.
15. ~~Default reminder times for saved listings?~~ **🟡 Default:** 24 h and 2 h before closing (and before a booked viewing); 3 days in Saved when no date is known. Built 2026-12-19; see 7.7.
16. ~~Which places and travel modes for commute times?~~ **Answered:** own places plus default places per town; walking, cycling and driving at launch, public transport later. See section 13.
17. ~~Setup sharing: for other households inside this app (needs signup), or as a file for their own copy?~~ **🟡 Default:** file or link for their own copy. **✅ Decided (2026-12-19):** open sign-up is built (7.1), so other households can also join this app.

## 13. Decisions

| Date | Decision | Affects |
| --- | --- | --- |
| 2026-12-19 | Frontend is SvelteKit with TypeScript (chosen over Next.js). | §9 |
| 2026-12-19 | Supabase for auth and data. | §9, §10 |
| 2026-12-19 | Hosting on Vercel or Cloudflare; which one is still open. | §9, Q12 |
| 2026-12-19 | A scheduled job fetches listings; alerts use web push. | §5, §7.4, §9 |
| 2026-12-19 | Start with one or two big Swedish rental sites, add more sources later. | §5, §11 |
| 2026-12-19 | Scoring: each slider runs from "don't care" to "really important"; plain weighted sum, simplest version first. | §6 |
| 2026-12-19 | The repository stays public. Finance data never goes in the repo, only in Supabase behind login; secrets only in the hosting settings. | §10 |
| 2026-12-19 | Hosting on Vercel (chosen over Cloudflare). | §9, Q12 |
| 2026-12-19 | Check for new listings every hour. Hourly trigger (Vercel Pro cron or a free Supabase scheduled job) to be settled when building. | §5, §9, Q13 |
| 2026-12-19 | Push alert threshold is per user, default 70/100, adjustable. | §7.4, Q9 |
| 2026-12-19 | Landlord summary is both a downloadable PDF and a shareable link; the link expires after a set time (default 7 days) and can be revoked at any time. | §7.5 |
| 2026-12-19 | Suspected scam listings stay visible with a warning label; they are not hidden. | §7.9 |
| 2026-12-19 | Map: users add their own places, and each town gets default places (grocery stores, hospital, town center, bus station, etc.). Travel modes at launch: walking, cycling, driving. | §7.8, Q16 |
| 2026-12-19 | Public transport travel times (Skånetrafiken) come in a later phase, not at launch. | §7.8, §11 |
| 2026-12-19 | Hourly fetch is triggered by a free Supabase scheduled job, not Vercel Pro. Start free, pay only if it gets awkward. | §9, Q13 |
| 2026-12-19 | Application messages default to Swedish, changeable per listing. | §7.6 |
| 2026-12-19 | Users can save their own message templates (e.g. a short household intro) to pre-fill applications. | §7.6 |
| 2026-12-19 | Other towns are added one by one, each set up with default places and a check of listing coverage, starting with Simrishamn. | §7.10 |
| 2026-12-19 | Search radius is configurable, default 15 km from Simrishamn center. | §4, Q1 |
| 2026-12-19 | Rent range is configurable, default 8,000–10,000 SEK; listings up to ~10% over the max are shown with a note, not hidden. | §4, §6, Q2, Q8 |
| 2026-12-19 | Target move-in date setting; listings available around it rank higher. | §4, §6, Q4 |
| 2026-12-19 | Housing queue tracking (queue time, yearly renewal) is a later phase, not v1. | §5, §11, Q5 |
| 2026-12-19 | "Newness" = condition described in the listing first, then construction or renovation year; a missing year is neutral, not a penalty. | §6, Q7 |
| 2026-12-19 | Alert quiet hours per user, default 22:00–07:00; alerts are held until morning. | §7.4, Q9 |
| 2026-12-19 | Listing text is shown in the original language only; no automatic translation. | §7.12, Q11 |
| 2026-12-19 | Whether utilities count toward rent is a user setting; by default they are added when the listing states them. | §4, Q2 |
| 2026-12-19 | How far over the max rent a listing may be before it is hidden is a user setting, default 10% (shown with a note). | §4, §6, Q2, Q8 |
| 2026-12-19 | Spec finalized as v1.0: remaining questions given labelled defaults (🟡) or moved to later (⏭️). | §12 |
| 2026-12-19 | 🟡 The first two source adapters are Qasa and Simrishamns Bostäder's own site, not Boio (no Simrishamn listings there). | §5, §11, Q6 |
| 2026-12-19 | 🟡 Scores are computed on read from each user's weights, not stored, so sliders re-rank at once; the commute factor waits for places (7.8). Until search areas (7.10) exist, the center is Stortorget in Simrishamn. | §6, §8 |
| 2026-12-19 | Members can set their own password and sign in with it, next to the email link (the built-in email service allows only a few sign-in emails an hour). No shared password. | §7.1 |
| 2026-12-19 | 🟡 Search areas (7.10) built ahead of milestone 5: towns, centers, Qasa areas and local landlords are a household setting; each household gets only its own areas' listings, so several households can share one installation. | §7.10, §8 |
| 2026-12-19 | 🟡 Guided install and notification setup per device: a "This device" card in settings and a dismissible slip on the feed; the test notification goes to the device in hand. | §7.4 |
| 2026-12-19 | 🟡 Finances and the landlord summary (7.5) built ahead of milestone 3: finance profiles editable by both members, field groups chosen per summary, live share links (1–90 days, default 7) with logged views, server-rendered PDF, identity-number guard. | §7.5, §8, §9 |
| 2026-12-19 | 🟡 Application messages (7.6) built ahead of milestone 4: household templates with a Swedish and an English text, a composer on each listing (template, language, share link), copy or mailto, and saving the sent text as a note with an optional move to Applied. | §7.6, §8 |
| 2026-12-19 | 🟡 Local landlords are a catalog in the database managed by app admins; households pick from it per area and can suggest missing landlords. Landlords without an adapter are listed with a link, marked as not fetched. | §7.10 |
| 2026-12-19 | 🟡 MKB Fastighets AB (Malmö) gets an adapter. Any landlord in the catalog is now an accepted fetched source in the database, so later landlord adapters need no migration. | §5, §7.10 |
| 2026-12-19 | 🟡 Search areas are picked from a seeded list of Swedish towns (GeoNames, 1,000+ inhabitants, CC BY 4.0); the town fills in the center, suggests the Qasa area and the landlords in its municipality. Typing a place by hand still works. | §7.10, §8 |
| 2026-12-19 | 🟡 Adding a landlord without an adapter opens a public GitHub issue (landlord id, name, municipality and website only). A GitHub Action runs Claude on it: Claude checks robots.txt and the terms, stops with a comment if they forbid automated reading, and otherwise prepares the adapter on a branch for an admin to review and merge. | §5, §7.10 |
| 2026-12-19 | 🟡 No open vacancy API exists for Swedish landlords; Boio aggregates many of them and is checked first. Small landlords that list vacancies as plain text get a vacancy page in the catalog, read hourly as text (one request), each paragraph with a rent and a size or number of rooms becoming a listing. Their robots.txt and terms are checked before an admin turns it on. | §5, §7.10 |
| 2026-12-19 | ✅ Open sign-up: anyone can create an account by email and their own household; invitations still add the second member. A public privacy notice names who runs the installation (`PUBLIC_PRIVACY_CONTACT`). | §2, §7.1, §7.10, §7.11, §10, Q17 |
| 2026-12-19 | 🟡 The landlord catalog is seeded from Boio's public landlord directory (boio.se/hyra/hyresvard, allowed by its robots.txt): name, website and every municipality Boio lists homes in. Their homes already arrive through the Boio source, so they are marked "fetched via Boio", need no adapter and open no GitHub issue. A search area lists them by name instead of as checkboxes. | §5, §7.10 |
| 2026-12-19 | 🟡 Reminders (7.7) built: 24 h and 2 h before the end of the last application day and before a booked viewing, after 3 days in Saved with no last day, and once when the source removes a saved or applied listing. Reminders in quiet hours move to an hour before they begin. Each member changes the hours and days in settings. | §7.7, §8, Q15 |
| 2026-12-19 | 🟡 Monthly cost per listing and rent-to-income check built (issues #56, #57): estimates are household settings, what a rent includes is read from the listing text with a default per type of home, and the check compares the rent with the combined income at a household multiple (default 3×) without showing the income. Commuting costs wait for 7.8. | §7.2, §7.5, §8 |
| 2026-12-19 | 🟡 Move-in cost per listing built: first month's rent and stated fees, the deposit read from the listing text or the household's usual number of rents (default none), moving help (default 5,000 SEK) and other one-time costs, as household settings next to the monthly estimates. | §7.5, §8 |
| 2026-12-19 | 🟡 A new, changed or removed search area is fetched at once for that household (the app calls a fetch endpoint when the areas changed since the last fetch), so the feed follows the change within a minute instead of at the next hourly run. | §7.10 |
| 2026-12-19 | 🟡 Map view built as a layout of the feed (issue #88, first part of 7.8): MapLibre GL JS on OpenFreeMap vector tiles (no key, no account), pins coloured by the feed's own scores and strong-match threshold, search areas and radius drawn, selected listing in a bottom sheet (phone) or right column (desktop). No new data: listings and area centers were already loaded. Places and travel times (#50) build on it. | §7.2, §7.8 |
| 2026-12-19 | 🟡 Side-by-side compare of two or three saved listings, picked in the Saved view, from data the app already has (no new tables). | §7.3 |
| 2026-12-19 | 🟡 HKM (Simrishamn) gets an adapter, built from a landlord-adapter issue; it reads its public vacancy pages, which robots.txt allows. | §5, §7.10 |
| 2026-12-19 | 🟡 Members can remove the other member or leave the household; the person who goes gets no household (and creates a new one, as after sign-up), their finance details are deleted, the household keeps its listings and notes. The last member leaves by deleting the household, after an explicit confirmation. | §7.1 |
| 2026-12-19 | 🟡 The app is regrouped by the job being done instead of by who owns the data: a Search tab (own wishes, shared areas, landlords), Costs and message templates under Finances (with incomes, and the summary for landlords), and the household (members, invitations, leaving) a section of Settings next to Notifications, Device and Account. Old `/household/...` addresses redirect. No data changes. | §7.1, §7.2, §7.5, §7.6, §7.10 |
| 2026-12-19 | 🟡 A member can delete their own account (self-service, GDPR): they leave the household, then the account and their personal data are deleted; the last member's household goes too, after an explicit confirmation. Export stays on request. | §7.1, §10 |
| 2026-12-19 | 🟡 Members can change their sign-in email under Settings > Account, confirmed by links to both the current and the new address. | §7.1 |
| 2026-12-19 | 🟡 Alerts and reminders that reach a device are kept in an in-app notification list with unread state, reached from the header, for 90 days. | §7.4, §7.7 |
| 2026-12-19 | 🟡 Members without push also get alerts and reminders in the in-app list, from account creation (at most three days back), saved at once even in quiet hours; push is still sent to members who have it. | §7.4, §7.7 |
| 2026-12-19 | 🟡 A member can download their own data (GDPR art. 15 and 20) under Settings > Account as `flyttapp-<date>.json`, built by the database function `export_my_data()`: own rows plus the household's shared data; the other member's private data, tokens and push credentials stay out, and authorship shows as "you" or "other member". | §7.1, §10 |
| 2026-12-19 | 🟡 A changed search area fetches only keys the hourly run has not fetched in the last 75 minutes and reuses the rest (`source_fetch`); the listings it brings in are kept quiet (`listing.alerts_skipped`) so a new area's backlog does not alert (issue #53). | §5, §7.4, §7.10 |
| 2026-12-19 | 🟡 Places and travel times built (issue #50, rest of 7.8 except scoring): own places by address (OpenRouteService geocoder) or coordinates, default places per search area from OpenStreetMap (Overpass) that a household can hide, and walking, cycling and driving times per listing and place from OpenRouteService's matrix, cached in `commute_time` and cleared when a listing or place moves. Default places belong to the household's area (not shared between households), so hiding one is per household. The free OpenRouteService key is a server setting (`ORS_API_KEY`); public transport and commute scoring wait. | §7.8, §8 |
| 2026-12-19 | 🟡 Commute time scores next to distance to center (issue #99), with its own slider (default 0). Per member: travel mode, target and maximum minutes (defaults cycling, 15, 45) and which places count (default all own places), averaged over the places. The hourly run computes travel times before alerts so alerts include it. | §6, §7.8, §8 |
| 2026-12-19 | 🟡 Housing queues built early (issue #97, previously ⏭️ Later): per-member queues with join date and renewal interval, reminders 30 and 7 days before the renewal date, on the day and 7 days after, in the hourly run. The app never computes queue points or positions. | §5, §7.14, §8, §11, Q5 |
| 2026-12-20 | 🟡 People are told when someone is removed or leaves (issue #85): the person who goes sees a neutral note on the create-household page (removed, left, or household deleted; the household's name, not who removed them), and the member who stays gets an in-app notification when the other member leaves. Email to the removed person stays ⏭️ Later. | §7.1, §7.4 |
| 2026-12-20 | 🟡 AI features use the Vercel AI SDK with Anthropic's Claude (issue #17): Claude Haiku 5.5 for per-listing reads, Claude Opus 5.5 for heavier tasks, one structured call per task, a cap of 40 calls per hourly run, and AI stays optional so the app works unchanged without `ANTHROPIC_API_KEY`. Only listing text, photos and chosen finance fields are sent; never identity numbers or bank details. | §9, §10 |
| 2026-12-20 | 🟡 Household rating after a viewing (issue #96, new 7.15): each member rates 1–5 overall and on eight fixed aspects, blind until both have rated (enforced in the database), agreement means a difference of at most 1. Shown on the listing page, the Saved view and the compare page; never part of the score. The viewing checklist with photos and the rating reminder wait. | §7.3, §7.15, §8 |
| 2026-12-20 | 🟡 Ready to apply built (issue #98): a per-member checklist of the documents landlords ask for, tracked as ready with a date and note but never stored (stale after 3 months for an employment certificate or proof of income); the household's saved default summary options; a one-tap application PDF from each listing with its rent and address; and a `documents` field group listing what is sent separately. | §7.5, §8 |
| 2026-12-20 | 🟡 Stångåstaden (Linköping) gets an adapter: it reads the public widget answer its vacancy page loads, which robots.txt allows and no terms restrict. Willhem was checked too: its vacancies are HomeQ ads shown on its own site, so it is not built for now; HomeQ stays uncollected (its terms forbid it; its API keys are for landlords). | §5 |
| 2026-12-20 | 🟡 A vacancy page's text outside the homes read from it (without dates and times) is hashed at each hourly read; when it changes and the read brought no new listing, members of households following the landlord are told once, at most once in 20 hours per landlord, with a link to the page; admins see the changes (issue #51). | §5, §7.4, §7.10 |
| 2026-12-20 | 🟡 First-run setup wizard after sign-up: household and town required, wishes, invitation and device skippable; invited members get a short version (name, wishes, device); incomes stay out of it. `profile.onboarded_at` marks it done. | §7.1 |
| 2026-12-20 | 🟡 The town list holds every populated place in Sweden from GeoNames' Sweden export (about 27,800), not only places with 1,000 or more inhabitants, so a small village can be picked as a search area. Existing towns keep their ids. | §7.10 |
| 2026-12-20 | 🟡 A changelog (`CHANGELOG.md`, one Swedish entry per feature, written in its pull request) shown under Settings > What's new, with an unseen mark per device; modelled on the owner's other projects. | §7.16 |
| 2026-12-20 | 🟡 AI summary per listing (issue #55): one plain sentence and up to five things to ask the landlord about, with quotes, from the listing text only, by Claude Haiku 5.5, in Swedish and English at once, saved per listing and remade only when the text changes; made in the hourly run (within the 40-call cap) or when a listing's page is opened without one. | §7.2, §9, §10 |
| 2026-12-21 | 🟡 Daily digest (issue #54): per member, off by default, digest only or digest plus alerts; at a chosen time (default 08:00, after quiet hours if inside them); the count of new listings since the last digest and the best three by the member's score, opening the feed with them marked; nothing on a day without new listings; sent by the hourly run, one per member and day. | §7.4 |
| 2026-12-21 | 🟡 Ask your listings (issue #23): a chat page under Bostäder that answers questions about the household's own listings, statuses and notes through read-only tools that query as the member (RLS), links every listing it names, answers in the member's language, stores nothing, and uses the small model with a step and token cap. | §7.17, §10 |
| 2026-12-21 | 🟡 Wishes from a description (issue #158): in the wizard's wishes step and under Search > Wishes, the small model maps the member's own words onto the wishes form and the slider weights; the member sees what is filled in and what could not be used before anything is saved; only the text and today's date are sent; hidden without AI. | §6, §7.1, §7.13, §9, §10 |
| 2026-12-21 | 🟡 A changed vacancy page is described in one AI sentence (issue #160): the page's text outside its homes is kept with the hash; the blocks added and removed go to Claude Haiku 5.5 once per change, within the hourly run's AI call cap; the notice and an in-app page show the sentence, marked as AI, and fall back to the earlier text without it. | §5, §7.4, §7.10, §9, §10 |
| 2026-12-21 | 🟡 Search in plain words on the feed (issue #155): the small model reads the member's text once into the feed's filters (type, rooms, rent, size, place, balcony, garden, furnished, contract, move-in, words in the text, order), kept in the address and shown as removable chips; only the text and today's date are sent; rules read the text when AI is off or fails. | §7.2, §9, §10 |
| 2026-12-21 | 🟡 AI application drafts (issue #22): "Write with AI" in the message composer rewrites the message into a personal application from the listing and only the finance fields the member ticks (starting from the saved summary defaults), by Claude Opus 5.5, nothing saved; the privacy notice now says what the AI features send to Anthropic. | §7.6, §10 |
| 2026-12-21 | 🟡 The message composer remembers each member's last template and language (`user_preferences`), folds the choices into one line, swaps links in place, warns about expiring links, opens the source only after a successful copy and stamps a saved message as sent. | §7.6 |
| 2026-12-21 | 🟡 New listings in the feed: new means first seen since this device's previous visit, but never less than the last 24 hours; a chip shows only new listings and one order choice (best or newest; cheapest or largest only when a search asks) is shared with the search; score stays the default order. Every feed action (save, hide, hide many, clear all) has an undo. The feed's controls take one row of tabs and one of chips, with weights and filters in a sheet over the list. | §7.2 |
| 2026-12-21 | 🟡 Sharing to the app: the installed PWA is a share target on Android and a bookmarklet works on a computer, both opening the manual entry form filled in from one post the member chose; still manual, no reading of Facebook by the app. A link the household already has warns before saving, with Save anyway. | §5 |
| 2026-12-21 | 🟡 The landlord's reply (issue #159): a pasted email or text message is read once by the small model into a status, viewing time, last application day and documents, each with its quote and confirmed one by one; the text is not stored by the app, only kept on the member's device until they are done; a reply never moves the status back; a confirmed last day is kept over the source's; the privacy notice says the reply, with the landlord's name and contact details, goes to Anthropic. | §7.3, §7.5, §7.7, §9, §10 |
