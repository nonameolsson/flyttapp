# Deployments, staging and releases

Vercel never builds this app itself: builds on Vercel used up the Hobby
plan's 3 hours of build CPU a month and paused the account. GitHub Actions
builds instead (`vercel build`) and Vercel only receives the finished output
(`vercel deploy --prebuilt`). `vercel.json` turns off Vercel's Git
integration.

| What                 | When                                  | Vercel environment | Supabase project |
| -------------------- | ------------------------------------- | ------------------ | ---------------- |
| PR preview           | each push to a pull request           | Preview            | staging          |
| Staging              | each merge to main, after CI passes   | Preview            | staging          |
| Production (release) | the Release workflow, or a `v*` tag   | Production         | production       |

- Previews and staging skip pushes that change only docs, tests, scripts or
  migrations (`scripts/ci/app-changed.sh`). A release always deploys.
- Staging always has the same address: `flyttapp-staging.vercel.app`, or the
  repository variable `VERCEL_STAGING_DOMAIN`.
- A pull request's preview URL is in a comment on the pull request.

## Releasing to production

1. Check the change on staging.
2. If it adds migrations, apply them to the production Supabase project
   (`npx supabase db push --remote`, linked to production).
3. In GitHub: **Actions > Release > Run workflow** (on main), or push a tag
   such as `v2026.12.20`. The job builds that commit with the Production
   environment variables and deploys it with `--prod`.

To roll back, run Release on an earlier commit or tag, or use **Instant
Rollback** in Vercel (no build).

## One-time setup

### GitHub

Repository secrets (**Settings > Secrets and variables > Actions**):

- `VERCEL_TOKEN`: a token from vercel.com/account/tokens, scoped to the team.
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`: `orgId` and `projectId` in
  `.vercel/project.json` after `npx vercel link`.

Optional: under **Settings > Environments > production**, add yourself as a
required reviewer so a release waits for a tap.

### Supabase staging project

1. Create a second project (the free plan allows two), for example
   `flyttapp-staging`, in the same region as production.
2. Apply every migration: `npx supabase link --project-ref <staging ref>`,
   then `npx supabase db push --remote`. Link back to production afterwards
   (`acwtqhldbdpinlvpqhfh`), so a later push doesn't go to the wrong project.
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
(`ORS_API_KEY`, `ANTHROPIC_API_KEY`, `GITHUB_ISSUES_TOKEN`) can be left out
of Preview, which turns those features off there. The **Production** variables stay as they are.
