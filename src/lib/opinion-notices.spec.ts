import { describe, expect, it } from 'vitest';
import { opinionNotices, opinionPushes, type OpinionItem } from './opinion-notices.ts';

const item = (fields: Partial<OpinionItem> = {}): OpinionItem => ({
	kind: 'question',
	stage: 'see',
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
	answer: null,
	words: null,
	...fields
});

describe('opinionNotices', () => {
	it('asks the question of the stage and opens the home at it', () => {
		const [notice] = opinionNotices([item({ stage: 'offer' })], 'sv');
		expect(notice).toMatchObject({
			title: 'Sam undrar: Ska vi tacka ja?',
			url: '/listings/home-1#question',
			kind: 'question',
			listingId: 'home-1'
		});
		expect(notice.body).toMatch(/^Testgatan 1/);
	});

	it('tells the answer with its words, in the reader’s language', () => {
		const answered = item({ kind: 'opinion', answer: 'unsure', words: 'Mörkt kök' });
		const [notice] = opinionNotices([answered], 'en');
		expect(notice.title).toBe('Sam is not sure');
		expect(notice.body).toContain('Mörkt kök');
		expect(opinionNotices([item({ other_name: null })], 'sv')[0].title).toBe(
			'Den andra i hushållet undrar: Vad tycker du?'
		);
	});
});

describe('opinionPushes', () => {
	it('gathers many into one', () => {
		const many = [1, 2, 3, 4].map((n) => item({ listing: { ...item().listing, id: `home-${n}` } }));
		expect(opinionPushes(many.slice(0, 3), 'sv')).toHaveLength(3);
		expect(opinionPushes(many, 'sv')).toMatchObject([
			{ title: 'Sam har frågat eller svarat om 4 bostäder', url: '/notifications' }
		]);
	});
});
