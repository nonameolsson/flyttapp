import { error } from '@sveltejs/kit';
import { NOTIFICATION_LIST_DEPENDENCY, NOTIFICATION_PAGE_SIZE } from '#lib/notifications.ts';
import { isOpenQuestion } from '#lib/listings/opinions.ts';
import { isSentNote } from '#lib/messages.ts';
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
					listing_hidden (hidden_at), kept_waiting_at,
					listing_opinion (user_id, asked_by, asked_at, answered_at),
					listing_rating (updated_at)),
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
	// Has the household written again since they were asked about the application?
	const asked = notifications.filter(({ kind }) => kind === 'follow_up');
	const letters = new Map<string, string>();
	if (asked.length > 0) {
		const { data: notes, error: notesError } = await locals.supabase
			.from('listing_note')
			.select('listing_id, body, created_at')
			.in('listing_id', [...new Set(asked.flatMap(({ listing_id }) => listing_id ?? []))])
			.gt('created_at', asked.at(-1)!.created_at)
			.order('created_at');
		// Without them the question only stands open a little longer.
		if (notesError) console.error('Loading sent letters failed', notesError.message);
		for (const { listing_id, body, created_at } of notes ?? [])
			if (isSentNote(body)) letters.set(listing_id, created_at);
	}
	return {
		notifications: notifications.map((item) => ({
			...item,
			listing: item.listing && {
				...item.listing,
				letter_at: letters.get(item.listing_id ?? '') ?? null,
				// RLS gives only the reader's own.
				rated_at: item.listing.listing_rating[0]?.updated_at ?? null,
				asked: item.listing.listing_opinion.some(
					(opinion) => opinion.user_id === locals.user!.id && isOpenQuestion(opinion)
				)
			}
		})),
		timeZone: preferences?.time_zone ?? 'Europe/Stockholm'
	};
};
