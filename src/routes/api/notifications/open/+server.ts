import { error, json } from '@sveltejs/kit';
import { countUnread } from '#lib/server/notifications.ts';
import type { RequestHandler } from './$types';

/**
 * Marks the signed-in member's notifications as opened, and so also read (spec
 * 7.4). Body: { id } for one row of the list, { listingId } for those about a
 * home that was opened, or { url } for those leading to the page a push
 * opened. Answers with the unread count. RLS limits the update to the member's
 * own notifications.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const data = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!data || typeof data !== 'object') error(400, 'Expected a JSON object');

	const now = new Date().toISOString();
	const update = locals.supabase
		.from('notification')
		.update({ read_at: now, opened_at: now })
		.eq('user_id', locals.user.id)
		.is('opened_at', null);

	let query;
	if (isId(data.id)) query = update.eq('id', data.id);
	else if (isId(data.listingId)) query = update.eq('listing_id', data.listingId);
	else if (typeof data.url === 'string' && data.url.startsWith('/')) {
		query = update.eq('url', data.url);
	} else error(400, 'Expected id, listingId or url');

	const { error: updateError } = await query;
	if (updateError) {
		console.error('Marking notifications opened failed', updateError.message);
		error(500, 'Could not mark notifications opened');
	}
	return json({ unread: await countUnread(locals.supabase, locals.user.id) });
};
