import { describe, expect, it } from 'vitest';
import { formatShortDateTime } from '#lib/listings/labels.ts';
import {
	answerListings,
	CARD_TIME_ZONE,
	cardItem,
	MAX_FOLLOW_UP_CHARS,
	splitFollowUps,
	type ListingBrief
} from './ask-cards.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, 'a')}`;

function brief(n: number, fields: Partial<ListingBrief> = {}): ListingBrief {
	return {
		id: ID(n),
		link: `/listings/${ID(n)}`,
		title: `Lägenhet ${n}`,
		address: `Storgatan ${n}`,
		area: 'Simrishamn',
		type: 'apartment',
		rooms: 2,
		size_m2: 50,
		rent_sek: 8000,
		utilities_sek: null,
		balcony: null,
		garden: null,
		furnished: null,
		contract: 'first_hand',
		available_from: null,
		last_application_day: null,
		status: 'new',
		viewing: null,
		answer_by: null,
		not_interested: false,
		no_longer_advertised: false,
		score: 50,
		summary: null,
		sources: ['qasa'],
		...fields
	};
}

const user = (text: string) => ({ role: 'user', parts: [{ type: 'text', text }] });
const answer = (text: string, ...tools: { type: string }[]) => ({
	role: 'assistant',
	parts: [...tools, { type: 'text', text }]
});
const search = (...listings: ListingBrief[]) => ({
	type: 'tool-search_listings',
	state: 'output-available',
	output: { total: listings.length, shown: listings.length, listings }
});
const get = (output: unknown) => ({
	type: 'tool-get_listing',
	state: 'output-available',
	output
});
const link = (n: number) => `[Storgatan ${n}](/listings/${ID(n)})`;

describe('splitFollowUps', () => {
	it('takes the questions off the end of the answer', () => {
		expect(
			splitFollowUps('Två passar.\n- Ett\n\n>>> Vilken är störst?\n>>> Vad kostar de?')
		).toEqual({ answer: 'Två passar.\n- Ett', followUps: ['Vilken är störst?', 'Vad kostar de?'] });
	});

	it('never shows the mark while it streams in', () => {
		const text = 'Ja.\n>>> Vilken är störst?';
		for (let end = 3; end <= text.length; end += 1)
			expect(splitFollowUps(text.slice(0, end)).answer).toBe('Ja.');
	});

	it('leaves out repeated, empty and overlong questions, and keeps three', () => {
		const long = 'a'.repeat(MAX_FOLLOW_UP_CHARS + 1);
		expect(
			splitFollowUps(
				['>>> A?', '>>>', '>>> A?', `>>> ${long}`, '>>> B?', '>>> C?', '>>> D?'].join('\n')
			).followUps
		).toEqual(['A?', 'B?', 'C?']);
	});
});

describe('answerListings', () => {
	it('gives the listings the answer links to, once each and in its order', () => {
		const messages = [
			user('Vilka?'),
			answer(`${link(3)} och ${link(1)}, helst ${link(3)}.`, search(brief(1), brief(2), brief(3)))
		];
		expect(answerListings(messages, 1).map((l) => l.id)).toEqual([ID(3), ID(1)]);
	});

	it('finds a listing looked up for an earlier question, the latest result first', () => {
		const messages = [
			user('Vilka?'),
			answer(link(1), search(brief(1))),
			user('Och status?'),
			answer(link(1), get({ ...brief(1, { status: 'saved' }), notes: [] })),
			user('Igen?'),
			answer(link(1))
		];
		expect(answerListings(messages, 5)).toMatchObject([{ id: ID(1), status: 'saved' }]);
		// A later look-up does not reach back into an earlier answer.
		expect(answerListings(messages, 1)).toMatchObject([{ status: 'new' }]);
	});

	it('shows nothing for unknown listings, failed look-ups or other links', () => {
		const messages = [
			user('Vilka?'),
			answer(
				`${link(1)} [x](https://example.com/listings/${ID(2)})`,
				get({ error: 'No such listing' }),
				{ type: 'tool-search_listings' },
				search(brief(2))
			)
		];
		expect(answerListings(messages, 1)).toEqual([]);
	});
});

describe('cardItem', () => {
	it('keeps the viewing at the local time the tool gave', () => {
		const item = cardItem(brief(1, { status: 'viewing_booked', viewing: '2026-12-23 15:00' }))!;
		expect(formatShortDateTime(item.listing.viewingAt!, CARD_TIME_ZONE)).toContain('15:00');
		expect(item.result.score).toBe(50);
	});

	it('is left out without a score', () => {
		expect(cardItem(brief(1, { score: null }))).toBeNull();
	});
});
