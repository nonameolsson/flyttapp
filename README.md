# Flyttapp

A web app that helps a household find a rental home and keep track of the move.

See [docs/SPEC.md](docs/SPEC.md) for the product specification.

## Stack

SvelteKit with TypeScript (installable PWA, Swedish and English UI), Supabase for the database and sign-in, hosted on Vercel.

## Getting started

Needs Node.js 22.17 or later.

```sh
npm install
cp .env.example .env   # add your Supabase URL and keys
npm run dev
```

Setting up Supabase, locally or hosted, is described in [supabase/README.md](supabase/README.md).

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
