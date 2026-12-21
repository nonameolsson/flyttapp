import { requireAdmin } from '#lib/server/admin.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { aiCallsPerRun } from '#lib/usage.ts';
import type { PageServerLoad } from './$types';

/**
 * The admin overview: what needs attention, and one line per section. The
 * setup checks and fetch runs come from the layout.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [overview, alertRuns, landlords, usage, summaryRuns, actions] = await Promise.all([
		locals.supabase.rpc('admin_overview'),
		locals.supabase
			.from('alert_run')
			.select('*')
			.order('started_at', { ascending: false })
			.limit(1),
		loadLandlords(locals.supabase),
		// Usage and quotas (issue #123).
		locals.supabase.rpc('admin_usage'),
		// A day of summaries runs, for the AI calls per run.
		locals.supabase
			.from('job_run')
			.select('stage, counts')
			.eq('stage', 'summaries')
			.order('started_at', { ascending: false })
			.limit(24),
		// What admins did lately (issue #122).
		locals.supabase.rpc('admin_actions', { p_limit: 20 })
	]);
	if (overview.error) console.error('Admin: loading households failed', overview.error.message);
	if (alertRuns.error) console.error('Admin: loading alert runs failed', alertRuns.error.message);
	if (usage.error) console.error('Admin: loading usage failed', usage.error.message);
	if (summaryRuns.error)
		console.error('Admin: loading summary runs failed', summaryRuns.error.message);
	if (actions.error) console.error('Admin: loading the admin log failed', actions.error.message);

	return {
		households: overview.data ?? [],
		lastAlertRun: alertRuns.data?.[0] ?? null,
		landlords,
		usage: usage.data ?? null,
		aiCalls: aiCallsPerRun(summaryRuns.data ?? []),
		actions: actions.data ?? null
	};
};
