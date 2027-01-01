import { dayOf, type NotificationItem } from '#lib/notifications.ts';
import { formatShortDate } from '#lib/listings/labels.ts';
import { STATUS_ENDINGS, currentStatus } from '#lib/listings/status.ts';
import { answerTitle, deadlineTitle, endOfDay, viewingTitle } from '#lib/reminders.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	Language,
	ListingChangeRow,
	ListingStatusName
} from '#lib/supabase/database.types.ts';

/**
 * How a kept notification reads in the list (spec 7.4) when it is opened,
 * which may be days after it was sent: the days are counted from now, and the
 * row knows where its home stands today. Pure, so it can be tested.
 */

/** The home a notification is about, as it is now. */
export type NoticeListing = {
	address: string | null;
	rent_sek: number | null;
	available_from: string | null;
	closes_at: string | null;
	removed_at: string | null;
	/** When a member last said that they keep waiting for the landlord. */
	kept_waiting_at: string | null;
	/** The latest letter they say they sent; only looked up for a home with such a question. */
	letter_at?: string | null;
	/** The reader has a question about it they have not answered. */
	asked?: boolean;
	/** When the reader last said what they thought of it, or that they were not there (spec 7.15). */
	rated_at?: string | null;
	listing_status: {
		status: ListingStatusName;
		viewing_at: string | null;
		answer_by: string | null;
		changed_at: string;
	}[];
	listing_hidden: { hidden_at: string } | null;
};

/** `listing` is null for a summary. */
export type ListedNotice = NotificationItem & {
	listing: NoticeListing | null;
	/** What a source changed, for a notification that tells it. */
	change: Pick<ListingChangeRow, 'field' | 'new_value'> | null;
};

/** What a home has come to since: a status, hidden by the household, or gone at its source. */
export type NoticeMark = Exclude<ListingStatusName, 'new'> | 'hidden' | 'removed';

export type NoticeView = {
	item: ListedNotice;
	title: string;
	/** The match of a new home, 0 to 100, which stands on the slip's stub. */
	score: number | null;
	/** The home's street, when the body starts with it. */
	home: string | null;
	/** The body after `home`. */
	text: string;
	mark: NoticeMark | null;
	/** Nothing left to act on: the day has passed, or the home is out of the search. */
	over: boolean;
	/** Not opened yet, and still news. */
	isNew: boolean;
	/** When a coming last day or viewing is, as a time to sort by. */
	soon: number | null;
};

/** After this many days a notification is no longer news, opened or not. */
export const NEW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

function markOf(listing: NoticeListing, kind: ListedNotice['kind']): NoticeMark | null {
	const status = currentStatus(listing.listing_status)?.status ?? 'new';
	if (isEnding(status)) return status;
	if (listing.listing_hidden) return 'hidden';
	// Its own text already says that the home is gone.
	if (listing.removed_at && kind !== 'removed') return 'removed';
	return status === 'new' ? null : status;
}

function isEnding(status: ListingStatusName): status is (typeof STATUS_ENDINGS)[number] {
	return (STATUS_ENDINGS as readonly ListingStatusName[]).includes(status);
}

/** The body with the street first, also in one sent before bodies began with it. */
function bodyOf(item: ListedNotice): { home: string | null; text: string } {
	const address = item.listing?.address;
	// A note's or a rating's title names the home, and a moving task is not about it.
	if (['note', 'rating', 'task_given'].includes(item.kind) || !address || !item.body)
		return { home: null, text: item.body };
	if (item.body.startsWith(address))
		return { home: address, text: item.body.slice(address.length) };
	if (item.body.includes(address)) return { home: null, text: item.body };
	return { home: address, text: ` · ${item.body}` };
}

/** Whether a told change still holds: the home says the same, and its last day can still be met. */
function changeOver(
	change: NonNullable<ListedNotice['change']>,
	listing: NoticeListing,
	status: ListingStatusName,
	timeZone: string,
	now: Date
): boolean {
	switch (change.field) {
		case 'returned':
			return false;
		case 'rent_sek':
			return listing.rent_sek !== Number(change.new_value);
		case 'available_from':
			return listing.available_from !== change.new_value;
		case 'closes_at': {
			if (!listing.closes_at || listing.closes_at !== change.new_value || status !== 'saved')
				return true;
			const end = endOfDay(listing.closes_at, timeZone);
			return end !== null && Date.parse(end) <= now.getTime();
		}
	}
}

export function noticeView(
	item: ListedNotice,
	language: Language,
	timeZone: string,
	now = new Date()
): NoticeView {
	const { listing, kind } = item;
	const mark = listing && markOf(listing, kind);
	const status = (listing && currentStatus(listing.listing_status)?.status) ?? 'new';
	let title = item.title;
	let score: number | null = null;
	let target: number | null = null;
	let answered = false;
	let body = item.body;

	if (kind === 'alert') {
		const match = /(\d{1,3})\/100/.exec(item.title);
		if (match) {
			score = Number(match[1]);
			title = m.notifications_new_home({}, { locale: language });
		}
	} else if (kind === 'deadline' && listing?.closes_at) {
		title = deadlineTitle(listing.closes_at, language, timeZone, now);
		target = Date.parse(endOfDay(listing.closes_at, timeZone) ?? '') || null;
		// The reminder was to apply, which is done once the home is past Saved.
		answered = status !== 'saved';
	} else if (kind === 'viewing' && listing) {
		// The booking as it stands, or the last one when the home has moved on.
		const booked = currentStatus(listing.listing_status.filter((change) => change.viewing_at));
		if (booked?.viewing_at) {
			title = viewingTitle(new Date(booked.viewing_at), language, timeZone, now);
			target = Date.parse(booked.viewing_at);
			answered = status !== 'viewing_booked';
		}
	} else if (kind === 'answer' && listing) {
		// The day as it stands, or the last one when the offer has been answered.
		const offer = currentStatus(listing.listing_status.filter((change) => change.answer_by));
		if (offer?.answer_by) {
			title = answerTitle(offer.answer_by, language, timeZone, now);
			target = Date.parse(endOfDay(offer.answer_by, timeZone) ?? '') || null;
			// A day taken away leaves nothing to remind of.
			answered = status !== 'offered' || !currentStatus(listing.listing_status)?.answer_by;
		}
	} else if (kind === 'follow_up' && listing) {
		// Answered by any other status, by writing again and by saying that they keep waiting.
		const since = (at: string | null | undefined) =>
			!!at && Date.parse(at) > Date.parse(item.created_at);
		const wrote = since(listing.letter_at);
		const waits = since(listing.kept_waiting_at);
		answered = status !== 'applied' || wrote || waits;
		// What was asked for is done: the row says what came of it, not what to do. Any other
		// status stands below as the mark.
		if (answered && listing.address)
			body = [
				listing.address,
				status !== 'applied'
					? ''
					: wrote
						? `. ${m.notifications_wrote_again(
								{ date: formatShortDate(listing.letter_at!, timeZone, now).replace(/\.$/, '') },
								{ locale: language }
							)}`
						: `. ${m.notifications_waiting({}, { locale: language })}`
			].join('');
	} else if (kind === 'question' && listing) {
		answered = listing.asked === false;
	} else if (kind === 'rating' && listing) {
		// It asked them to rate the home, which is done.
		answered = !!listing.rated_at && listing.rated_at > item.created_at;
	} else if (kind === 'listing_change' && listing && item.change) {
		answered = changeOver(item.change, listing, status, timeZone, now);
	}

	// Without a date to count from, the sent title ("tomorrow") holds for its own day only.
	const undated =
		target === null &&
		(kind === 'deadline' || kind === 'viewing' || kind === 'answer') &&
		dayOf(item.created_at, timeZone) < dayOf(now.toISOString(), timeZone);
	const passed = undated || (target !== null && target <= now.getTime());
	// What the other member did is news, also when it took the home out of the search.
	const outOfSearch =
		kind !== 'status_change' &&
		kind !== 'note' &&
		kind !== 'opinion' &&
		kind !== 'rating' &&
		(mark === 'hidden' || mark === 'removed' || mark === 'rejected' || mark === 'declined');
	const over = passed || answered || outOfSearch;
	return {
		item,
		title,
		score,
		...bodyOf({ ...item, body }),
		mark,
		over,
		isNew:
			!over && !item.opened_at && now.getTime() - Date.parse(item.created_at) < NEW_DAYS * DAY_MS,
		soon: over ? null : target
	};
}

/**
 * Splits the list (newest first) into what is soon, the nearest day first, and
 * the rest in its own order. Of several reminders about the same last day or
 * viewing only the newest is soon; the earlier ones are over.
 */
export function splitSoon(views: NoticeView[]): { soon: NoticeView[]; rest: NoticeView[] } {
	const taken = new Set<string>();
	const soon: NoticeView[] = [];
	const rest: NoticeView[] = [];
	for (const view of views) {
		const about = `${view.item.kind}:${view.item.listing_id}`;
		if (view.soon === null) rest.push(view);
		else if (taken.has(about)) rest.push({ ...view, over: true, isNew: false, soon: null });
		else {
			taken.add(about);
			soon.push(view);
		}
	}
	soon.sort((a, b) => a.soon! - b.soon!);
	return { soon, rest };
}
