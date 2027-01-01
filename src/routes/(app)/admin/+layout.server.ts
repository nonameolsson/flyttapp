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
	RESROBOT_API_KEY,
	SONIOX_API_KEY,
	SUPABASE_SECRET_KEY,
	VAPID_PRIVATE_KEY,
	VAPID_SUBJECT
} from '$app/env/private';
import { attentionItems, type AdminPart } from '#lib/admin-attention.ts';
import { checkEnv, checkMigrations, healthProblems } from '#lib/admin.ts';
import { failingStages } from '#lib/job-runs.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import { loadSourceStatus } from '#lib/server/source-status.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { apiQuotas } from '#lib/usage.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Every admin section: the checks behind `attention`, which the section menu
 * counts and the overview lists, so the two always agree. A check that could
 * not be read is named in `unread` rather than counted as fine. Every page
 * load and action checks the admin role again.
 */

// The migration files in the repository; only their names are used.
const MIGRATION_FILES = Object.keys(
	import.meta.glob('/supabase/migrations/*.sql', { query: '?raw', import: 'default' })
);

export const load: LayoutServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [health, scrapeRuns, suggestions, jobRuns, households, alertRuns, usage, sourceStatus] =
		await Promise.all([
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
			locals.supabase.rpc('admin_overview'),
			locals.supabase
				.from('alert_run')
				.select('*')
				.order('started_at', { ascending: false })
				.limit(1),
			// Usage and quotas (issue #123).
			locals.supabase.rpc('admin_usage'),
			loadSourceStatus(locals)
		]);
	for (const [name, result] of Object.entries({
		health,
		scrapeRuns,
		suggestions,
		jobRuns,
		households,
		alertRuns,
		usage
	})) {
		if (result.error) console.error(`Admin: loading ${name} failed`, result.error.message);
	}

	// A household that came with a home already found has no town to search in, and needs none.
	const arealess = (households.data ?? []).filter((h) => h.areas.length === 0);
	const signed = arealess.length
		? await createAdminClient()
				.from('listing_status')
				.select('household_id')
				.eq('status', 'signed')
				.in(
					'household_id',
					arealess.map((h) => h.id)
				)
		: null;
	if (signed?.error) console.error('Admin: loading signed homes failed', signed.error.message);
	const withHome = new Set(signed?.data?.map((row) => row.household_id));
	const withoutAreas = arealess.filter((h) => !withHome.has(h.id));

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
		RESROBOT_API_KEY,
		ANTHROPIC_API_KEY,
		SONIOX_API_KEY,
		GITHUB_ISSUES_TOKEN
	});
	const runs = scrapeRuns.data ?? [];
	const stageRuns = jobRuns.data ?? [];
	const problems = healthProblems(env, migrations, database);
	// A failure needs someone only while an area still uses the source and it is not paused.
	const failingSources = (sourceStatus ?? [])
		.filter((s) => s.state === 'failing')
		.map((s) => s.source);
	const lastAlertRun = alertRuns.data?.[0] ?? null;
	const now = new Date();
	const quotas = usage.data ? apiQuotas(usage.data, now) : [];
	const pendingSuggestions = suggestions.data?.length ?? null;
	const lastRunAt =
		[runs[0]?.started_at, stageRuns[0]?.started_at]
			.filter((at) => at !== undefined)
			.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;

	const reads: [AdminPart, boolean][] = [
		['fetch', !scrapeRuns.error && !!sourceStatus],
		['stages', !jobRuns.error],
		['alerts', !alertRuns.error],
		['households', !households.error],
		['landlords', !suggestions.error],
		['health', !!database],
		['usage', !!usage.data]
	];

	return {
		database,
		migrations,
		env,
		scrapeRuns: runs,
		pendingSuggestions,
		problems,
		sourceStatus,
		failingSources,
		jobRuns: stageRuns,
		failingStages: failingStages(stageRuns),
		lastRunAt,
		attention: attentionItems(
			{
				health: problems,
				lastRunAt,
				failingSources: failingSources.length,
				failingStages: failingStages(stageRuns).length,
				alertsFailed: !!lastAlertRun?.errors,
				quotas,
				pendingSuggestions,
				householdsWithoutAreas: households.data ? withoutAreas.length : null
			},
			now
		),
		unread: reads.filter(([, read]) => !read).map(([part]) => part),
		// Only the overview shows these; nested so a section's own keys can't clash.
		overview: {
			households: households.data ?? null,
			withoutAreas,
			lastAlertRun,
			usage: usage.data ?? null,
			quotas
		}
	};
};
