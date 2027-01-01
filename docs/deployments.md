# Deployments, staging and releases

Vercel never builds this app itself: builds on Vercel used up the Hobby
plan's 3 hours of build CPU a month and paused the account. GitHub Actions
builds instead (`vercel build`) and Vercel only receives the finished output
(`vercel deploy --prebuilt`). `vercel.json` turns off Vercel's Git
integration.

| What                 | When                                | Vercel environment | Supabase project | Migrations         |
| -------------------- | ----------------------------------- | ------------------ | ---------------- | ------------------ |
| PR preview           | each push to a pull request         | Preview            | staging          | not applied        |
| Staging              | each merge to main, after CI passes | Preview            | staging          | applied first      |
| Production (release) | a published GitHub release          | Production         | production       | applied first      |

- Nobody applies migrations by hand. Staging and the release job build the
  app, then run `supabase db push --include-all` against their Supabase
  project (`.github/actions/supabase-migrate`), then deploy. A failing
  migration stops the deploy, and the app that is live stays as it was.
- A migration is live on the database before the new app is, and the old
  app keeps running against it for a minute or so. Write migrations that the
  app already deployed can live with (add before you drop; drop in a later
  release).
- A pull request's preview runs against staging's schema, which gets the
  pull request's migrations only once it merges. A preview that needs its
  new tables fails there until then.
- Previews and staging skip deploying pushes that change only docs, tests,
  scripts or migrations (`scripts/ci/app-changed.sh`); staging still applies
  their migrations. A release always deploys.
- Staging always has the same address: `flyttapp-staging.vercel.app`, or the
  repository variable `VERCEL_STAGING_DOMAIN`.
- A pull request's preview URL is in a comment on the pull request.

## Releasing to production

1. Check the change on staging.
2. In GitHub: **Releases > Draft a new release**, create a tag such as
   `v2026.12.21` on main, **Generate release notes** if you like, and
   **Publish release**. The Release workflow builds that commit with the
   Production environment variables, applies its new migrations to the
   production Supabase project and deploys it with `--prod`. A pre-release
   is not deployed.

To redeploy, run **Actions > Release > Run workflow** on a ref. To roll back,
use **Instant Rollback** in Vercel (no build), or run Release on an earlier
tag with **Apply migrations** turned off: migrations only go forward, so roll
back a schema change with a new migration instead.

## One-time setup

### GitHub

Repository secrets (**Settings > Secrets and variables > Actions**):

- `VERCEL_TOKEN`: a token from vercel.com/account/tokens, scoped to the team.
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`: `orgId` and `projectId` in
  `.vercel/project.json` after `npx vercel link`.

Environment secrets (**Settings > Environments**), one per Supabase project:

- `staging` > `SUPABASE_DB_URL`: the staging project's connection string.
- `production` > `SUPABASE_DB_URL`: the production project's.

Take it from the project's **Connect** button in Supabase: **Session
pooler** (port 5432), with the database password filled in. Not the direct
connection, which is IPv6 only and unreachable from GitHub's runners, and not
the transaction pooler (port 6543), which can't run migrations. Without the
secret a deploy still runs, with a warning that no migrations were applied.

Before the first automated run, check that each project's migration history
matches the files: `npx supabase migration list --remote=<connection
string>` must show every applied migration in both columns. A migration once
pasted into the SQL Editor shows only locally; mark it with
`npx supabase migration repair --status applied <version> --remote=<connection
string>`, or the job tries to apply it again and fails.

Optional: under **Settings > Environments > production**, add yourself as a
required reviewer so a release waits for a tap.

### Supabase staging project

1. Create a second project (the free plan allows two), for example
   `flyttapp-staging`, in the same region as production.
2. Add its session pooler connection string as `SUPABASE_DB_URL` in the
   GitHub environment `staging` (above). The next merge to main applies
   every migration.
3. **Authentication > URL Configuration**: Site URL
   `https://flyttapp-staging.vercel.app`; redirect URLs
   `https://flyttapp-staging.vercel.app/**` and
   `https://flyttapp-*.vercel.app/**` (pull request previews).
4. Leave out the hourly `fetch-listings` job, so the sources are not scraped
   twice. Start a fetch by hand when needed (the `net.http_post` part in
   `supabase/README.md`, with staging's URL and secret in its Vault).
5. A free project pauses after a week without use. Resume it from the
   Supabase dashboard.

### Vercel environment variables

Set the **Preview** variables to the staging project: `PUBLIC_SUPABASE_URL`,
`PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and a
`FETCH_SECRET` of its own. Staging has its own data, so its alerts reach
only devices that turned notifications on in staging. Optional keys
(`ORS_API_KEY`, `RESROBOT_API_KEY`, `ANTHROPIC_API_KEY`, `SONIOX_API_KEY`,
`GITHUB_ISSUES_TOKEN`) can be left out of Preview, which turns those features off there. The **Production** variables stay as they are.

A new Supabase project has no admin. Set `FIRST_ADMIN_EMAIL` (Preview for
staging, Production for production) to the email you sign in with, and that
account becomes admin at its next page load while the project has none.
Once an admin exists the variable does nothing, and admins manage each other
under Admin > Administratörer.
