import { fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { summaryIn } from '#lib/listings/summary.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { AI_CALLS_PER_RUN, AI_MODELS, aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { remakeListingSummary } from '#lib/server/listing-summary.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Rows shown in the queue, the latest summaries and the run history. */
const QUEUE_ROWS = 50;
const RUN_ROWS = 24;

/**
 * The AI features for admins (spec 9): whether the key is set, the off
 * switch, how many listing summaries were made, the listings waiting for one,
 * the latest ones made, the hourly run's summary stage, and remaking one
 * summary. Spend and tokens are in Anthropic's console.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const [overview, queue, runs] = await Promise.all([
		locals.supabase.rpc('admin_ai_overview'),
		locals.supabase.rpc('admin_ai_queue', { p_limit: QUEUE_ROWS }),
		locals.supabase
			.from('job_run')
			.select('run_id, stage, started_at, finished_at, counts, errors')
			.eq('stage', 'summaries')
			.order('started_at', { ascending: false })
			.limit(RUN_ROWS)
	]);
	for (const [name, result] of Object.entries({ overview, queue, runs })) {
		if (result.error) console.error(`Admin: loading the AI ${name} failed`, result.error.message);
	}
	return {
		keySet: aiEnabled(),
		models: AI_MODELS,
		callsPerRun: AI_CALLS_PER_RUN,
		overview: overview.data ?? null,
		queue: queue.data ?? null,
		runs: runs.error ? null : (runs.data ?? []),
		shown: QUEUE_ROWS
	};
};

/** A listing id, alone or in a listing's address. */
const LISTING_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export const actions: Actions = {
	/** Turns every AI call on or off. */
	toggle: async ({ request, locals }) => {
		await requireAdmin(locals);
		const enabled = formText(await request.formData(), 'enabled') === 'true';
		const { error } = await locals.supabase.rpc('admin_set_ai_enabled', { p_enabled: enabled });
		if (error) {
			console.error('Admin: switching AI failed', error.message);
			return fail(500, { toggleError: true });
		}
		return { toggled: enabled };
	},

	/** Makes one listing's summary again. */
	remake: async ({ request, locals }) => {
		await requireAdmin(locals);
		const id = formText(await request.formData(), 'listing').match(LISTING_ID)?.[0];
		if (!id) return fail(400, { remakeError: 'invalid' as const });
		if (!aiEnabled()) return fail(400, { remakeError: 'no_key' as const });
		if (!(await aiSwitchedOn(locals.supabase)))
			return fail(400, { remakeError: 'switched_off' as const });
		const result = await remakeListingSummary(createAdminClient(), id.toLowerCase());
		if (!result.ok)
			return fail(result.reason === 'failed' ? 502 : 400, { remakeError: result.reason });
		return {
			remade: { ...summaryIn(result.summary, getLocale()), listings: result.listings, id }
		};
	}
};
