# Writing a changelog entry

`CHANGELOG.md` at the repo root says what Flyttapp gained. The household reads
it in the app under Inställningar > Nyheter (spec 7.16), so it names what a
member can now do or see, never a commit list. `src/lib/changelog/entries.ts`
is its one reader.

## When an entry is due

A pull request that lands a feature carries its own entry in its diff. Write
it before the pull request is marked ready: it is merged with GitHub's merge
button, and an entry left for later is never written.

Write one when the pull request changes what a member can do or see: a page, a
button, a setting, a source of listings, a notification, or a fix to something
that behaved wrongly.

Write none for a refactor, a docs or spec pass, a test or CI change, an admin
page only admins see, a migration on its own, or a fix nobody could notice.
Say so with a line in the pull request's body:

```text
Changelog: none, <why>
```

The reason goes after the comma, for example `Changelog: none, a CI change`.

## The check

- `src/lib/changelog/changelog.spec.ts` (part of `npm test`) reads the real
  `CHANGELOG.md` and fails on an entry out of form, naming its line.
- The `Changelog` workflow (`.github/workflows/changelog.yml`, running
  `scripts/ci/changelog-check.sh`) fails a pull request that changes `src/` or
  `messages/` (tests aside) without changing `CHANGELOG.md`, unless its body
  has the `Changelog: none, <why>` line. It skips drafts, runs when one is
  marked ready, and runs again when the body is edited.

Two open pull requests that each add an entry at the top merge cleanly:
`.gitattributes` merges `CHANGELOG.md` as a union.

## The form

Add the entry at the top, above every other entry, under the file's intro:

```markdown
## 2026-12-20 — Added — Bostadsköer med påminnelser

Skriv upp vilka bostadsköer du står i under Sökning > Köer, och få en påminnelse innan en kö måste förnyas.

Sidan visar hur länge du har stått i varje kö och när den ska förnyas härnäst. Appen räknar aldrig köpoäng.

Spec: 7.14. PR: #101.
```

- **The heading** is `## <YYYY-MM-DD> — <Added|Improved|Fixed> — <name>`, with
  em dashes (`—`) and a space each side. The date is the day the pull request
  is marked ready (move it to the merge day if that differs). The kind stays
  in English: the app shows it as Nytt, Förbättrat or Rättat.
- **The name** is the feature's own, in a few Swedish words. With the date it
  is the entry's address on the page (`#2026-12-20-bostadskoer-med-paminnelser`),
  so never rename an entry once it is merged. Two entries may not share an
  address.
- **The lead** is one sentence of at most 25 words: what a member can now do.
  The page shows it in bold under the name.
- **Then up to five sentences**, in one or more paragraphs: where they find it
  and what changes for them. No list, table, code, quote, image or `###`
  heading. A small change can be the lead alone.
- **The pointer line** is optional and comes last: `Spec: 7.14.`, `PR: #101.`,
  `Page: /search/queues.`, or several in that order. The page does not show it.
  A new pull request does not know its number when the entry is written: add
  `PR: #N.` once it is open, or leave it out. `Page:` gives the entry a link to
  the page where the feature is found; leave it out when no single page fits.
  The pages it can name are `CHANGE_PAGES` in `src/lib/changelog/entries.ts`
  (their names are in `pages.ts`).
- Newest first. Entries of the same day keep the file's order.

## Write it plain, in Swedish

The app's base language is Swedish, and the entries are shown as written, in
both languages. Write them in Swedish, to "du" (or "ni" for the household),
in the present tense:

- Short sentences, one idea each, in everyday words and the app's own names
  for its tabs and pages (Bostäder, Sökning > Områden, Ekonomi > Underlag,
  Inställningar > Konto).
- Say what a member can do, not how the code does it. Name no file, function,
  table or adapter.
- Leave out the issue's history and the design discussion.
- Never name the household's members or anything personal: the repository is
  public.

## Picking the kind

Ask what a member meets, not how big the change was.

- **Added**: a member can do a thing they could not before. A new page, button,
  setting, notification or listing source.
- **Improved**: a thing they already do works or reads differently. A page
  redrawn, a step that says more, something faster.
- **Fixed**: a thing that behaved wrongly no longer does. Name what was wrong.

When an entry is two of these, take the one a member would notice first.

## The New mark

The (app) layout gets the entries' addresses from `+layout.server.ts`. The
newest address a member has seen is kept on their account
(`profile.changelog_seen`, `src/lib/changelog/seen.svelte.ts`,
`/api/changelog-seen`); entries above it put a dot on the Inställningar tab and
a count on Nyheter until the page is opened on any of the member's devices. A
member who has never opened the page starts from the newest entry, so a first
visit marks nothing. On the page itself the unread entries come first and in
full, and keep their stamp for as long as the app is open.
