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
		updated_at: new Date().toISOString()
	};
	return ({ other }) => ({ mine, other });
}

/** Without a rating of their own the member no longer sees the other's. */
export function removeRating({ other }: ListingRatings): ListingRatings {
	const blank = Object.fromEntries(RATING_FIELDS.map((field) => [field, null])) as Record<
		RatingField,
		null
	>;
	return { mine: null, other: other && { ...other, ...blank, comment: null, revealed: false } };
}
