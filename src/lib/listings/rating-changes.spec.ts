import { describe, expect, it } from 'vitest';
import { NO_RATINGS, RATING_FIELDS, type ListingRatings, type Rating } from '#lib/ratings.ts';
import { removeRating, setRating, wasAway } from './rating-changes.ts';

const rating = (overall: number | null, comment: string | null = null): Rating => ({
	...(Object.fromEntries(RATING_FIELDS.map((field) => [field, null])) as Omit<Rating, 'comment'>),
	overall,
	comment
});
const row = (own: boolean, revealed: boolean, values: Rating) => ({
	...values,
	listing_id: 'l1',
	user_id: own ? 'alex' : 'sam',
	own,
	revealed,
	not_there: false,
	updated_at: '2026-12-18T10:00:00Z'
});

describe('a rating before the server has answered', () => {
	it('is the member’s own, and leaves the other’s hidden', () => {
		const ratings: ListingRatings = {
			...NO_RATINGS,
			other: row(false, false, rating(null))
		};
		const next = setRating('l1', 'alex', rating(4))(ratings);
		expect(next.mine).toMatchObject({ overall: 4, own: true });
		expect(next.other).toBe(ratings.other);
	});

	it('hides the other’s rating again when the member’s own is removed', () => {
		const ratings: ListingRatings = {
			...NO_RATINGS,
			mine: row(true, true, rating(4)),
			other: row(false, true, rating(2, 'Dark'))
		};
		const next = removeRating(ratings);
		expect(next.mine).toBeNull();
		expect(next.other).toMatchObject({ overall: null, comment: null, revealed: false });
		expect(removeRating(NO_RATINGS)).toEqual(NO_RATINGS);
	});

	it('is taken back to "not there" and from it, with the other’s left to the server', () => {
		const hidden: ListingRatings = { ...NO_RATINGS, other: row(false, false, rating(null)) };
		const away = wasAway(hidden);
		expect(away).toEqual({ ...hidden, iWasAway: true });
		expect(setRating('l1', 'alex', rating(4))(away)).toMatchObject({
			iWasAway: false,
			mine: { overall: 4 }
		});
		const seen = { ...away, other: row(false, true, rating(2, 'Dark')) };
		expect(removeRating(seen)).toMatchObject({
			iWasAway: false,
			other: { overall: null, comment: null, revealed: false }
		});
	});
});
