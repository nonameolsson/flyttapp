import type { AdminPart } from '#lib/admin-attention.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import { readLandlords } from '#lib/server/landlords.ts';
import { aiCallsPerRun } from '#lib/usage.ts';
import type { PageServerLoad } from './$types';

/**
 * The admin overview: what needs attention, and one line per section. The
 * checks and most of the figures come from the layout.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);

	const [landlords, ai, admins, summaryRuns, actions] = await Promise.all([
		readLandlords(locals.supabase),
		locals.supabase.rpc('admin_ai_overview'),
		locals.supabase.rpc('admin_admins'),
		// A day of summaries runs, for the AI calls per run.
		locals.supabase
			.from('job_run')
			.select('stage, counts')
			.eq('stage', 'summaries')
			.order('started_at', { ascending: false })
			.limit(24),
		// What admins did lately (issue #122).
		locals.supabase.rpc('admin_actions', { p_limit: 6 })
	]);
	for (const [name, result] of Object.entries({ ai, admins, summaryRuns, actions })) {
		if (result.error) console.error(`Admin: loading ${name} failed`, result.error.message);
	}

	const reads: [AdminPart, boolean][] = [
		['ai', !ai.error],
		['landlords', !!landlords],
		['admins', !admins.error],
		['usage', !summaryRuns.error]
	];

	return {
		landlords,
		ai: ai.data ?? null,
		adminCount: admins.data?.length ?? null,
		aiCalls: summaryRuns.data ? aiCallsPerRun(summaryRuns.data) : null,
		aiCallsRead: !summaryRuns.error,
		actions: actions.data ?? null,
		/** Like the layout's `unread`, for what only this page reads. */
		unreadHere: reads.filter(([, read]) => !read).map(([part]) => part)
	};
};
