/**
 * Pure helpers for the admin page's health check: which environment variables
 * are set (never their values) and which migrations the database has recorded.
 */

export type EnvState = 'set' | 'missing' | 'too_short';

/** The feature an optional variable turns on; without it that feature is off. */
export type EnvFeature = 'push' | 'adapter_issues' | 'travel_times' | 'ai';

export type EnvCheck = {
	name: string;
	state: EnvState;
	/** Optional variables only turn a feature off when missing. */
	required: boolean;
	feature: EnvFeature | null;
};

/** The variables the app reads (see src/env.ts), in the order they are set up. */
export const ENV_VARIABLES = [
	{ name: 'PUBLIC_SUPABASE_URL', required: true },
	{ name: 'PUBLIC_SUPABASE_PUBLISHABLE_KEY', required: true },
	{ name: 'SUPABASE_SECRET_KEY', required: true },
	{ name: 'FETCH_SECRET', required: true, minLength: 32 },
	{ name: 'PUBLIC_VAPID_PUBLIC_KEY', required: false, feature: 'push' },
	{ name: 'VAPID_PRIVATE_KEY', required: false, feature: 'push' },
	{ name: 'VAPID_SUBJECT', required: false },
	{ name: 'ORS_API_KEY', required: false, feature: 'travel_times' },
	{ name: 'ANTHROPIC_API_KEY', required: false, feature: 'ai' },
	{ name: 'GITHUB_ISSUES_TOKEN', required: false, feature: 'adapter_issues' }
] as const;

export type EnvName = (typeof ENV_VARIABLES)[number]['name'];

/** Reports each variable as set, missing or too short. The values never leave this function. */
export function checkEnv(values: Record<EnvName, string | undefined>): EnvCheck[] {
	return ENV_VARIABLES.map((variable) => {
		const value = values[variable.name];
		const minLength = 'minLength' in variable ? variable.minLength : 1;
		const state: EnvState = !value ? 'missing' : value.length < minLength ? 'too_short' : 'set';
		const feature = 'feature' in variable ? variable.feature : null;
		return { name: variable.name, state, required: variable.required, feature };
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

/** A fetch run as far as the admin overview cares (public.scrape_run). */
type SourceRun = { source: string; started_at: string; errors: string | null };

/** The latest run of each source, from runs ordered newest first. */
export function latestBySource<T extends SourceRun>(runs: T[]): T[] {
	const seen = new Set<string>();
	return runs.filter((run) => !seen.has(run.source) && seen.add(run.source));
}

/** The sources whose latest run failed. */
export function failingSources<T extends SourceRun>(runs: T[]): T[] {
	return latestBySource(runs).filter((run) => run.errors);
}

type DatabaseHealth = {
	cron_jobs: { active: boolean }[];
	http_responses: { status_code: number | null; timed_out: boolean | null; error: string | null }[];
};

export type HealthProblems = {
	/** Required variables that are missing or too short. */
	env: number;
	/** Migration files the database has not recorded. */
	migrations: number;
	/** No hourly job, or none active. */
	cron: boolean;
	/** The hourly job's latest call to the app failed. */
	http: boolean;
	total: number;
};

/** Everything on the health page that needs someone to act. Unknown is not a problem. */
export function healthProblems(
	env: EnvCheck[],
	migrations: MigrationCheck[],
	database: DatabaseHealth | null
): HealthProblems {
	const envCount = env.filter((row) => row.required && row.state !== 'set').length;
	const migrationCount = migrations.filter((row) => row.applied === false).length;
	const cron = !!database && !database.cron_jobs.some((job) => job.active);
	const latest = database?.http_responses[0];
	const http =
		!!latest &&
		(!!latest.timed_out ||
			!!latest.error ||
			latest.status_code === null ||
			latest.status_code >= 300);
	return {
		env: envCount,
		migrations: migrationCount,
		cron,
		http,
		total: envCount + migrationCount + Number(cron) + Number(http)
	};
}

/**
 * Whether a signed-in email is the one FIRST_ADMIN_EMAIL names, ignoring case
 * and spaces. False when either is empty.
 */
export function isFirstAdminEmail(setting: string | undefined, email: string | undefined): boolean {
	const wanted = setting?.trim().toLowerCase();
	return !!wanted && wanted === email?.trim().toLowerCase();
}

/** Days after which a waiting invitation counts as stale (issue #116). */
export const STALE_INVITATION_DAYS = 7;

/** Whole days since an invitation was sent, never below zero. */
export function invitationAgeDays(sentAt: string, now: Date = new Date()): number {
	const ms = now.getTime() - new Date(sentAt).getTime();
	return Math.max(0, Math.floor(ms / 86_400_000));
}

/** Whether an invitation has waited long enough that it has likely been missed. */
export function isStaleInvitation(sentAt: string, now: Date = new Date()): boolean {
	return invitationAgeDays(sentAt, now) >= STALE_INVITATION_DAYS;
}
