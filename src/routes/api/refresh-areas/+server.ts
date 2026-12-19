import { error, json } from '@sveltejs/kit';
import { refreshHouseholdAreas } from '#lib/server/operations.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/**
 * Fetches listings for the signed-in member's household right after its
 * search areas changed (spec 7.10), instead of waiting for the hourly run.
 * The app calls it when `areasNeedFetch()` says a fetch is due; the database
 * lets one call per change through, so a repeat or a second tab does nothing.
 */

// Every source runs in one call, as in the hourly fetch.
export const config = { maxDuration: 60 };

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', locals.user.id)
		.single();
	if (!profile?.household_id) error(400, 'No household');

	try {
		const results = await refreshHouseholdAreas(createAdminClient(), profile.household_id);
		return json({ refreshed: results !== null });
	} catch (err) {
		console.error('Fetching for changed areas failed', err);
		error(500, 'Fetching failed');
	}
};
