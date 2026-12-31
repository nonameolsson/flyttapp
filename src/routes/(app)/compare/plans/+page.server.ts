import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { parseCompareIds } from '#lib/listings/compare.ts';
import { loadPlansToCompare } from '#lib/server/compare-plans.ts';
import type { PageServerLoad } from './$types';

/** Two of the compared homes' floor plans at the same scale (issue #345, spec 7.3, 7.21). */
export const load: PageServerLoad = async ({ locals, url }) => {
	const ids = parseCompareIds(url.searchParams.get('ids'));
	if (ids.length < 2) redirect(303, resolve('/(app)/ongoing'));

	const loaded = await loadPlansToCompare(locals.supabase, ids);
	if (!loaded) error(500, 'The floor plans could not be loaded');

	const homes = loaded.homes.filter(({ plans }) => plans.length > 0);
	// A plan or a home is gone since the link was shown: the table still says what there is.
	if (homes.length < 2) redirect(303, `${resolve('/(app)/compare')}?ids=${ids.join(',')}`);
	return {
		ids: ids.join(','),
		homes,
		furniture: loaded.furniture,
		/** Compared homes whose ads have no floor plan. */
		without: loaded.homes.filter(({ plans }) => plans.length === 0).map(({ name }) => name)
	};
};
