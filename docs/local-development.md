# Running Flyttapp locally

This guide gets the app running on your own computer and explains where every
value in `.env` comes from. Never commit `.env`: the repository is public.
`.gitignore` already keeps `.env` and `.env.*` out of git.

## Pick a database

The app needs a Supabase project. You have two choices:

| | Local Supabase (recommended) | The production project |
| --- | --- | --- |
| Data | Empty, yours to break | The household's real listings, notes and finances |
| Needs | Docker (Docker Desktop, OrbStack or Colima) | Only the keys |
| Sign-in emails | Caught by Mailpit, nothing is sent | Real emails, Supabase's hourly limit applies |
| Schema | Every migration in the repository, including unmerged ones | Only what has been pushed |

Use the local stack for day-to-day work. Point at production only to look at
real data, and remember that everything you do there is real: a status you
change or a listing you hide changes for the whole household.

## Option A: local Supabase (recommended)

Needs Node.js 22.17 or later and a running Docker.

```sh
npm install
npx supabase start          # first run downloads the images; prints URLs and keys
npx supabase status         # prints them again at any time
cp .env.example .env
```

Fill in `.env` from what `supabase status` prints:

| `.env` variable | From `supabase status` |
| --- | --- |
| `PUBLIC_SUPABASE_URL` | Project URL / `API_URL` (`http://127.0.0.1:54321`, already in `.env.example`) |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_...`) |
| `SUPABASE_SECRET_KEY` | Secret key (`sb_secret_...`) |

The local keys are the same fixed development keys on every machine, so they
are not secret, but keep them in `.env` anyway. Then:

```sh
npm run dev                 # http://localhost:5173
```

Create an account on http://localhost:5173/signup and open the email in
Mailpit (http://localhost:54324). Studio, the local dashboard, is at
http://localhost:54323. To make yourself an admin (for `/admin`), run this in
Studio's SQL editor with your own address:

```sql
insert into public.app_admin (user_id)
  select id from public.profile where email = 'you@example.com';
```

Or set `FIRST_ADMIN_EMAIL` in `.env` to your address: while the database has
no admin, that account becomes one when it signs in. Only the first admin
needs either. After that, admins add and remove each other under Admin >
Administratörer.

The local database starts without listings. To fetch real ones, set
`FETCH_SECRET` (see below), add a search area under Household, and call the
endpoint by hand. It contacts the listing sites, so do it once, not in a loop:

```sh
curl -X POST http://localhost:5173/api/fetch-listings \
  -H "Authorization: Bearer $(grep '^FETCH_SECRET=' .env | cut -d= -f2-)"
```

`npx supabase stop` stops the stack and keeps its data;
`npx supabase db reset` starts it over from the migrations.

## Option B: the production project

```sh
npm install
cp .env.example .env
```

Copy the values from the Supabase dashboard, **Project Settings > API keys**
(project `acwtqhldbdpinlvpqhfh`), or with the CLI:

```sh
npx supabase login
npx supabase projects api-keys --project-ref acwtqhldbdpinlvpqhfh
```

| `.env` variable | Where |
| --- | --- |
| `PUBLIC_SUPABASE_URL` | `https://acwtqhldbdpinlvpqhfh.supabase.co` |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The publishable key (`sb_publishable_...`) |
| `SUPABASE_SECRET_KEY` | A secret key (`sb_secret_...`). Better: create a separate one named `local-dev` under **API keys > Secret keys**, so you can revoke it alone. Leave it empty if you only want to browse: then inviting a member, fetching listings, test pushes and some admin pages fail. |

Sign-in links point back to the address that asked for them. For a link to
open `http://localhost:5173`, add `http://localhost:5173/auth/confirm` under
**Authentication > URL Configuration > Redirect URLs** (once). Without it,
Supabase sends you to the live site instead. Once you have set a password
under Settings, you can sign in with it and skip the email.

### Why not `vercel env pull`?

`vercel link` followed by `vercel env pull .env` is the usual way to copy a
Vercel project's variables, but it does not help here. Every Supabase key,
`FETCH_SECRET`, `VAPID_PRIVATE_KEY` and `GITHUB_ISSUES_TOKEN` is stored in
Vercel as a **Sensitive** variable, and Vercel never hands those back: they
come out empty. None of them is set for the Development environment either,
which is what `vercel env pull` reads by default. Only
`PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` would come through, with
`--environment=production`. Take the Supabase values from Supabase instead.

## Every variable

All are optional for the build; the app turns a feature off when its variable
is empty. `src/env.ts` declares them.

| Variable | Needed for | Local value |
| --- | --- | --- |
| `PUBLIC_SUPABASE_URL` | Everything | See above |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Everything | See above |
| `SUPABASE_SECRET_KEY` | Inviting a member, fetching listings, alerts, test pushes, admin pages | See above. Server only, never in browser code. |
| `PUBLIC_PRIVACY_CONTACT` | The contact line on `/privacy` | Anything, e.g. `Test Person, privacy@example.com`, or empty |
| `PUBLIC_IOS_SHORTCUT_URL` | The install link for the iPhone shortcut on the entry form ([ios-shortcut.md](ios-shortcut.md)) | Empty: the form shows how to make it by hand |
| `FETCH_SECRET` | Calling `/api/fetch-listings` | Make your own: `openssl rand -hex 32`. Don't reuse production's. |
| `PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Push alerts | Empty to turn push off, or your own pair: `npx web-push generate-vapid-keys`. Don't reuse production's: its private key is Sensitive in Vercel, and a local pair keeps test pushes away from the household's phones. |
| `VAPID_SUBJECT` | Push alerts (optional) | Empty; defaults to the app URL |
| `FIRST_ADMIN_EMAIL` | Becoming the first admin without SQL | Your own address, or empty. Does nothing once the database has an admin. |
| `GITHUB_ISSUES_TOKEN` | Opening adapter issues from `/admin/landlords` | Empty. With a token, a landlord you add locally opens a real issue on GitHub. |
| `OVERPASS_URL` | The OpenStreetMap server for default places (spec 7.8) and what is around each home (spec 7.18) | Empty: the public overpass.private.coffee, then ovp.dresel.systems, then overpass-api.de, each if the one before fails. |
| `ORS_API_KEY` | Address lookup for places and travel times (spec 7.8) | Empty: places are added with coordinates and get no travel times. Or a free key of your own from openrouteservice.org (its daily quota is shared by everything using the key). |
| `RESROBOT_API_KEY` | Bus and train times to own places (spec 7.8) | Empty: those times are not shown. Or a free ResRobot v2.1 key of your own from trafiklab.se (its monthly quota is shared by everything using the key). |
| `ANTHROPIC_API_KEY` | The AI features (spec 9): reading listings, smarter paste, application drafts | Empty: AI is off and the app works as before. Tests use a mock model and never need a key. Or a key of your own from console.anthropic.com (calls are billed to it). |
| `SONIOX_API_KEY` | Voice mode's speech to text; so far the test page under Admin > AI | Empty: the test page says so and cannot listen. Or a key of your own from console.soniox.com, from a project in the EU region (listening is billed to it). |

Push notifications need a secure origin. `http://localhost` counts as one in
desktop browsers, so you can test them on your computer, but not on a phone
that opens your computer's IP address.

## Checks before a pull request

```sh
npm run check   # types
npm run lint    # formatting and ESLint
npm test        # unit tests
npm run test:db # SQL tests; needs PostgreSQL binaries, not Docker
```
