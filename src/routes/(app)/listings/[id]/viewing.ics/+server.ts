import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { m } from '#lib/paraglide/messages.js';
import { listingName } from '#lib/listings/labels.ts';
import { currentStatus, viewingIcs } from '#lib/listings/status.ts';
import type { RequestHandler } from './$types';

/** The booked viewing of a listing as a calendar file (spec 7.3). */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const { data: listing } = await locals.supabase
		.from('listing')
		.select('id, address, title, type, area, listing_status (id, status, viewing_at, changed_at)')
		.eq('id', params.id)
		.maybeSingle();
	if (!listing) error(404, 'Not found');

	const status = currentStatus(listing.listing_status);
	if (status?.status !== 'viewing_booked' || !status.viewing_at) error(404, 'No viewing booked');

	const name = listingName(listing);
	const location = [listing.address, listing.area].filter(Boolean).join(', ') || null;
	const body = viewingIcs({
		// One UID per status change, so a rebooked viewing is a new event.
		uid: `viewing-${status.id}@${url.hostname}`,
		start: status.viewing_at,
		summary: m.status_ics_summary({ name }),
		location,
		url: new URL(resolve('/(app)/listings/[id]', { id: listing.id }), url).href
	});

	return new Response(body, {
		headers: {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': 'attachment; filename="visning.ics"',
			'cache-control': 'private, no-store'
		}
	});
};
