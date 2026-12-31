import { error, fail, redirect } from '@sveltejs/kit';
import { parseCompareIds } from '#lib/listings/compare.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { canComparePlans } from '#lib/server/compare-plans.ts';
import { compareSummaryAvailable, loadCompare, summarizeCompare } from '#lib/server/compare.ts';
import type { Actions, PageServerLoad } from './$types';

/** Two or three listings side by side (spec 7.3), picked on På gång. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const ids = parseCompareIds(url.searchParams.get('ids'));
	// Nothing to compare: back to På gång, where listings are picked.
	if (ids.length < 2) redirect(303, '/ongoing');

	const [compared, summaryAvailable, plansAvailable] = await Promise.all([
		loadCompare(locals.supabase, locals.user!.id, ids),
		compareSummaryAvailable(locals.supabase),
		canComparePlans(locals.supabase, ids)
	]);
	if (!compared) error(500, 'Listings could not be loaded');

	return {
		ids: ids.join(','),
		columns: compared.columns,
		rows: compared.rows,
		/** Homes asked for that the household no longer has. */
		missing: ids.length - compared.columns.length,
		/** At least two of the homes have a floor plan with rooms and a scale (issue #345). */
		plansAvailable,
		summaryAvailable: summaryAvailable && compared.columns.length > 1
	};
};

export const actions: Actions = {
	/** The AI summary of the differences (issue #161). Nothing is stored. */
	summarize: async ({ locals, url }) => {
		if (!locals.user) return fail(401, { summaryError: 'failed' as const });
		const ids = parseCompareIds(url.searchParams.get('ids'));
		const result = await summarizeCompare(locals.supabase, locals.user.id, ids, getLocale());
		if (!result.ok) {
			return fail(result.reason === 'not_found' ? 404 : 503, { summaryError: result.reason });
		}
		return { claims: result.claims };
	}
};
