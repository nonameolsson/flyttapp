import { lettingOf } from '#lib/letting.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { listingName } from '#lib/listings/labels.ts';
import { signingShown } from '#lib/listings/signing.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import type { PageServerLoad } from './$types';

/** The further a home has come, the more of the app there is to see on its page. */
const FURTHEST: readonly ListingStatusName[] = ['offered', 'viewing_booked', 'applied', 'saved'];

/**
 * What the app can do (spec 7.13). Only where each line opens is read. What
 * cannot be read leaves its lines without a link.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { supabase } = locals;
	const [loaded, statuses, hidden, newest, ai] = await Promise.all([
		loadCurrentMove(supabase, locals.user!.id),
		supabase.from('listing_status').select('listing_id, status, changed_at'),
		supabase.from('listing_hidden').select('listing_id'),
		supabase
			.from('listing')
			.select('id')
			.is('removed_at', null)
			.order('first_seen_at', { ascending: false })
			.limit(20),
		aiEnabled() ? aiSwitchedOn(supabase) : false
	]);
	for (const { error } of [statuses, hidden, newest])
		if (error) console.error('Loading a home to show failed', error.code, error.message);

	const notWanted = new Set(hidden.data?.map((row) => row.listing_id));
	const now = [...Map.groupBy(statuses.data ?? [], (row) => row.listing_id).values()]
		.map((history) => currentStatus(history)!)
		.filter(({ listing_id }) => !notWanted.has(listing_id))
		.sort((a, b) => b.changed_at.localeCompare(a.changed_at));
	/** Under way, the one furthest along first. */
	const ongoing = FURTHEST.flatMap((status) => now.filter((row) => row.status === status));
	const fresh = newest.data?.find((home) => !notWanted.has(home.id))?.id;
	// The signed home last: it still has its costs and its check.
	const ids = [
		...ongoing.slice(0, 20).map((row) => row.listing_id),
		fresh,
		loaded?.move?.id
	].filter((id) => id !== undefined);
	const homes = ids.length
		? await supabase
				.from('listing')
				.select(
					'id, title, address, type, contract_type, listing_source (source, floor_plans:raw_payload->floorPlans)'
				)
				.in('id', ids)
		: { data: [], error: null };
	if (homes.error)
		console.error('Loading a home to show failed', homes.error.code, homes.error.message);

	const found = ids.flatMap((id) => homes.data?.find((home) => home.id === id) ?? []);
	const statusOf = (id: string) => now.find((row) => row.listing_id === id)?.status ?? 'new';
	const home = found.at(0);
	const check = found.find((home) =>
		signingShown(
			statusOf(home.id),
			lettingOf(
				home.contract_type,
				home.listing_source.map(({ source }) => source)
			)
		)
	);
	const move = loaded?.move;
	return {
		ai,
		home: home
			? {
					id: home.id,
					name: listingName(home),
					plan: floorPlansOf(home.id, home.listing_source).length > 0,
					contacted: statusOf(home.id) !== 'new'
				}
			: null,
		check: check ? { id: check.id, name: listingName(check) } : null,
		several: ongoing.length > 1,
		move: move ? { id: move.id, name: listingName(move), planned: move.plan !== null } : null
	};
};
