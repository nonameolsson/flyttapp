import { error, json } from '@sveltejs/kit';
import { countUnread } from '#lib/server/notifications.ts';
import type { RequestHandler } from './$types';

/** The signed-in member's unread count, asked when the app comes back on screen (spec 7.4). */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const unread = await countUnread(locals.supabase, locals.user.id);
	if (unread === null) error(500, 'Could not count notifications');
	return json({ unread }, { headers: { 'cache-control': 'no-store' } });
};
