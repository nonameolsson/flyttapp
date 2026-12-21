import {
	PUBLIC_SUPABASE_PUBLISHABLE_KEY,
	PUBLIC_SUPABASE_URL,
	PUBLIC_VAPID_PUBLIC_KEY
} from '$app/env/public';
import {
	ANTHROPIC_API_KEY,
	FETCH_SECRET,
	GITHUB_ISSUES_TOKEN,
	ORS_API_KEY,
	SUPABASE_SECRET_KEY,
	VAPID_PRIVATE_KEY,
	VAPID_SUBJECT
} from '$app/env/private';
import { checkEnv, checkMigrations, healthProblems } from '#lib/admin.ts';
import { failingStages } from '#lib/job-runs.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadSourceStatus } from '#lib/server/source-status.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Every admin section: the setup checks and recent fetch runs, which the
 * section menu needs for its attention counts and the overview and health
 * pages show. Every page load and action checks the admin role again.
 */

// The migration files in the repository; only their names are used.
const MIGRATION_FILES = Object.keys(
	import.meta.glob('/supabase/migrations/*.sql', { query: '?raw', import: 'default' })
);

export const load: LayoutServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [health, scrapeRuns, suggestions, jobRuns, sourceStatus] = await Promise.all([
		locals.supabase.rpc('admin_health'),
		locals.supabase
			.from('scrape_run')
			.select('*')
			.order('started_at', { ascending: false })
			.limit(40),
		locals.supabase.rpc('admin_landlord_suggestions'),
		// The stages of the latest hourly runs (issue #118).
		locals.supabase
			.from('job_run')
			.select('run_id, stage, started_at, finished_at, counts, errors')
			.order('started_at', { ascending: false })
			.limit(50),
		loadSourceStatus(locals)
	]);
	for (const [name, result] of Object.entries({ health, scrapeRuns, suggestions, jobRuns })) {
		if (result.error) console.error(`Admin: loading ${name} failed`, result.error.message);
	}

	const database = health.data ?? null;
	const migrations = checkMigrations(MIGRATION_FILES, database?.migrations ?? null);
	const env = checkEnv({
		PUBLIC_SUPABASE_URL,
		PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		SUPABASE_SECRET_KEY,
		FETCH_SECRET,
		PUBLIC_VAPID_PUBLIC_KEY,
		VAPID_PRIVATE_KEY,
		VAPID_SUBJECT,
		ORS_API_KEY,
		ANTHROPIC_API_KEY,
		GITHUB_ISSUES_TOKEN
	});
	const runs = scrapeRuns.data ?? [];

	return {
		database,
		migrations,
		env,
		scrapeRuns: runs,
		pendingSuggestions: suggestions.data?.length ?? 0,
		problems: healthProblems(env, migrations, database),
		sourceStatus,
		// A failure needs someone only while an area still uses the source and it is not paused.
		failingSources: sourceStatus.filter((s) => s.state === 'failing').map((s) => s.source),
		jobRuns: jobRuns.data ?? [],
		failingStages: failingStages(jobRuns.data ?? [])
	};
};
