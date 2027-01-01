import { SvelteMap } from 'svelte/reactivity';
import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import { RATING_FIELDS, type ListingRatings, type Rating, type RatingField } from '#lib/ratings.ts';

/**
 * The member's own rating as it changes at a tap (spec 7.15), by listing id.
 * The other member's rating never comes from here: until both have rated only
 * the database knows it, so the comparison waits for the reload.
 */
export const ratingChanges = new Optimistic<ListingRatings>();

/** Ratings that could not be saved, by listing id: the card's form gets them back. */
export const unsavedRatings = new SvelteMap<string, Rating>();

export function setRating(
	listingId: string,
	userId: string,
	rating: Rating
): (ratings: ListingRatings) => ListingRatings {
	const mine = {
		...rating,
		listing_id: listingId,
		user_id: userId,
		own: true,
		revealed: true,
		not_there: false,
		updated_at: new Date().toISOString()
	};
	return (ratings) => ({ ...ratings, mine, iWasAway: false });
}

/** The member was not at the viewing. The other's rating comes with the reload. */
export const wasAway = (ratings: ListingRatings): ListingRatings => ({
	...ratings,
	mine: null,
	iWasAway: true
});

/** Without a rating, or a word that they were not there, the member no longer sees the other's. */
export function removeRating({ other, otherWasAway }: ListingRatings): ListingRatings {
	const blank = Object.fromEntries(RATING_FIELDS.map((field) => [field, null])) as Record<
		RatingField,
		null
	>;
	return {
		mine: null,
		other: other && { ...other, ...blank, comment: null, revealed: false },
		iWasAway: false,
		otherWasAway
	};
}
