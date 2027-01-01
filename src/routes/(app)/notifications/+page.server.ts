import { error } from '@sveltejs/kit';
import { NOTIFICATION_LIST_DEPENDENCY, NOTIFICATION_PAGE_SIZE } from '#lib/notifications.ts';
import type { PageServerLoad } from './$types';

/**
 * The in-app notification list (spec 7.4, 7.7). Loading it marks nothing as
 * read, since links preload on hover; the page does that once it is shown.
 */
export const load: PageServerLoad = async ({ locals, depends }) => {
	depends(NOTIFICATION_LIST_DEPENDENCY);
	const [{ data: notifications, error: listError }, { data: preferences }] = await Promise.all([
		// RLS returns only the user's own notifications.
		locals.supabase
			.from('notification')
			.select(
				`id, kind, listing_id, title, body, url, created_at, read_at, opened_at,
				listing (title, type, address, area, rent_sek, rooms, size_m2, available_from, closes_at, removed_at,
					listing_status (status, viewing_at, answer_by, changed_at),
					listing_hidden (hidden_at), kept_waiting_at),
				change:listing_change (field, new_value)`
			)
			.order('created_at', { ascending: false })
			.limit(NOTIFICATION_PAGE_SIZE),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single()
	]);
	if (listError) {
		console.error('Loading notifications failed', listError.message);
		error(500, 'Notifications could not be loaded');
	}
	return {
		notifications,
		timeZone: preferences?.time_zone ?? 'Europe/Stockholm'
	};
};
