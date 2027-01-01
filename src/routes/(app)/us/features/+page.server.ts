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
	const id =
		FURTHEST.map((status) => now.find((row) => row.status === status)?.listing_id).find(Boolean) ??
		newest.data?.find((home) => !notWanted.has(home.id))?.id;
	const { data: home } = id
		? await supabase
				.from('listing')
				.select(
					'id, title, address, type, contract_type, listing_source (source, floor_plans:raw_payload->floorPlans)'
				)
				.eq('id', id)
				.maybeSingle()
		: { data: null };

	const status = now.find((row) => row.listing_id === id)?.status ?? 'new';
	const move = loaded?.move;
	return {
		ai,
		home: home && {
			id: home.id,
			name: listingName(home),
			plan: floorPlansOf(home.id, home.listing_source).length > 0,
			contacted: status !== 'new',
			signing: signingShown(
				status,
				lettingOf(
					home.contract_type,
					home.listing_source.map(({ source }) => source)
				)
			)
		},
		move: move ? { id: move.id, planned: move.plan !== null } : null
	};
};
