import { error, json } from '@sveltejs/kit';
import { refreshHouseholdAreas, runPlaces } from '#lib/server/operations.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/**
 * Fetches listings for the signed-in member's household right after its
 * search areas changed (spec 7.10), instead of waiting for the hourly run.
 * The app calls it when `areasNeedFetch()` says a fetch is due; the database
 * lets one call per change through, so a repeat or a second tab does nothing.
 * A new or moved area's default places (spec 7.8) are looked up after it.
 */

// Every source runs in one call, as in the hourly fetch.
export const config = { maxDuration: 60 };

export const POST: RequestHandler = async ({ locals }) => {
	const startedAt = Date.now();
	if (!locals.user) error(401, 'Unauthorized');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', locals.user.id)
		.single();
	if (!profile?.household_id) error(400, 'No household');

	try {
		const admin = createAdminClient();
		const results = await refreshHouseholdAreas(admin, profile.household_id);
		if (results !== null) {
			await runPlaces(admin, { householdId: profile.household_id, deadline: startedAt + 55_000 });
		}
		return json({ refreshed: results !== null });
	} catch (err) {
		console.error('Fetching for changed areas failed', err);
		error(500, 'Fetching failed');
	}
};
