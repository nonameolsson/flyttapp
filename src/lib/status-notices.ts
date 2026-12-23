import { isQuietTime, listingSummary, type Notice } from '#lib/alerts.ts';
import { statusLabel } from '#lib/listings/labels.ts';
import { STATUS_ENDINGS, STATUS_STEPS, isSameStatus } from '#lib/listings/status.ts';
import { m } from '#lib/paraglide/messages.js';
import { memberTimeZone, shortDay, shortDayAndTime } from '#lib/reminders.ts';
import type {
	Language,
	ListingStatusName,
	PendingStatusRecipient,
	StatusChangesMode
} from '#lib/supabase/database.types.ts';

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
	preferences: Pick<
		PendingStatusRecipient['preferences'],
		'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'
	>,
	now = new Date()
): boolean {
	return isQuietTime(
		now,
		preferences.quiet_hours_start,
		preferences.quiet_hours_end,
		preferences.time_zone
	);
}

/** Whether a status goes back to an earlier step, rather than on with the search. */
function isStepBack({ before, status }: StatusNoticeChange): boolean {
	const endings = STATUS_ENDINGS as readonly string[];
	if (endings.includes(status)) return false;
	if (endings.includes(before.status)) {
		// A no can turn into an offer; only an offer the household declined comes back.
		return ['saved', 'applied'].includes(status) || before.status === 'declined';
	}
	// Applying after a viewing is the usual order for many landlords.
	if (before.status === 'viewing_booked' && status === 'applied') return false;
	const steps = STATUS_STEPS as readonly string[];
	return steps.indexOf(before.status) > steps.indexOf(status);
}

/** The time of a booked viewing that lies ahead and that the change took away. */
function lostViewing(change: StatusNoticeChange, now: Date): Date | null {
	const { before } = change;
	if (before.status !== 'viewing_booked' || !before.viewing_at || change.viewing_at) return null;
	const at = new Date(before.viewing_at);
	return at > now ? at : null;
}

/** Whether a change is about a viewing, which comes first in a summary. */
function aboutViewing(change: StatusNoticeChange, now: Date): boolean {
	return change.status === 'viewing_booked' || lostViewing(change, now) !== null;
}

/**
 * Whether the member wants to be told. "Important" leaves out what only sorts
 * the household's list: a home saved, applied for or taken out of Saved.
 */
export function wantsToKnow(
	change: StatusNoticeChange,
	mode: StatusChangesMode,
	now = new Date()
): boolean {
	if (mode !== 'important') return mode === 'all';
	return aboutViewing(change, now) || !['new', 'saved', 'applied'].includes(change.status);
}

type Wording = { title: string; /** Sentences after the home's own line. */ more: string[] };

function wording(
	change: StatusNoticeChange,
	language: Language,
	timeZone: string,
	now: Date
): Wording {
	const locale = { locale: language };
	const { before, status } = change;
	const name = change.changed_by_name?.trim() || m.status_notice_other_member({}, locale);
	const label = (of: ListingStatusName) => statusLabel[of]({}, locale);
	const lost = lostViewing(change, now);
	const lostDate = lost && shortDayAndTime(lost, language, timeZone);

	if (status === 'viewing_booked') {
		if (change.viewing_at) {
			const date = shortDayAndTime(new Date(change.viewing_at), language, timeZone);
			const moved = before.status === 'viewing_booked' && before.viewing_at;
			return {
				title: moved
					? m.status_notice_viewing_moved({ name, date }, locale)
					: m.status_notice_viewing_at({ name, date }, locale),
				more: []
			};
		}
		return {
			title: lostDate
				? m.status_notice_viewing_time_removed({ name, date: lostDate }, locale)
				: m.status_notice_viewing({ name }, locale),
			more: []
		};
	}

	// Someone may be on their way there: the viewing matters more than the step it went back to.
	if (lostDate && (status === 'new' || status === 'saved' || status === 'applied')) {
		return {
			title: m.status_notice_viewing_removed({ name, date: lostDate }, locale),
			more: [
				m.status_notice_now(
					{ status: status === 'new' ? m.status_unsave({}, locale) : label(status) },
					locale
				)
			]
		};
	}

	// The day to answer by, set or moved on an offer the member knew of.
	if (status === 'offered' && before.status === 'offered') {
		return {
			title: change.answer_by
				? m.status_notice_answer_by({ name, date: shortDay(change.answer_by, language) }, locale)
				: m.status_notice_answer_by_removed({ name }, locale),
			more: []
		};
	}

	const more = lostDate ? [m.status_notice_viewing_gone({ date: lostDate }, locale)] : [];
	if (status === 'new') {
		return {
			title:
				before.status === 'saved'
					? m.status_notice_removed({ name }, locale)
					: m.status_notice_cleared({ name, status: label(before.status) }, locale),
			more
		};
	}
	if (isStepBack(change)) {
		return { title: m.status_notice_back({ name, status: label(status) }, locale), more };
	}
	// What the landlord decided, or both did, is not put in one member's name.
	const by = m.status_notice_changed_by({ name }, locale);
	switch (status) {
		case 'saved':
			return { title: m.status_notice_saved({ name }, locale), more };
		case 'applied':
			return { title: m.status_notice_applied({ name }, locale), more };
		case 'declined':
			return { title: m.status_notice_declined({ name }, locale), more };
		case 'offered':
			return {
				title: m.status_notice_offered({}, locale),
				more: [
					by,
					...(change.answer_by
						? [m.reply_answer_by({ date: shortDay(change.answer_by, language) }, locale)]
						: []),
					...more
				]
			};
		case 'rejected':
			return { title: m.status_notice_rejected({}, locale), more: [by, ...more] };
		case 'signed':
			return { title: m.status_notice_signed({}, locale), more: [by, ...more] };
	}
}

type Reader = Pick<PendingStatusRecipient, 'language' | 'preferences'>;

/** One entry per change for the in-app list, in the member's language. */
export function statusNotices(
	changes: StatusNoticeChange[],
	{ language, preferences }: Reader,
	now = new Date()
): Notice[] {
	const timeZone = memberTimeZone(preferences);
	return changes.map((change) => {
		const { title, more } = wording(change, language, timeZone, now);
		return {
			title,
			body: [listingSummary(change.listing, language), ...more].filter(Boolean).join('. '),
			url: `/listings/${change.listing.id}`,
			// Its own tag per change: a push that replaces one still on the screen
			// arrives without a sound.
			tag: `status-${change.notices.at(-1)?.status_id}`,
			kind: 'status_change',
			listingId: change.listing.id
		};
	});
}

/** Lines of a summary that say what happened; the rest is counted. */
const MAX_SUMMARY_LINES = 2;

/**
 * What is pushed for those changes: each, or one summary that opens the in-app
 * list. The summary says the important ones, viewings first, and counts the rest.
 */
export function statusPushes(
	changes: StatusNoticeChange[],
	reader: Reader,
	now = new Date()
): Notice[] {
	const notices = statusNotices(changes, reader, now);
	if (notices.length <= MAX_SINGLE_CHANGES) return notices;
	const locale = { locale: reader.language };
	const told = changes
		.map((change, i) => ({ change, title: notices[i].title }))
		.filter(({ change }) => wantsToKnow(change, 'important', now))
		.sort((a, b) => Number(aboutViewing(b.change, now)) - Number(aboutViewing(a.change, now)))
		.slice(0, MAX_SUMMARY_LINES)
		.map(({ title }) => title);
	// A household has two members, so the other one made them all.
	const name = changes[0].changed_by_name?.trim() || m.status_notice_other_member({}, locale);
	return [
		{
			title: m.status_notice_summary_title({ name, count: notices.length }, locale),
			body: told.length
				? [
						...told,
						m.status_notice_summary_more({ count: notices.length - told.length }, locale)
					].join('\n')
				: m.status_notice_summary_body({}, locale),
			url: '/notifications',
			tag: 'status-changes',
			kind: 'status_change',
			listingId: null
		}
	];
}
