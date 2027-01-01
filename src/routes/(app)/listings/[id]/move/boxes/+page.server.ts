import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { parseRooms } from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { roomChoices } from '#lib/moving-boxes.ts';
import { savedReading } from '#lib/plan-reading.ts';
import { loadBoxes, planOf } from '#lib/server/moving-boxes.ts';
import type { PageServerLoad } from './$types';

/**
 * The boxes of a moving plan (issue #354, spec 7.19). Which box is open is in
 * the address (`?box=`) and is never read here: opening one then asks the
 * server nothing, so it works in a cellar without reception. Row-level security
 * limits every query to the household.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, plan, corrected, readings, members, preferences, moving] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				'id, title, address, type, rooms, size_m2, listing_source (floor_plans:raw_payload->floorPlans)'
			)
			.eq('id', params.id)
			.maybeSingle(),
		planOf(locals.supabase, params.id),
		locals.supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', params.id),
		locals.supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', params.id),
		locals.supabase.from('profile').select('id, email, display_name'),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single(),
		locals.supabase.from('move_plan').select('move_in_on').eq('listing_id', params.id).maybeSingle()
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan === undefined) {
		if (listing.error) console.error('Loading a listing for its boxes failed', listing.error);
		error(500, 'The boxes could not be loaded');
	}
	if (!listing.data) error(404, 'Not found');
	// The boxes belong to the plan, which is made first.
	if (!plan) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	const boxes = await loadBoxes(locals.supabase, plan);
	// An empty list here would look as if the boxes were gone.
	if (!boxes) error(500, 'The boxes could not be loaded');

	// Only suggestions: the page works without them.
	const unread = corrected.error ?? readings.error;
	if (unread) console.error('Loading the rooms on a floor plan failed', unread.message);
	const { listing_source, rooms: roomCount, size_m2: size, ...home } = listing.data;
	const plans = floorPlansOf(home.id, listing_source).map(({ url }) => {
		const own = parseRooms(corrected.data?.find((row) => row.plan_url === url)?.rooms);
		const read = savedReading(readings.data?.find((row) => row.plan_url === url)?.reading);
		return (own ?? read?.rooms ?? []).map((room) => room.name);
	});
	return {
		listing: home,
		boxes,
		// Only decides when a box offers to be ticked off: the page works without it.
		moveOn: moving.data?.move_in_on ?? null,
		roomChoices: roomChoices(plans, roomCount),
		size,
		timeZone: preferences.data?.time_zone ?? 'Europe/Stockholm',
		members: Object.fromEntries((members.data ?? []).map((p) => [p.id, p.display_name || p.email])),
		userId: locals.user!.id
	};
};
