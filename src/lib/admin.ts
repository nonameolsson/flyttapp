/**
 * Pure helpers for the admin page's health check: which environment variables
 * are set (never their values) and which migrations the database has recorded.
 */

export type EnvState = 'set' | 'missing' | 'too_short';

export type EnvCheck = {
	name: string;
	state: EnvState;
	/** Optional variables only turn a feature off when missing. */
	required: boolean;
};

/** The variables the app reads (see src/env.ts), in the order they are set up. */
export const ENV_VARIABLES = [
	{ name: 'PUBLIC_SUPABASE_URL', required: true },
	{ name: 'PUBLIC_SUPABASE_PUBLISHABLE_KEY', required: true },
	{ name: 'SUPABASE_SECRET_KEY', required: true },
	{ name: 'FETCH_SECRET', required: true, minLength: 32 },
	{ name: 'PUBLIC_VAPID_PUBLIC_KEY', required: false },
	{ name: 'VAPID_PRIVATE_KEY', required: false },
	{ name: 'VAPID_SUBJECT', required: false }
] as const;

export type EnvName = (typeof ENV_VARIABLES)[number]['name'];

/** Reports each variable as set, missing or too short. The values never leave this function. */
export function checkEnv(values: Record<EnvName, string | undefined>): EnvCheck[] {
	return ENV_VARIABLES.map((variable) => {
		const value = values[variable.name];
		const minLength = 'minLength' in variable ? variable.minLength : 1;
		const state: EnvState = !value ? 'missing' : value.length < minLength ? 'too_short' : 'set';
		return { name: variable.name, state, required: variable.required };
	});
}

export type MigrationCheck = {
	version: string;
	file: string;
	/** null when the database keeps no migration history to compare with. */
	applied: boolean | null;
};

/**
 * Compares the migration files in the repository with the versions the
 * database recorded. Paths may be full ("/supabase/migrations/x.sql").
 */
export function checkMigrations(files: string[], recorded: string[] | null): MigrationCheck[] {
	const known = recorded ? new Set(recorded) : null;
	return files
		.map((path) => path.split('/').pop() ?? path)
		.filter((file) => /^\d+_.*\.sql$/.test(file))
		.sort()
		.map((file) => {
			const version = file.slice(0, file.indexOf('_'));
			return { version, file, applied: known ? known.has(version) : null };
		});
}
