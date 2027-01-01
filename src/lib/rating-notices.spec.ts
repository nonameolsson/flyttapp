import { describe, expect, it } from 'vitest';
import { ratingNotices, ratingPushes, type RatingItem } from './rating-notices.ts';

const item = (fields: Partial<RatingItem> = {}): RatingItem => ({
	created_at: '2027-01-05T12:00:00Z',
	listing: {
		id: 'home-1',
		title: null,
		address: 'Testgatan 1',
		area: 'Exempelby',
		rent_sek: 8000,
		rooms: 3
	},
	other_name: 'Sam',
	mine: null,
	...fields
});

describe('ratingNotices', () => {
	it('names the home, opens its rating and asks the one who has not rated to', () => {
		expect(ratingNotices([item()], 'sv')[0]).toMatchObject({
			title: 'Sam har betygsatt Testgatan 1',
			body: 'Sätt ditt betyg, så ser ni varandras. Var du inte med kan du säga det i stället.',
			url: '/listings/home-1#rating',
			kind: 'rating',
			listingId: 'home-1'
		});
	});

	it('says what there is to see to one who has said their part', () => {
		const body = (mine: RatingItem['mine']) => ratingNotices([item({ mine })], 'en')[0].body;
		expect(body('rated')).toBe("You can now see each other's rating.");
		expect(body('not_there')).toBe('You can see the rating now.');
	});

	it('manages without an address or a name', () => {
		const listing = { ...item().listing, address: null, area: null };
		expect(ratingNotices([item({ listing, other_name: null })], 'sv')[0].title).toBe(
			'Den andra i hushållet har betygsatt en bostad'
		);
	});
});

describe('ratingPushes', () => {
	it('gathers many into one', () => {
		const many = [1, 2, 3, 4].map((n) => item({ listing: { ...item().listing, id: `home-${n}` } }));
		expect(ratingPushes(many.slice(0, 3), 'sv')).toHaveLength(3);
		expect(ratingPushes(many, 'sv')).toMatchObject([
			{ title: 'Sam har betygsatt 4 bostäder', url: '/notifications' }
		]);
	});
});
