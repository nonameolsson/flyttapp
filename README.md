# Flyttapp

A web app that helps a household find a rental home and keep track of the move.

See [docs/SPEC.md](docs/SPEC.md) for the product specification.

## Stack

SvelteKit with TypeScript (installable PWA, Swedish and English UI), Supabase for the database and sign-in, hosted on Vercel.

## Getting started

Needs Node.js 22.17 or later.

```sh
npm install
npx supabase start     # local Supabase, needs Docker
cp .env.example .env   # add the URL and keys it printed
npm run dev
```

[docs/local-development.md](docs/local-development.md) explains where every value in `.env` comes from, and how to point the app at the production project instead. Setting up a hosted Supabase project is described in [supabase/README.md](supabase/README.md).

## Using it for another town

Towns are a setting, not code (spec section 7.10). On the **Household** page, add a search area: the town's name, its center (right-click the spot in Google Maps and copy the coordinates), whether to search Qasa (the area id is suggested from the name, for example `se/ystad`) and which local landlords to include. Listings for it arrive with the next hourly fetch.

- **Another household in this installation:** invite its first person from the Supabase dashboard (**Authentication > Users > Invite user**). They create their own household and add their own areas; each household only sees listings from its own areas.
- **Your own installation:** fork the repository and follow [supabase/README.md](supabase/README.md).
- **A local landlord that is not listed:** it needs an adapter. Add one in `src/lib/server/sources/` (see `simrishamns-bostader.ts`), register it in `src/lib/server/sources/index.ts` and `src/lib/landlords.ts`, add its name to the allowed sources in a new migration (`listing_source.source` and `ingest_listings()`), and give it a label in `messages/`. Check the site's terms and robots.txt first.

## Scripts

| Command           | What it does                                                       |
| ----------------- | ------------------------------------------------------------------ |
| `npm run dev`     | Start the dev server on http://localhost:5173                      |
| `npm run build`   | Build for Vercel                                                   |
| `npm run check`   | Type-check                                                         |
| `npm run lint`    | Check formatting (Prettier) and lint (ESLint)                      |
| `npm run format`  | Format all files                                                   |
| `npm test`        | Unit tests (Vitest)                                                |
| `npm run test:db` | Apply the migrations to a throwaway Postgres and run the SQL tests |
