import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Marks the signed-in member's in-app notifications as read (spec 7.4, 7.7).
 * Body: { upTo: ISO instant } marks everything sent up to then (the list was
 * seen), or { listingId } marks those about one listing (it was opened).
 * RLS limits the update to the member's own notifications.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	let data: Record<string, unknown>;
	try {
		data = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Expected a JSON object');
	}
	if (!data || typeof data !== 'object') error(400, 'Expected a JSON object');

	let query = locals.supabase
		.from('notification')
		.update({ read_at: new Date().toISOString() })
		.eq('user_id', locals.user.id)
		.is('read_at', null);

	if (typeof data.listingId === 'string' && UUID.test(data.listingId)) {
		query = query.eq('listing_id', data.listingId);
	} else if (typeof data.upTo === 'string' && !Number.isNaN(Date.parse(data.upTo))) {
		// As it was sent: a Date holds milliseconds, and the database's own times
		// have microseconds, so the newest notice would fall just outside.
		query = query.lte('created_at', data.upTo);
	} else {
		error(400, 'Expected upTo or listingId');
	}

	const { error: updateError } = await query;
	if (updateError) {
		console.error('Marking notifications read failed', updateError.message);
		error(500, 'Could not mark notifications read');
	}
	return new Response(null, { status: 204 });
};
