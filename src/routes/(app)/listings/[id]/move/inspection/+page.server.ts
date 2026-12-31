import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { currentStatus } from '#lib/listings/status.ts';
import { todayIn } from '#lib/queues.ts';
import { loadInspection, startInspection } from '#lib/server/inspection.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The inspection of a signed home on moving in (issue #224, spec 7.19), opened
 * from the moving plan's photo task. Row-level security limits every query to
 * the household.
 */

async function loadListing(locals: App.Locals, id: string) {
	const { data, error: loadError } = await locals.supabase
		.from('listing')
		.select(
			`id, title, address, type, rooms, listing_status (status, viewing_at, changed_at),
			move_plan (move_in_on)`
		)
		.eq('id', id)
		.maybeSingle();
	// An invalid id is not a server error.
	if (loadError?.code === '22P02') error(404, 'Not found');
	if (loadError) {
		console.error('Loading a listing for its inspection failed', loadError.message);
		error(500, 'Listing could not be loaded');
	}
	if (!data) error(404, 'Not found');
	return data;
}

async function timeZoneOf(locals: App.Locals): Promise<string> {
	const { data } = await locals.supabase
		.from('user_preferences')
		.select('time_zone')
		.eq('user_id', locals.user!.id)
		.single();
	return data?.time_zone ?? 'Europe/Stockholm';
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, state, members, timeZone] = await Promise.all([
		loadListing(locals, params.id),
		loadInspection(locals.supabase, params.id),
		locals.supabase.from('profile').select('id, email, display_name'),
		timeZoneOf(locals)
	]);
	// An empty report here would look as if the notes and photos were gone.
	if (state === 'failed') error(500, 'The inspection could not be loaded');
	const { listing_status, move_plan, rooms, ...home } = listing;
	const signed = currentStatus(listing_status)?.status === 'signed';
	// Only a home the household has signed for, or one already inspected.
	if (!state && !signed) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	return {
		listing: home,
		roomCount: rooms,
		inspection: state,
		today: todayIn(timeZone),
		timeZone,
		// The move-in date, when the plan has one: the day the report is about.
		moveIn: move_plan?.move_in_on ?? null,
		members: Object.fromEntries((members.data ?? []).map((p) => [p.id, p.display_name || p.email])),
		// Signed under the letter to the landlord: names only, never an address.
		tenants: (members.data ?? [])
			.flatMap((p) => p.display_name?.trim() || [])
			.sort((a, b) => a.localeCompare(b, 'sv')),
		userId: locals.user!.id
	};
};

export const actions: Actions = {
	/** Makes the inspection with its first rooms. */
	start: async ({ locals, params }) => {
		const listing = await loadListing(locals, params.id);
		if (currentStatus(listing.listing_status)?.status !== 'signed') {
			return fail(409, { actionError: true });
		}
		const day = todayIn(await timeZoneOf(locals));
		const moveIn = listing.move_plan?.move_in_on;
		// Prepared before the move, the report is dated the day of it.
		const started = await startInspection(
			locals.supabase,
			params.id,
			moveIn && moveIn > day ? moveIn : day,
			listing.rooms
		);
		if (!started) return fail(500, { actionError: true });
		redirect(303, resolve('/(app)/listings/[id]/move/inspection', { id: params.id }));
	}
};
