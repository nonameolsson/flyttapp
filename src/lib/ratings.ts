import { hasPersonnummer } from '#lib/finance/finance.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	ListingRatingFields,
	ListingRatingView,
	ListingStatusName
} from '#lib/supabase/database.types.ts';

/**
 * The household rating after a viewing (spec 7.15): each member rates a
 * listing on their own, 1 to 5 overall and per aspect, and the app shows
 * where the two agree. Separate from the score (spec 6): a rating never
 * feeds into the score or alerts. Pure, so it can be tested.
 *
 * Blind until both have rated: the database returns the other member's
 * values only once the caller has rated, or has said that they were not at the
 * viewing (`listing_ratings()`).
 */

/** Where a rating that is picked and not saved is kept on the device, with the member and the listing. */
export const RATING_PREFIX = 'flyttapp:rating:';

/** The aspects, in the order the card shows them; the table has a column per aspect. */
export const RATING_ASPECTS = [
	'light',
	'layout',
	'condition',
	'kitchen_bath',
	'noise',
	'neighbourhood',
	'outdoor',
	'storage'
] as const;

export type RatingAspect = (typeof RATING_ASPECTS)[number];

/** The overall rating and every aspect. */
export const RATING_FIELDS = ['overall', ...RATING_ASPECTS] as const;
export type RatingField = (typeof RATING_FIELDS)[number];

export const RATING_STEPS = [1, 2, 3, 4, 5] as const;
export const MAX_RATING_COMMENT = 2000;

export type RatingValues = Record<RatingField, number | null>;
export type Rating = RatingValues & { comment: string | null };

export const ratingLabel: Record<RatingField, () => string> = {
	overall: () => m.rating_overall(),
	light: () => m.rating_aspect_light(),
	layout: () => m.rating_aspect_layout(),
	condition: () => m.rating_aspect_condition(),
	kitchen_bath: () => m.rating_aspect_kitchen_bath(),
	noise: () => m.rating_aspect_noise(),
	neighbourhood: () => m.rating_aspect_neighbourhood(),
	outdoor: () => m.rating_aspect_outdoor(),
	storage: () => m.rating_aspect_storage()
};

/** Two ratings agree on an aspect when they are at most this far apart. */
export const AGREE_WITHIN = 1;

export type RatingFormResult =
	{ ok: true; rating: Rating } | { ok: false; reason: 'empty' | 'invalid' | 'personnummer' };

/** The rating card's form: each field empty or 1 to 5, and an optional comment. */
export function parseRatingForm(form: FormData): RatingFormResult {
	const values = {} as RatingValues;
	for (const field of RATING_FIELDS) {
		const raw = form.get(field);
		const text = typeof raw === 'string' ? raw.trim() : '';
		if (text === '') {
			values[field] = null;
			continue;
		}
		const value = Number(text);
		if (!Number.isInteger(value) || value < 1 || value > 5) return { ok: false, reason: 'invalid' };
		values[field] = value;
	}
	const rawComment = form.get('comment');
	const comment = typeof rawComment === 'string' ? rawComment.trim() : '';
	if (comment.length > MAX_RATING_COMMENT) return { ok: false, reason: 'invalid' };
	if (hasPersonnummer(comment)) return { ok: false, reason: 'personnummer' };
	if (!comment && RATING_FIELDS.every((field) => values[field] === null)) {
		return { ok: false, reason: 'empty' };
	}
	return { ok: true, rating: { ...values, comment: comment || null } };
}

/** The rating values of a row, for the form or the agreement. */
export function ratingValues(row: ListingRatingFields): RatingValues {
	return Object.fromEntries(
		RATING_FIELDS.map((field) => [field, row[field] ?? null])
	) as RatingValues;
}

export type AgreementState = 'agree' | 'differ' | 'missing';

export type AspectAgreement = {
	aspect: RatingAspect;
	a: number | null;
	b: number | null;
	state: AgreementState;
};

export type Agreement = {
	/** Every aspect at least one of the two rated, in the card's order. */
	aspects: AspectAgreement[];
	agree: AspectAgreement[];
	differ: AspectAgreement[];
	/** Rated by only one of the two. */
	missing: AspectAgreement[];
	/** The mean of the two overall ratings, or the one there is; null without any. */
	overallMean: number | null;
};

/** Where two ratings agree (at most one step apart) and where they differ. */
export function agreement(a: RatingValues, b: RatingValues): Agreement {
	const aspects = RATING_ASPECTS.flatMap((aspect): AspectAgreement[] => {
		const [x, y] = [a[aspect], b[aspect]];
		if (x === null && y === null) return [];
		const state: AgreementState =
			x === null || y === null ? 'missing' : Math.abs(x - y) <= AGREE_WITHIN ? 'agree' : 'differ';
		return [{ aspect, a: x, b: y, state }];
	});
	return {
		aspects,
		agree: aspects.filter((x) => x.state === 'agree'),
		differ: aspects.filter((x) => x.state === 'differ'),
		missing: aspects.filter((x) => x.state === 'missing'),
		overallMean: mean([a.overall, b.overall])
	};
}

function mean(values: (number | null)[]): number | null {
	const known = values.filter((v): v is number => v !== null);
	return known.length ? known.reduce((sum, v) => sum + v, 0) / known.length : null;
}

/**
 * Where the rating card stands on the listing page: on the page for a
 * viewing booked or later, behind "We've seen it" before that, and not at
 * all for a listing nobody has saved. A listing someone has rated, or said
 * they did not see, always shows the card.
 */
export function ratingOffer(
	status: ListingStatusName | null,
	anySaid: boolean
): 'card' | 'link' | null {
	if (anySaid) return 'card';
	switch (status) {
		case 'viewing_booked':
		case 'offered':
		case 'signed':
		case 'declined':
			return 'card';
		case 'saved':
		case 'applied':
		case 'rejected':
			return 'link';
		default:
			return null;
	}
}

/** The household's ratings of one listing, from `listing_ratings()`. */
export type ListingRatings = {
	mine: ListingRatingView | null;
	/** The other member's rating; its values are null unless `revealed`. */
	other: ListingRatingView | null;
	/** Who has said that they were not at the viewing. They have no rating above. */
	iWasAway: boolean;
	otherWasAway: boolean;
};

export const NO_RATINGS: ListingRatings = {
	mine: null,
	other: null,
	iWasAway: false,
	otherWasAway: false
};

export function splitRatings(rows: readonly ListingRatingView[]): ListingRatings {
	const mine = rows.find((row) => row.own) ?? null;
	const other = rows.find((row) => !row.own) ?? null;
	return {
		mine: mine?.not_there ? null : mine,
		other: other?.not_there ? null : other,
		iWasAway: mine?.not_there ?? false,
		otherWasAway: other?.not_there ?? false
	};
}

/** Somebody has rated the home, or said that they were not there. */
export const anythingSaid = ({ mine, other, iWasAway, otherWasAway }: ListingRatings): boolean =>
	mine !== null || other !== null || iWasAway || otherWasAway;

/** The member has said their part: the home asks them for no rating. */
export const haveISaid = ({ mine, iWasAway }: ListingRatings): boolean => mine !== null || iWasAway;

/**
 * The household's rating when only one of the two was there: that member's own,
 * never both's. Null while the other one's is still to come or hidden.
 */
export function onlyRating(ratings: ListingRatings): ListingRatingView | null {
	if (ratings.mine && ratings.otherWasAway) return ratings.mine;
	if (ratings.iWasAway && ratings.other?.revealed) return ratings.other;
	return null;
}

/**
 * The small mark on a saved listing's card: how many of the two have rated,
 * the mean overall once both have (and the caller can see both), or the one
 * overall there is when the other was not at the viewing.
 */
export type RatingMark = { rated: number; mean: number | null; only: number | null };

export function ratingMarks(rows: readonly ListingRatingView[]): Record<string, RatingMark> {
	const byListing = new Map<string, ListingRatingView[]>();
	for (const row of rows)
		byListing.set(row.listing_id, [...(byListing.get(row.listing_id) ?? []), row]);
	return Object.fromEntries(
		[...byListing].map(([id, list]) => {
			const ratings = splitRatings(list);
			const given = [ratings.mine, ratings.other].filter((row) => row !== null);
			const both = given.length === 2 && given.every((row) => row.revealed);
			const overall = given.map((row) => row.overall);
			return [
				id,
				{
					rated: given.length,
					mean: both && overall.every((v) => v !== null) ? mean(overall) : null,
					only: onlyRating(ratings)?.overall ?? null
				}
			];
		})
	);
}
