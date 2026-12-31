import { describe, expect, it } from 'vitest';
import {
	EVEN_WEIGHTS,
	isUntouched,
	parseVisitorForm,
	parseWishesText,
	rankExamples,
	rentProblem,
	VISITOR_DEFAULTS,
	visitorRent,
	weightFields,
	wishesText
} from './visitor';
import { parseWeightOverrides } from './wishes/describe';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [name, value] of Object.entries(fields)) data.set(name, value);
	return data;
};
const filled = { name: 'Malmö', town_id: '7', rooms_min: '3', rent_max: '9 500 kr' };

describe('visitorRent', () => {
	it('reads a rent as people type it', () => {
		expect(visitorRent('9 500 kr')).toBe(9500);
		expect(visitorRent('11.000')).toBe(11_000);
	});

	it('asks again about what cannot be a rent', () => {
		for (const typed of ['', '0', '10', 'billigt', '20000000']) {
			expect(visitorRent(typed)).toBeNull();
		}
	});
});

describe('rentProblem', () => {
	it('has nothing to say about a rent', () => {
		expect(rentProblem('9 500 kr')).toBeNull();
	});

	it('offers thousands only for a figure that can be one', () => {
		expect(rentProblem('10')).toEqual({ kind: 'low', typed: 10, meant: 10_000 });
		expect(rentProblem('400')).toEqual({ kind: 'low', typed: 400, meant: null });
		expect(rentProblem('0')).toEqual({ kind: 'low', typed: 0, meant: null });
	});

	it('tells too much from what is not a number', () => {
		expect(rentProblem('20000000')).toEqual({ kind: 'high' });
		expect(rentProblem('billigt')).toEqual({ kind: 'unreadable' });
		expect(rentProblem('')).toEqual({ kind: 'unreadable' });
	});
});

describe('isUntouched', () => {
	it('is the sentence as the page wrote it', () => {
		const wishes = { town: '', townId: null, ...VISITOR_DEFAULTS, weights: EVEN_WEIGHTS };
		expect(isUntouched(wishes)).toBe(true);
		expect(isUntouched({ ...wishes, town: 'Lund' })).toBe(false);
		expect(isUntouched({ ...wishes, roomsMin: 3 })).toBe(false);
		expect(isUntouched({ ...wishes, weights: { ...EVEN_WEIGHTS, price: 6 } })).toBe(false);
	});
});

describe('parseVisitorForm', () => {
	it('reads the sentence', () => {
		expect(parseVisitorForm(form(filled))).toEqual({
			ok: true,
			value: { town: 'Malmö', townId: 7, roomsMin: 3, rentMax: 9500, weights: EVEN_WEIGHTS }
		});
	});

	it('goes on without a town, and with rooms of its own when they are wrong', () => {
		const parsed = parseVisitorForm(form({ ...filled, name: '', rooms_min: '2,5' }));
		expect(parsed).toEqual({
			ok: true,
			value: {
				town: '',
				townId: null,
				roomsMin: VISITOR_DEFAULTS.roomsMin,
				rentMax: 9500,
				weights: EVEN_WEIGHTS
			}
		});
	});

	it('reads the sliders, and leaves a wrong one where it stood', () => {
		const parsed = parseVisitorForm(
			form({ ...filled, weight_price: '9', weight_size: '0', weight_outdoor: '11' })
		);
		expect(parsed.ok && parsed.value.weights).toEqual({ ...EVEN_WEIGHTS, price: 9, size: 0 });
	});

	it('stops at a wrong rent', () => {
		expect(parseVisitorForm(form({ ...filled, rent_max: '10' }))).toEqual({ ok: false });
	});
});

describe('weightFields', () => {
	it('are fields the wizard saves', () => {
		const form = new FormData();
		for (const [name, value] of weightFields({ ...EVEN_WEIGHTS, outdoor: 10, price: 0 })) {
			form.set(name, value);
		}
		expect(parseWeightOverrides(form)).toEqual({
			weight_price: 0,
			weight_size: 5,
			weight_condition: 5,
			weight_outdoor: 10,
			weight_distance: 5,
			weight_freshness: 5
		});
	});
});

describe('the cookie', () => {
	it('gives back what was filled in', () => {
		const wishes = {
			town: 'Skanör & Falsterbo',
			townId: null,
			roomsMin: 1,
			rentMax: 8000,
			weights: { ...EVEN_WEIGHTS, outdoor: 10, freshness: 0 }
		};
		expect(parseWishesText(wishesText(wishes))).toEqual(wishes);
	});

	it('is ignored when missing or changed', () => {
		expect(parseWishesText(undefined)).toBeNull();
		expect(parseWishesText('rent_max=-4')).toBeNull();
	});
});

describe('rankExamples', () => {
	const addresses = (...args: Parameters<typeof rankExamples>) =>
		rankExamples(...args).map(({ home }) => home.address);

	it('puts the best match first', () => {
		const scores = rankExamples(VISITOR_DEFAULTS).map(({ result }) => result.score);
		expect(scores).toEqual([...scores].sort((a, b) => b - a));
	});

	it('has something to compare whatever the budget is', () => {
		for (const rentMax of [500, 3000, 6000, 8000, 9749, 9750, 10_000, 25_000]) {
			for (const { home, result } of rankExamples({ roomsMin: 2, rentMax })) {
				expect(result.hidden, `${home.address} at ${rentMax}`).toBeNull();
			}
		}
	});

	it('has a home that is large enough, and one that is not, for a large family', () => {
		for (const roomsMin of [4, 5, 6]) {
			const rooms = rankExamples({ roomsMin, rentMax: 15_000 }).map(({ home }) => home.rooms);
			expect(Math.max(...rooms)).toBe(roomsMin);
			expect(Math.min(...rooms)).toBeLessThan(roomsMin);
		}
	});

	it('lets a slider reorder the homes on a low budget too', () => {
		const wishes = { roomsMin: 2, rentMax: 6000 };
		expect(addresses(wishes, { ...EVEN_WEIGHTS, price: 10 })[0]).toBe('Parkvägen 12');
		expect(addresses(wishes, { ...EVEN_WEIGHTS, outdoor: 10 })[0]).toBe('Skolgatan 27');
	});

	it('lets one slider change which home comes first', () => {
		const first = (weights: Partial<typeof EVEN_WEIGHTS>) =>
			addresses(VISITOR_DEFAULTS, { ...EVEN_WEIGHTS, ...weights })[0];
		expect(first({})).toBe('Storgatan 4');
		expect(first({ price: 10 })).toBe('Parkvägen 12');
		expect(first({ freshness: 10 })).toBe('Parkvägen 12');
		expect(first({ outdoor: 10 })).toBe('Skolgatan 27');
	});
});
