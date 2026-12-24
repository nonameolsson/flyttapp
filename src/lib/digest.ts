import { listingSummary, type Notice } from '#lib/alerts.ts';
import { warningNote } from '#lib/listings/warning-labels.ts';
import type { AreaCenter } from '#lib/area.ts';
import { m } from '#lib/paraglide/messages.js';
import { scoreListing, secondHandRuledOut } from '#lib/scoring.ts';
import type { Language, PendingDigestRecipient } from '#lib/supabase/database.types.ts';

/**
 * The daily digest of new listings (spec 7.4, issue #54): once a day, one
 * notification with how many listings are new in the household's areas and
 * the best few by the member's own score. The database decides when a
 * digest is due (`pending_digests()`); this picks what it says. Pure, so it
 * can be tested without a database or a push service.
 */

/** How many of the best listings the digest names. */
export const DIGEST_BEST = 3;

/** The most listings the digest's link marks in the feed (`parseNewIds` reads 50). */
const DIGEST_LINK_IDS = 50;

type DigestListing = PendingDigestRecipient['listings'][number];

export type DigestContent = {
	/** Every new listing, over budget or far away too, but no second-hand home ruled out. */
	count: number;
	/** The best few within the member's hard filters, best first. */
	best: { listing: DigestListing; score: number }[];
	/** The counted listings, those within the filters first, best score first. */
	ids: string[];
};

/** What the member's digest says: the count, the best few and the listings to mark. */
export function chooseDigest(
	recipient: Pick<PendingDigestRecipient, 'preferences' | 'listings'>,
	areas: { center: AreaCenter }[],
	now = new Date()
): DigestContent {
	// A second-hand home the member ruled out is not counted or marked at all.
	const scored = recipient.listings
		.filter((listing) => !secondHandRuledOut(listing, recipient.preferences, now))
		.map((listing) => ({
			listing,
			result: scoreListing(listing, recipient.preferences, areas, now)
		}))
		.sort(
			(a, b) => Number(a.result.hidden) - Number(b.result.hidden) || b.result.score - a.result.score
		);
	return {
		count: scored.length,
		best: scored
			.filter(({ result }) => !result.hidden)
			.slice(0, DIGEST_BEST)
			.map(({ listing, result }) => ({ listing, score: result.score })),
		ids: scored.map(({ listing }) => listing.id)
	};
}

/**
 * The digest notification in the member's language, or null when nothing is
 * new: an empty digest is not sent. Tapping it opens the feed with the new
 * listings marked and first.
 */
export function digestNotice(digest: DigestContent, language: Language): Notice | null {
	if (digest.count === 0) return null;
	const locale = { locale: language };
	const title =
		digest.count === 1
			? m.digest_title_one({}, locale)
			: m.digest_title({ count: digest.count }, locale);
	const body =
		digest.best.length === 0
			? m.digest_none_within_filters({}, locale)
			: digest.best
					.map(({ listing, score }) =>
						[score, warningNote(listing, language), listingSummary(listing, language)]
							.filter(Boolean)
							.join(' · ')
					)
					.join('\n');
	return {
		title,
		body,
		url: `/?new=${digest.ids.slice(0, DIGEST_LINK_IDS).join(',')}`,
		tag: 'digest',
		kind: 'digest',
		listingId: null
	};
}
