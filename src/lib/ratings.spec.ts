import { describe, expect, it } from 'vitest';
import type { ListingRatingView } from '#lib/supabase/database.types.ts';
import {
	agreement,
	anythingSaid,
	haveISaid,
	NO_RATINGS,
	onlyRating,
	parseRatingForm,
	ratingMarks,
	ratingOffer,
	splitRatings,
	type RatingValues
} from './ratings.ts';

const empty: RatingValues = {
	overall: null,
	light: null,
	layout: null,
	condition: null,
	kitchen_bath: null,
	noise: null,
	neighbourhood: null,
	outdoor: null,
	storage: null
};

const values = (over: Partial<RatingValues>): RatingValues => ({ ...empty, ...over });

function form(entries: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(entries)) data.set(key, value);
	return data;
}

const row = (over: Partial<ListingRatingView>): ListingRatingView => ({
	listing_id: 'a',
	user_id: 'u1',
	own: true,
	revealed: true,
	not_there: false,
	updated_at: '2026-12-20T10:00:00Z',
	comment: null,
	...empty,
	...over
});

describe('agreement', () => {
	it('groups aspects one step apart as agree and two or more as differ', () => {
		const result = agreement(
			values({ overall: 4, light: 5, kitchen_bath: 5, noise: 3, storage: 2 }),
			values({ overall: 5, light: 4, kitchen_bath: 2, noise: 3, storage: 4 })
		);
		expect(result.agree.map((x) => x.aspect)).toEqual(['light', 'noise']);
		expect(result.differ.map((x) => x.aspect)).toEqual(['kitchen_bath', 'storage']);
		expect(result.differ[0]).toEqual({ aspect: 'kitchen_bath', a: 5, b: 2, state: 'differ' });
		expect(result.missing).toEqual([]);
		expect(result.overallMean).toBe(4.5);
	});

	it('marks aspects only one rated as missing and leaves out those neither rated', () => {
		const result = agreement(values({ light: 3, outdoor: 4 }), values({ light: 3, layout: 1 }));
		expect(result.aspects.map((x) => [x.aspect, x.state])).toEqual([
			['light', 'agree'],
			['layout', 'missing'],
			['outdoor', 'missing']
		]);
	});

	it('takes the one overall there is, or none', () => {
		expect(agreement(values({ overall: 3 }), empty).overallMean).toBe(3);
		expect(agreement(empty, empty).overallMean).toBeNull();
	});
});

describe('parseRatingForm', () => {
	it('reads 1 to 5 per field, empty as unrated, and trims the comment', () => {
		const result = parseRatingForm(
			form({ overall: '4', light: '', noise: '2', comment: '  Bra  ' })
		);
		expect(result).toEqual({
			ok: true,
			rating: { ...empty, overall: 4, noise: 2, comment: 'Bra' }
		});
	});

	it('accepts a comment alone', () => {
		expect(parseRatingForm(form({ comment: 'Luktade fukt' })).ok).toBe(true);
	});

	it('refuses an empty rating, values outside 1 to 5 and a personnummer', () => {
		expect(parseRatingForm(form({ comment: ' ' }))).toEqual({ ok: false, reason: 'empty' });
		expect(parseRatingForm(form({ overall: '6' }))).toEqual({ ok: false, reason: 'invalid' });
		expect(parseRatingForm(form({ overall: '2.5' }))).toEqual({ ok: false, reason: 'invalid' });
		expect(parseRatingForm(form({ overall: '3', comment: 'x'.repeat(2001) }))).toEqual({
			ok: false,
			reason: 'invalid'
		});
		expect(parseRatingForm(form({ overall: '3', comment: 'Nr 19900101-1234' }))).toEqual({
			ok: false,
			reason: 'personnummer'
		});
	});
});

describe('ratingOffer', () => {
	it('shows the card from a booked viewing on, and a link before', () => {
		expect(ratingOffer('viewing_booked', false)).toBe('card');
		expect(ratingOffer('signed', false)).toBe('card');
		expect(ratingOffer('saved', false)).toBe('link');
		expect(ratingOffer('applied', false)).toBe('link');
		expect(ratingOffer('new', false)).toBeNull();
		expect(ratingOffer(null, false)).toBeNull();
	});

	it('always shows the card once someone has rated', () => {
		expect(ratingOffer('saved', true)).toBe('card');
		expect(ratingOffer(null, true)).toBe('card');
	});
});

describe('splitRatings', () => {
	it('finds the own and the other rating', () => {
		const mine = row({ overall: 4 });
		const other = row({ user_id: 'u2', own: false, revealed: false });
		expect(splitRatings([other, mine])).toEqual({ ...NO_RATINGS, mine, other });
		expect(splitRatings([])).toEqual(NO_RATINGS);
	});

	it('keeps who was not there apart from the ratings', () => {
		const other = row({ user_id: 'u2', own: false, overall: 4 });
		expect(splitRatings([row({ not_there: true }), other])).toEqual({
			...NO_RATINGS,
			other,
			iWasAway: true
		});
	});
});

describe('a viewing only one of them went to', () => {
	const away = row({ not_there: true });
	const theyWereAway = row({ user_id: 'u2', own: false, not_there: true });
	const theirs = row({ user_id: 'u2', own: false, overall: 4 });

	it('has the rating of the one who was there, as theirs', () => {
		expect(onlyRating(splitRatings([away, theirs]))).toBe(theirs);
		const mine = row({ overall: 3 });
		expect(onlyRating(splitRatings([mine, theyWereAway]))).toBe(mine);
	});

	it('has none while it is to come or hidden, when both rated or neither was there', () => {
		expect(onlyRating(splitRatings([away]))).toBeNull();
		expect(onlyRating(splitRatings([away, { ...theirs, revealed: false }]))).toBeNull();
		expect(onlyRating(splitRatings([theirs]))).toBeNull();
		expect(onlyRating(splitRatings([row({ overall: 3 }), theirs]))).toBeNull();
		expect(onlyRating(splitRatings([away, theyWereAway]))).toBeNull();
	});

	it('asks the one who was not there for nothing more', () => {
		expect(haveISaid(splitRatings([away]))).toBe(true);
		expect(haveISaid(splitRatings([theyWereAway, theirs]))).toBe(false);
		expect(anythingSaid(splitRatings([theyWereAway]))).toBe(true);
		expect(anythingSaid(NO_RATINGS)).toBe(false);
	});
});

describe('ratingMarks', () => {
	it('counts ratings and gives the mean only when both are revealed', () => {
		expect(
			ratingMarks([
				row({ listing_id: 'a', overall: 4 }),
				row({ listing_id: 'a', user_id: 'u2', own: false, overall: 5 }),
				row({ listing_id: 'b', user_id: 'u2', own: false, revealed: false }),
				row({ listing_id: 'c', overall: 3 })
			])
		).toEqual({
			a: { rated: 2, mean: 4.5, only: null },
			b: { rated: 1, mean: null, only: null },
			c: { rated: 1, mean: null, only: null }
		});
	});

	it('gives no mean when one of the two has no overall', () => {
		expect(
			ratingMarks([
				row({ overall: 4 }),
				row({ user_id: 'u2', own: false, overall: null, light: 3 })
			]).a
		).toEqual({ rated: 2, mean: null, only: null });
	});

	it('gives one rating as one, when the other was not there', () => {
		expect(
			ratingMarks([row({ not_there: true }), row({ user_id: 'u2', own: false, overall: 4 })]).a
		).toEqual({ rated: 1, mean: null, only: 4 });
	});
});
