import { error, json } from '@sveltejs/kit';
import { countUnread } from '#lib/server/notifications.ts';
import { countDueToday } from '#lib/server/ongoing.ts';
import type { RequestHandler } from './$types';

/** The signed-in member's unread count (spec 7.4) and what is due today (spec 7.3), asked when the app comes back on screen. */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Not signed in');
	const [unread, dueToday] = await Promise.all([
		countUnread(locals.supabase, locals.user.id),
		countDueToday(locals.supabase, locals.user.id)
	]);
	if (unread === null) error(500, 'Could not count notifications');
	return json({ unread, dueToday }, { headers: { 'cache-control': 'no-store' } });
};
