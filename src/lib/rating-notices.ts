import type { Notice } from '#lib/alerts.ts';
import { MAX_SINGLE_CHANGES } from '#lib/status-notices.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingRatingRecipient } from '#lib/supabase/database.types.ts';

/**
 * Telling a member that the other one has rated a home after a viewing (spec
 * 7.4, 7.15): the notification text. It never has the values, which a member
 * who has yet to rate must not know. Pure, so it can be tested.
 */

export type RatingItem = PendingRatingRecipient['items'][number];

const nameOf = (item: RatingItem, language: Language) =>
	item.other_name?.trim() || m.status_notice_other_member({}, { locale: language });

/** One entry per home, which opens at its rating. */
export function ratingNotices(items: RatingItem[], language: Language): Notice[] {
	const locale = { locale: language };
	return items.map((item) => {
		const { listing, mine } = item;
		const name = nameOf(item, language);
		const home = listing.address ?? listing.title ?? listing.area;
		const body =
			mine === 'rated'
				? m.rating_notice_both
				: mine === 'not_there'
					? m.rating_notice_not_there
					: m.rating_notice_your_turn;
		return {
			title: home
				? m.rating_notice_title({ name, home }, locale)
				: m.rating_notice_title_no_place({ name }, locale),
			body: body({}, locale),
			url: `/listings/${listing.id}#rating`,
			tag: `rating-${listing.id}`,
			renotify: true,
			kind: 'rating',
			listingId: listing.id
		};
	});
}

/** What is pushed: each, or after a night with many one summary that opens the in-app list. */
export function ratingPushes(items: RatingItem[], language: Language): Notice[] {
	if (items.length <= MAX_SINGLE_CHANGES) return ratingNotices(items, language);
	const locale = { locale: language };
	return [
		{
			title: m.rating_notice_summary_title(
				{ name: nameOf(items[0], language), count: items.length },
				locale
			),
			body: m.status_notice_summary_body({}, locale),
			url: '/notifications',
			tag: 'ratings',
			renotify: true,
			kind: 'rating',
			listingId: null
		}
	];
}
