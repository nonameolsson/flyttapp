import { listingSummary, type Notice } from '#lib/alerts.ts';
import { opinionText, questionText } from '#lib/listings/opinions.ts';
import { MAX_SINGLE_CHANGES } from '#lib/status-notices.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingOpinionRecipient } from '#lib/supabase/database.types.ts';

/**
 * Telling a member that the other one asks what they think of a home, or has
 * answered (spec 7.4): the notification text. Pure, so it can be tested.
 */

export type OpinionItem = PendingOpinionRecipient['items'][number];

const nameOf = (item: OpinionItem, language: Language) =>
	item.other_name?.trim() || m.status_notice_other_member({}, { locale: language });

/** One entry per question or answer, which opens the home where it is answered. */
export function opinionNotices(items: OpinionItem[], language: Language): Notice[] {
	const locale = { locale: language };
	return items.map((item) => {
		const name = nameOf(item, language);
		return {
			title: item.answer
				? opinionText(item.stage, item.answer, name, language)
				: m.opinion_wonders_what({ name, question: questionText(item.stage, language) }, locale),
			body: [
				listingSummary(item.listing, language),
				item.words && m.note_notice_quote({ text: item.words }, locale)
			]
				.filter(Boolean)
				.join('. '),
			url: `/listings/${item.listing.id}#question`,
			tag: `${item.kind}-${item.listing.id}`,
			renotify: true,
			kind: item.kind,
			listingId: item.listing.id
		};
	});
}

/** What is pushed: each, or after a night with many one summary that opens the in-app list. */
export function opinionPushes(items: OpinionItem[], language: Language): Notice[] {
	if (items.length <= MAX_SINGLE_CHANGES) return opinionNotices(items, language);
	const locale = { locale: language };
	return [
		{
			title: m.opinion_summary_title(
				{
					name: nameOf(items[0], language),
					count: new Set(items.map(({ listing }) => listing.id)).size
				},
				locale
			),
			body: m.status_notice_summary_body({}, locale),
			url: '/notifications',
			tag: 'questions',
			renotify: true,
			kind: 'question',
			listingId: null
		}
	];
}
