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
	PUBLIC_PRIVACY_CONTACT: {
		public: true,
		schema: optional,
		description:
			'Who runs this installation and how to reach them about personal data (GDPR), e.g. "Jane Doe, privacy@example.com". Shown on /privacy.'
	},
	PUBLIC_IOS_SHORTCUT_URL: {
		public: true,
		schema: optional,
		description:
			'The iCloud link of an iOS Shortcut that sends shared or copied text to /listings/new?text= on this installation. Shown on the entry form on iPhone and iPad. Leave empty to show only how to make the shortcut by hand.'
	},
	PUBLIC_VAPID_PUBLIC_KEY: {
		public: true,
		schema: optional,
		description:
			'Web push public key (VAPID), from `npx web-push generate-vapid-keys`. Leave empty to turn push alerts off.'
	},
	VAPID_PRIVATE_KEY: {
		schema: optional,
		description: 'Web push private key (VAPID), the pair of PUBLIC_VAPID_PUBLIC_KEY. Server only.'
	},
	VAPID_SUBJECT: {
		schema: optional,
		description:
			'Contact for push services, a mailto: address or https URL. Defaults to the app URL.'
	},
	GITHUB_ISSUES_TOKEN: {
		schema: optional,
		description:
			'A fine-grained GitHub token with Issues read and write on this repository. When set, adding a landlord the app cannot fetch yet opens a GitHub issue that Nightjar builds its adapter from. Leave empty to turn that off.'
	},
	ORS_API_KEY: {
		schema: optional,
		description:
			'An OpenRouteService API key (free, openrouteservice.org). When set, members can look up addresses for their places and every listing gets walking, cycling and driving times to them. Leave empty to turn travel times off.'
	},
	OVERPASS_URL: {
		schema: optional,
		description:
			"The Overpass server that OpenStreetMap data is read from (default places, and what is around each home). Leave empty for the public servers (overpass.private.coffee, then ovp.dresel.systems, then overpass-api.de); set another server's /api/interpreter address if the app outgrows it."
	},
	RESROBOT_API_KEY: {
		schema: optional,
		description:
			"A ResRobot v2.1 API key (free, trafiklab.se). When set, every listing gets bus and train times to the household's own places. Leave empty to turn those off."
	},
	ANTHROPIC_API_KEY: {
		schema: optional,
		description:
			'An Anthropic API key (console.anthropic.com) for the AI features: reading listings, smarter paste and application drafts. Server only. Leave empty to turn AI off; the app then works as before.'
	},
	SONIOX_API_KEY: {
		schema: optional,
		description:
			'A Soniox API key (console.soniox.com) from a project in the EU region, for voice mode: it turns speech into text. Server only. Leave empty to turn it off.'
	},
	FIRST_ADMIN_EMAIL: {
		schema: optional,
		description:
			'The email of the account that becomes admin when it signs in, as long as the project has no admin yet. Once any admin exists it does nothing, and admins manage each other under Admin > Administratörer. Leave empty to grant the first admin with SQL instead.'
	},
	FETCH_SECRET: {
		schema: optional,
		description:
			'A long random string (at least 32 characters) that the hourly Supabase job sends to /api/fetch-listings.'
	}
});
