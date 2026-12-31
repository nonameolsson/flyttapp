# Building a landlord adapter

A landlord adapter reads one landlord's vacancies from its website and maps
them into the common listing model (spec sections 5 and 8). This guide is
written for whoever builds one: a person, or Claude working from a
`landlord-adapter` issue (see "How the automation works" at the end).

Follow the steps in order. **Step 1 can end the work**, and that is a fine
outcome: the landlord then stays "link only" in the app, and households check
its website themselves.

## 1. Check that the landlord allows it

Read, and quote in the pull request or in your comment on the issue:

1. **robots.txt** at the site's root. The paths the adapter would read must
   not be disallowed for `*` (or for a Flyttapp-like user agent).
2. **Terms of use** ("användarvillkor", "villkor", "integritetspolicy",
   "om webbplatsen", the footer). Look for words like "automatisk",
   "skrapa", "scraping", "robot", "crawl", "insamling".
3. **Where the vacancies are.** They must be readable without logging in,
   without a paid queue membership and without solving a CAPTCHA.

4. **Boio.** Many landlords connect their vacancies to Boio, which the app
   already reads for every search area by town. Open
   `https://boio.se/hyra/<town>` for the landlord's town (lowercase, å/ä
   become a, ö becomes o, spaces become hyphens) and read the sentence at
   the top, which names the landlords Boio carries there. If this landlord
   is one of them, or has a page under `https://boio.se/hyra/hyresvard/`,
   the app already gets its homes: **stop** and say "covered via Boio",
   with the link and the number of homes Boio shows. An admin then sets
   the landlord's Boio page in the catalog (`landlord.boio_slug`). Most
   Boio landlords are seeded into the catalog with it already
   (`scripts/landlords/build-seed.mjs`), so they never open an issue.

**Stop** (write no code, push nothing) when any of these holds:

- robots.txt disallows the vacancy pages or the data they load;
- the terms forbid automated collection or copying of the listings (HomeQ is
  an example: its terms forbid scraping, so the app does not fetch it);
- the vacancies need a login, a paid membership or a CAPTCHA;
- the vacancies are only on a shared platform the app already reads or that
  forbids it (for example the landlord only lists on Qasa, Boio or HomeQ):
  say which, since Qasa and Boio already cover it;
- the site cannot be reached, or you cannot find the vacancies at all.

When you stop, explain what you found, with links, so the admin can decide.

**Plain text pages need no adapter.** If the landlord lists its vacancies
as a few paragraphs of text (one per home, with rent and size or rooms), an
admin can store that page as the landlord's "vacancy page" on
`/admin/landlords`; the app then reads it every hour
(`src/lib/server/sources/vacancy-page.ts`). Stop and say so, with the page's
address, instead of writing code.

Prefer, in this order: an official API or feed (JSON, RSS, XML), the JSON a
vacancy page loads, JSON-LD in the page, and only then the HTML itself.

## 2. Build the adapter

Copy the pattern of an existing landlord adapter:
`src/lib/server/sources/mkb-fastighet.ts` (one server-rendered HTML page) or
`src/lib/server/sources/stangastaden.ts` (JSON that the page loads).
If the vacancies come from `/rentalobject/Listapartment/published` on the
landlord's site, it needs only a few lines in `rental-object-landlords.ts`.
The landlord's id from the issue (for example `exempelbostader_ab`) is the
adapter's `name` everywhere below.

- **`src/lib/server/sources/<kebab-name>.ts`**: a doc comment that says what
  is read, how many requests a run sends and what robots.txt and the terms
  say (with the date you checked). Export the parser and the mapper as pure
  functions, then the `SourceAdapter`:
  - `name`: the landlord id;
  - `keyFor: landlordKey('<id>')`, so it runs only for areas that turned the
    landlord on;
  - `fetchListings`: send few requests (ideally one per run; never more than
    about ten), always with `USER_AGENT` from `./types.ts`; throw on a non-OK
    answer, throw `SourceBusy` on HTTP 429, and throw when the page shows no
    vacancies in a way that suggests the layout changed (but return `[]`
    when the site says there are none).
  - Map every field you can into `NormalizedListing`; leave the rest `null`.
    `contract_type` is `first_hand` for a landlord's own homes. `area` is the
    town. Keep at most three images. Keep the source's own record in `raw`.
- **`src/lib/server/sources/<kebab-name>.spec.ts`**: tests with a small
  **made-up** sample in the site's shape (made-up streets and numbers, no
  real names, phone numbers or emails): parsing, mapping, `keyFor`, an empty
  result, a changed layout and an HTTP error. See `mkb-fastighet.spec.ts`.
- **`src/lib/server/sources/index.ts`**: add the adapter to `ADAPTERS`
  (before `boio`).
- **`src/lib/landlords.ts`**: add the id to `LANDLORD_ADAPTERS`.
- **`src/lib/supabase/database.types.ts`**: add the id to
  `FetchedSourceName`.
- **`src/lib/listings/labels.ts`** and **`src/lib/listings/feed.ts`**
  (`SOURCES`): add the id.
- **`src/lib/visitor.ts`** (`LANDLORD_PLACES`): add where it lets homes, for
  its sign on the public page.
- **`messages/sv.json`** and **`messages/en.json`**: add
  `source_<id>` with the landlord's short name, next to
  `source_mkb_fastighets_ab`.
- **`docs/SPEC.md`**: a row in the section 5 table (what is read, what the
  terms say, limits). Leave its status line and section 13 alone.
- **`docs/decisions/`**: a new file with the decision (see its `README.md`).

**No migration is needed**: the database accepts any landlord in the catalog
as a source. If you still find you need one, say so loudly: the pull request
must then start with `⚠️ Migration: <file>`. Staging and releases apply
it themselves (see `docs/deployments.md`).

## 3. Check it

Check that the parser reads every vacancy: on the real site, by hand (one or two
requests; do not loop), or in `landlord-evidence/` when Nightjar builds it.
Then run:

```sh
npm test
npm run check
npm run lint   # npm run format fixes formatting
```

All three must pass. Do not add dependencies.

## 4. Hand it over

Commit on the branch you were given, in English (Nightjar commits by itself),
and describe in the pull request, or in your summary to Nightjar:

- what the adapter reads and how many requests a run sends;
- what robots.txt and the terms say, with links;
- how many vacancies the check found and which fields are missing;
- known limits (for example: no application deadline on the list page).

The repository is public: no personal data, no secrets, no household details.

## How the automation works

1. An admin adds a landlord on `/admin/landlords` (or adds a household's
   suggestion) that has no adapter. If `GITHUB_ISSUES_TOKEN` is set in
   Vercel, the app opens an issue titled `Landlord adapter: <name> (<id>)`,
   holding only the landlord's id, name, municipality and website. It has the
   label `landlord-adapter`, and is given to
   [Nightjar](https://github.com/nonameolsson/nightjar) at once: the label
   `factory-go` (the admin's tap is the Go) and the repository's owner as
   assignee. Each landlord gets at most one issue; the "Ask Claude for an
   adapter" button on a link-only landlord opens it later.
2. `nightjar --watch` on the owner's Mac takes the issue. While the Mac sleeps
   or Nightjar is not running, the issue waits.
3. Nightjar's agent has no network, so the site is read before it starts.
   `setup` in `factory.json` runs `scripts/landlords/evidence.mjs`, which does
   nothing except on an adapter issue's branch. It obeys robots.txt and saves
   robots.txt, the start page, the pages about vacancies and terms, the data
   those pages load by script (in Chrome, when the Mac has it) and Boio's page
   for the town in `landlord-evidence/`, with a `README.md` that lists them.
   Git ignores the folder.
4. The agent follows this guide with those files (the Workflow
   `landlord-adapter` in `factory.json`). Where step 1 says stop, or something
   is missing, it builds nothing: the issue gets a comment that says what it
   found and the label `needs-info`. Otherwise Nightjar runs the checks and
   opens a draft pull request.
5. The admin reviews and merges. The adapter fetches from the next hourly run.

**When the agent stopped:** close the issue if the landlord stays link only.
If it needs another page, add a line to the list in the issue,
`- **Also read:** https://...`, delete `landlord-evidence/` in the issue's
worktree (the site is then read again), remove `needs-info` and add
`factory-go`.

**To run it again** after the landlord changed its site, open a new issue with
the same text, a line about what changed, `factory-go` and yourself as
assignee.

To see what the script reads from a site, without an issue:

```sh
node --experimental-strip-types scripts/landlords/evidence.mjs https://landlord.example Town
```

Some small landlords' sites answer cloud servers (such as Vercel) with an
error while they work fine at home, and Nightjar reads them from home. So
after the merge, check on staging, under Admin > Hämtning, that the source
gets an answer. If it does not, the landlord stays "link only".
