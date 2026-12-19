import { defineEnvVars } from '@sveltejs/kit/env';

/** Treats a missing or empty variable as unset, so builds work without secrets. */
const optional = (value: string | undefined) => (value ? value : undefined);

// Set these in Vercel's environment settings, or in a local .env file
// (see .env.example). Never commit real values: the repository is public.
export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		schema: optional,
		description: 'Supabase project URL, e.g. https://xyz.supabase.co'
	},
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: {
		public: true,
		schema: optional,
		description: 'Supabase publishable key (sb_publishable_...), or the legacy anon key'
	},
	SUPABASE_SECRET_KEY: {
		schema: optional,
		description:
			'Supabase secret key (sb_secret_...), or the legacy service_role key. Server only; used to send invitations and save fetched listings.'
	},
	FETCH_SECRET: {
		schema: optional,
		description:
			'A long random string (at least 32 characters) that the hourly Supabase job sends to /api/fetch-listings.'
	}
});
