# Supabase

Database schema, row-level security and auth settings for Flyttapp.

- `migrations/`: the schema. Every table is scoped to the household with row-level security (spec section 10).
- `templates/`: the sign-in and invitation emails.
- `config.jsonc`: settings for the local stack started by `npx supabase start`.
- `sql-tests/`: tests for the migrations and their RLS policies. Run them with `npm run test:db`; they need only local PostgreSQL binaries, no Docker.

## How accounts work

- Anyone can create an account on `/signup` with their email address. Supabase sends a link and a six-digit code; once confirmed, the new account has no household and the app asks them to create one (`/onboarding`). An address that already has an account just gets a sign-in email, so the page never reveals who is registered.
- This needs **Allow new users to sign up** turned on in Supabase (see below). With it off, `/signup` says that sign-up is closed and accounts come only by invitation, as before.
- Settings > Account has a "Download my data" card: `public.export_my_data()` returns one JSON document with the signed-in user's own rows and their household's shared data (see the function's header for what stays out). **When you add a table with personal data, update `export_my_data()` too**, and its test `sql-tests/99zzzz_export_my_data.sql`.
- `/privacy` is the privacy notice (GDPR). Set `PUBLIC_PRIVACY_CONTACT` in Vercel to who runs the installation and how to reach them.
- That person invites the second member from the app's household page. The app records the invitation and asks Supabase to send the email; when the account is created, the database adds it to the household (`handle_new_user()`). Someone who already has an account is added at once; if they have never signed in, Supabase sends them the invitation email too (`emailAddedMember()` in `src/lib/server/invite.ts`). Until they sign in, `household_waiting_members()` lists them. Someone who has a household of their own gets an open invitation instead, which they answer in the app (`my_household_invitation()`, `accept_household_invitation()`, `decline_household_invitation()`).
- A household holds two people. Listings, statuses, notes and finances are shared; `user_preferences` (slider weights, alert threshold, quiet hours, search criteria) and the language are per user.
- Each member can change their sign-in email under **Settings > Konto**. Supabase sends a confirmation link (`updateUser({ email })`); with **Secure email change** on (the default, keep it on) the link goes to both the current and the new address and both must be opened. Then `auth.users.email` changes, and the `on_auth_user_email_changed` trigger copies it to `profile.email`. Pending invitations are not touched: they are for people without an account.
- Each member can also set their own password under Settings and sign in with email and password. This uses Supabase's Email provider, which is on by default; it works with sign-up turned off. The first sign-in is always by email link.
- Sign-in is an email link. With Supabase's default email templates the link must be opened in the same browser that asked for it. With the custom templates in `templates/` (which need custom SMTP, see below) the link works in any browser and the email also contains a six-digit code, which helps in the installed iOS app, where links open in Safari.

## Setting up the hosted project (once)

1. Create a project at [supabase.com](https://supabase.com) (region: Stockholm, `eu-north-1`, is closest).
2. Apply the migrations: `npx supabase login`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. In **Authentication > Sign In / Providers**: turn on **Allow new users to sign up** (turn it off to keep the app invite-only) and keep **Email** on. Keep **Confirm email** on.
4. In **Authentication > URL Configuration**: set **Site URL** to the Vercel URL (for example `https://flyttapp.vercel.app`) and add `https://<your-domain>/auth/confirm` to the redirect URLs.
5. Optional, later: Supabase only lets you edit email templates after you set up custom SMTP (**Authentication > Emails > Set up SMTP**, for example with a free Resend or Brevo account). Then paste `templates/magic_link.html` into **Magic link**, `templates/invite.html` into **Invite user**, `templates/confirmation.html` into **Confirm signup** and `templates/email_change.html` into **Change email address**. The app works with the default templates too.
6. In **Project Settings > API keys**: copy the project URL, the publishable key and a secret key into Vercel's environment settings as `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. Never put them in the repository.
7. Open `/signup` in the app and create your account (or, with sign-up off: **Authentication > Users > Invite user**). Then create the household in the app.

Supabase's built-in email service only sends a few emails per hour, for sign-in and sign-up together. That is enough for one or two households; with open sign-up, set up custom SMTP (step 5) so new accounts don't block everyone's sign-in links.

## Fetching listings every hour

Listings are fetched by `POST /api/fetch-listings` on the app (spec section 5), for the search areas each household has set on its household page (spec 7.10): Qasa per area, and the local landlords turned on there. Each household receives only its own areas' listings. A free Supabase scheduled job (pg_cron + pg_net) calls it every hour with a shared secret. Set it up once:

1. Make a long random secret, for example with `openssl rand -hex 32`. Add it in Vercel's environment settings as `FETCH_SECRET` (Production), and redeploy. `SUPABASE_SECRET_KEY` must be set too, since the endpoint saves listings with it.
2. In Supabase, **Database > Extensions**: turn on `pg_cron` and `pg_net`.
3. In the **SQL Editor**, store the app URL and the secret in Vault and schedule the job. Replace the two values; never commit them:

```sql
select vault.create_secret('https://<your-app>.vercel.app', 'flyttapp_url');
select vault.create_secret('<the same FETCH_SECRET>', 'flyttapp_fetch_secret');

select cron.schedule(
	'fetch-listings',
	'7 * * * *', -- every hour, at seven minutes past
	$$
	select net.http_post(
		url := (select decrypted_secret from vault.decrypted_secrets where name = 'flyttapp_url')
			|| '/api/fetch-listings',
		headers := jsonb_build_object(
			'Content-Type', 'application/json',
			'Authorization', 'Bearer ' || (
				select decrypted_secret from vault.decrypted_secrets where name = 'flyttapp_fetch_secret'
			)
		),
		body := '{}'::jsonb,
		timeout_milliseconds := 300000 -- the fetch may run for five minutes
	);
	$$
);
```

To check it: `select * from cron.job_run_details order by start_time desc limit 5;` shows the job ran, `select * from net._http_response order by created desc limit 5;` shows the app's answer, and `select * from public.scrape_run order by started_at desc;` shows what each source found. To run a fetch right away, run the `select net.http_post(...)` part on its own. To change the secret, use `vault.update_secret()`; to stop the job, `select cron.unschedule('fetch-listings');`.

## Push alerts

After each hourly fetch, `/api/fetch-listings` also sends push alerts (spec 7.4): each member who turned notifications on gets one for every new listing that reaches their own threshold with their own weights. A member without push (or when the VAPID keys are missing) gets the alert in the in-app list under Notiser only, saved at once. During a member's quiet hours nothing is pushed; the first run after the quiet hours sends what was held (one summary notification if there are more than three). Each listing is announced to a member at most once (`public.alert`).

Set it up once:

1. Apply the migration `20261219140000_push_alerts.sql` (`npx supabase db push`, or paste it into the SQL Editor).
2. Make a key pair with `npx web-push generate-vapid-keys`. In Vercel's environment settings add the public key as `PUBLIC_VAPID_PUBLIC_KEY` and the private key as `VAPID_PRIVATE_KEY` (Production, and Preview if you test there), then redeploy. Keep the same pair afterwards: a new pair means every member has to turn notifications on again. Optionally set `VAPID_SUBJECT` to a `mailto:` address; it defaults to the app URL.
3. Each member opens **Settings > Notifications on this device** on every device where they want alerts and turns them on. On iPhone and iPad this only works in the app added to the home screen (Safari: Share > Add to Home Screen, iOS 16.4 or later). **Send a test notification** checks the whole chain.

The fetch endpoint's JSON answer has an `alerts` part (sent, held, failed) that shows up in `net._http_response`. `select * from public.alert order by created_at desc;` lists the alerts sent.

## Finances and share links (spec 7.5)

Apply the migration `20261219200000_finances.sql` before deploying the code that uses it (`npx supabase db push`, or paste it into the SQL Editor). It only adds tables, functions and one column (`household.summary_intro`), so it is safe to apply while the current app runs. No environment variables are needed.

A landlord opens `/s/<token>` without signing in. That page and its PDF call `public.shared_summary()`, which returns only the fields chosen for the link, and nothing once it has expired or been revoked. Revoking a link in the app takes effect at once.

## Local development

```sh
npx supabase start   # needs Docker; prints the local URL and keys
cp .env.example .env # fill in the URL and keys it printed
npm run dev
```

[docs/local-development.md](../docs/local-development.md) maps every `.env` variable to its source.

Invite yourself from local Studio (http://localhost:54323, **Authentication > Add user > Send invitation**) and open the email in Mailpit (http://localhost:54324).

After changing the schema, add a new file in `migrations/` (never edit one that has been pushed), extend `sql-tests/`, and update `src/lib/supabase/database.types.ts` (or regenerate it with `npx supabase gen types typescript --local`).
