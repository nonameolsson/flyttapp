import { isQuietTime, listingSummary, type Notice } from '#lib/alerts.ts';
import { statusLabel } from '#lib/listings/labels.ts';
import { isSameStatus } from '#lib/listings/status.ts';
import { m } from '#lib/paraglide/messages.js';
import { memberTimeZone, shortDayAndTime } from '#lib/reminders.ts';
import type { Language, PendingStatusRecipient } from '#lib/supabase/database.types.ts';

/**
 * Telling a member when the other member changes a listing's status or books a
 * viewing (spec 7.4): what is worth telling and the notification text. Pure,
 * so it can be tested without a database or a push service.
 */

/** More changes than this at once (for example after quiet hours) become one push. */
export const MAX_SINGLE_CHANGES = 3;

export type StatusNoticeChange = PendingStatusRecipient['changes'][number];

/** Whether the status ended up where the member last knew it, so there is nothing to tell. */
export function takenBack(change: StatusNoticeChange): boolean {
	return isSameStatus(change.before, change);
}

/** True when it is the member's quiet hours now, so their pushes wait. */
export function statusNoticesHeld(
	preferences: PendingStatusRecipient['preferences'],
	now = new Date()
): boolean {
	return isQuietTime(
		now,
		preferences.quiet_hours_start,
		preferences.quiet_hours_end,
		preferences.time_zone
	);
}

function title(change: StatusNoticeChange, language: Language, timeZone: string): string {
	const locale = { locale: language };
	const name = change.changed_by_name?.trim() || m.status_notice_other_member({}, locale);
	switch (change.status) {
		case 'new':
			return m.status_notice_removed({ name }, locale);
		case 'saved':
			return m.status_notice_saved({ name }, locale);
		case 'viewing_booked': {
			if (!change.viewing_at) return m.status_notice_viewing({ name }, locale);
			const date = shortDayAndTime(new Date(change.viewing_at), language, timeZone);
			return change.before.status === 'viewing_booked' && change.before.viewing_at
				? m.status_notice_viewing_moved({ name, date }, locale)
				: m.status_notice_viewing_at({ name, date }, locale);
		}
		default:
			return m.status_notice_status(
				{ name, status: statusLabel[change.status]({}, locale) },
				locale
			);
	}
}

/** One entry per change for the in-app list, in the member's language. */
export function statusNotices(
	changes: StatusNoticeChange[],
	recipient: Pick<PendingStatusRecipient, 'language' | 'preferences'>
): Notice[] {
	const { language, preferences } = recipient;
	const timeZone = memberTimeZone(preferences);
	return changes.map((change) => ({
		title: title(change, language, timeZone),
		body: listingSummary(change.listing, language),
		url: `/listings/${change.listing.id}`,
		// Its own tag per change: a push that replaces one still on the screen
		// arrives without a sound.
		tag: `status-${change.notices.at(-1)?.status_id}`,
		kind: 'status_change',
		listingId: change.listing.id
	}));
}

/** What is pushed for those entries: each, or one summary that opens the in-app list. */
export function statusPushes(notices: Notice[], language: Language): Notice[] {
	if (notices.length <= MAX_SINGLE_CHANGES) return notices;
	const locale = { locale: language };
	return [
		{
			title: m.status_notice_summary_title({ count: notices.length }, locale),
			body: m.status_notice_summary_body({}, locale),
			url: '/notifications',
			tag: 'status-changes',
			kind: 'status_change',
			listingId: null
		}
	];
}
