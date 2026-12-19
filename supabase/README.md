# Supabase

Database schema, row-level security and auth settings for Flyttapp.

- `migrations/`: the schema. Every table is scoped to the household with row-level security (spec section 10).
- `templates/`: the sign-in and invitation emails.
- `config.jsonc`: settings for the local stack started by `npx supabase start`.
- `sql-tests/`: tests for the migrations and their RLS policies. Run them with `npm run test:db`; they need only local PostgreSQL binaries, no Docker.

## How accounts work

- Sign-up is closed. A person gets an account only by invitation.
- The first person is invited from the Supabase dashboard. They sign in and create the household.
- That person invites the second member from the app's household page. The app records the invitation and asks Supabase to send the email; when the account is created, the database adds it to the household (`handle_new_user()`).
- A household holds two people. Listings, statuses, notes and finances are shared; `user_preferences` (slider weights, alert threshold, quiet hours, search criteria) and the language are per user.
- Sign-in is an email link. With Supabase's default email templates the link must be opened in the same browser that asked for it. With the custom templates in `templates/` (which need custom SMTP, see below) the link works in any browser and the email also contains a six-digit code, which helps in the installed iOS app, where links open in Safari.

## Setting up the hosted project (once)

1. Create a project at [supabase.com](https://supabase.com) (region: Stockholm, `eu-north-1`, is closest).
2. Apply the migrations: `npx supabase login`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. In **Authentication > Sign In / Providers**: turn off **Allow new users to sign up**, keep **Email** on.
4. In **Authentication > URL Configuration**: set **Site URL** to the Vercel URL (for example `https://flyttapp.vercel.app`) and add `https://<your-domain>/auth/confirm` to the redirect URLs.
5. Optional, later: Supabase only lets you edit email templates after you set up custom SMTP (**Authentication > Emails > Set up SMTP**, for example with a free Resend or Brevo account). Then paste `templates/magic_link.html` into **Magic link** and `templates/invite.html` into **Invite user**. The app works with the default templates too.
6. In **Project Settings > API keys**: copy the project URL, the publishable key and a secret key into Vercel's environment settings as `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. Never put them in the repository.
7. In **Authentication > Users**, choose **Invite user** and invite yourself. Open the email, then create the household in the app.

Supabase's built-in email service only sends a few emails per hour. That is enough for two people; custom SMTP (step 5) removes that limit too.

## Local development

```sh
npx supabase start   # needs Docker; prints the local URL and keys
cp .env.example .env # fill in the URL and keys it printed
npm run dev
```

Invite yourself from local Studio (http://localhost:54323, **Authentication > Add user > Send invitation**) and open the email in Mailpit (http://localhost:54324).

After changing the schema, add a new file in `migrations/` (never edit one that has been pushed), extend `sql-tests/`, and update `src/lib/supabase/database.types.ts` (or regenerate it with `npx supabase gen types typescript --local`).
