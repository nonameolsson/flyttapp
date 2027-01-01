import { describe, expect, it } from 'vitest';
import { DEFAULT_COSTS } from '#lib/costs.ts';
import {
	compareRows,
	compareScores,
	layoutRows,
	type CompareInput,
	type CompareListing
} from './compare-rows.ts';
import { NO_RATINGS } from '#lib/ratings.ts';
import { CONDITION_VALUE } from './condition.ts';
import {
	comparePrompt,
	compareSchema,
	MAX_CLAIM_CHARS,
	MAX_CLAIMS,
	normalizeClaims,
	summaryRows
} from './compare-summary.ts';

const nothingIncluded = { electricity: null, heating: null, water: null, internet: null };

function home(id: string, over: Partial<CompareListing> = {}): CompareListing {
	return {
		id,
		title: null,
		type: 'apartment',
		area: null,
		lat: 55.55,
		lng: 14.35,
		rooms: 3,
		size_m2: 70,
		rent_sek: 9000,
		utilities_sek: null,
		balcony: null,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		closes_at: null,
		contract_type: 'first_hand',
		first_seen_at: '2026-12-17T08:00:00Z',
		sources: [],
		condition: null,
		included: nothingIncluded,
		deposit: null,
		status: 'saved',
		viewingAt: null,
		ratings: NO_RATINGS,
		warnings: { signs: [], flagged: false, looked: true },
		...over
	};
}

function rating(own: boolean, revealed: boolean, values: Record<string, number>) {
	return {
		listing_id: 'a',
		user_id: own ? 'me' : 'other',
		own,
		revealed,
		not_there: false,
		overall: null,
		light: null,
		layout: null,
		condition: null,
		kitchen_bath: null,
		noise: null,
		neighbourhood: null,
		outdoor: null,
		storage: null,
		comment: 'En hemlig kommentar',
		updated_at: '2026-12-20T08:00:00Z',
		...values
	};
}

const prefs = {
	weight_price: 8,
	weight_size: 2,
	weight_freshness: 5,
	weight_condition: 0,
	weight_outdoor: 0,
	weight_distance: 0,
	weight_move_in: 0,
	weight_commute: 0,
	commute_mode: 'cycling' as const,
	commute_target_min: 15,
	commute_max_min: 45,
	rent_min: 7000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes' as const,
	second_hand_min_months: 12
};

function input(over: Partial<CompareInput> = {}): CompareInput {
	return {
		listings: [home('a'), home('b', { rent_sek: 7500, garden: true })],
		members: [
			{ name: null, prefs, commute: {} },
			{
				name: 'Sam',
				prefs: { ...prefs, weight_price: 1, weight_outdoor: 9, rent_max: 12000 },
				commute: {}
			}
		],
		travel: [],
		areas: [{ center: { lat: 55.55, lng: 14.35 } }],
		costs: DEFAULT_COSTS,
		timeZone: 'Europe/Stockholm',
		now: new Date('2026-12-21T12:00:00Z'),
		...over
	};
}

const row = (over: Partial<CompareInput>, key: string) =>
	compareRows(input(over)).find((r) => r.key === key);

describe('compareRows', () => {
	it('never marks a cost that is only "at least" as the best', () => {
		const deposit = { kind: 'months' as const, months: 2 };
		const open = home('b', { rent_sek: 9500, contract_type: 'second_hand', size_m2: null });
		const listings = [home('a', { deposit }), open];
		expect(row({ listings }, 'move_in_cost')).toMatchObject({
			values: ['27\u00a0000', 'minst 9\u00a0500'],
			best: []
		});
		// The unknown size leaves the electricity out of the monthly cost.
		expect(row({ listings: [home('a', { rent_sek: 9400 }), open] }, 'cost')?.best).toEqual([]);
		// A known cost below an "at least" is still the lowest.
		expect(row({ listings: [home('a'), open] }, 'move_in_cost')?.best).toEqual([0]);
	});

	it('gives each member a score row, and one member only one', () => {
		expect(row({}, 'score')?.label).toBe('Poäng för dig');
		expect(row({}, 'score_other')?.label).toBe('Poäng för Sam');
		expect(row({ members: input().members.slice(0, 1) }, 'score_other')).toBeUndefined();
	});

	it('marks the lowest rent and leaves out rows nobody has a value for', () => {
		expect(row({}, 'rent')?.best).toEqual([1]);
		expect(row({}, 'outdoor')?.values).toEqual([null, 'Trädgård']);
		expect(row({}, 'condition')).toBeUndefined();
	});

	it("puts the AI rating of the condition in words, by its level's value", () => {
		const levels = Object.entries(CONDITION_VALUE).map(([level, condition]) => {
			const listings = [home('a', { condition }), home('b', { condition: 'good' })];
			return [level, row({ listings }, 'condition')?.values[0]];
		});
		expect(Object.fromEntries(levels)).toEqual({
			as_new: 'Nyskick enligt AI',
			good: 'Gott skick enligt AI',
			worn: 'Slitet enligt AI',
			poor: 'Behöver renoveras enligt AI',
			unknown: null
		});
	});

	it("keeps the units beside the labels and flags a rent over the reader's limit", () => {
		const over = { listings: [home('a', { rent_sek: 10500 }), home('b')] };
		expect(row(over, 'rent')).toMatchObject({
			unit: 'kr/mån',
			values: [expect.stringMatching(/^10\s500$/), expect.stringMatching(/^9\s000$/)],
			remarks: ['över din gräns', null]
		});
		expect(row({}, 'size')).toMatchObject({ unit: 'm²', values: ['70', '70'] });
	});

	it('tells no route from not computed yet', () => {
		const travel = [
			{ place: 'Jobbet', mode: 'cycling' as const, minutes: [12, null] },
			{ place: 'Skolan', mode: 'driving' as const, minutes: [undefined, 65] }
		];
		expect(row({ travel }, 'travel_1')).toMatchObject({
			label: 'Till Jobbet (Cykel)',
			values: ['12 min', 'Ingen väg']
		});
		expect(row({ travel }, 'travel_2')?.values).toEqual([null, '1 h 5 min']);
	});

	it('shows the rating of the only one who was there as theirs', () => {
		const other = rating(false, true, { overall: 5, light: 4 });
		const mine = rating(true, true, { overall: 3 });
		const listings = [
			home('a', { ratings: { ...NO_RATINGS, other, iWasAway: true } }),
			home('b', { ratings: { ...NO_RATINGS, mine, otherWasAway: true } })
		];
		expect(row({ listings }, 'rating')).toMatchObject({
			values: ['5 (bara Sam)', '3 (bara du)'],
			best: [0]
		});
	});

	it('shows what the ratings agree and differ on once both are revealed', () => {
		const rated = (revealed: boolean) => [
			home('a', {
				ratings: {
					...NO_RATINGS,
					mine: rating(true, true, { overall: 4, light: 5, noise: 4 }),
					other: rating(false, revealed, revealed ? { overall: 3, light: 2, noise: 4 } : {})
				}
			}),
			home('b')
		];
		expect(row({ listings: rated(true) }, 'rating_differ')?.values).toEqual([
			'Ljus (du\u00a05, Sam\u00a02)',
			null
		]);
		expect(row({ listings: rated(true) }, 'rating_agree')?.values).toEqual([
			'Ljudmiljö (du\u00a04, Sam\u00a04)',
			null
		]);
		// Rated, but nothing they differ on: not "missing".
		const agreed = home('b', {
			ratings: {
				...NO_RATINGS,
				mine: rating(true, true, { light: 4 }),
				other: rating(false, true, { light: 4 })
			}
		});
		expect(row({ listings: [rated(true)[0], agreed] }, 'rating_differ')?.values[1]).toBe('Inget');
		// Blind until both have rated (spec 7.15).
		expect(row({ listings: rated(false) }, 'rating_differ')).toBeUndefined();
	});
});

describe('layoutRows', () => {
	const layout = (over: Partial<CompareInput> = {}) => layoutRows(compareRows(input(over)));

	it('folds the rows that are the same for every home, also when unknown for all', () => {
		const { groups, same } = layout();
		expect(same.map((r) => r.key)).toEqual(
			expect.arrayContaining(['rooms', 'size', 'distance', 'closes_at', 'viewing', 'status'])
		);
		expect(groups.map((g) => [g.key, g.rows.map((r) => r.key)])).toEqual([
			['score', ['score', 'score_other']],
			['costs', ['rent', 'cost', 'move_in_cost']],
			['home', ['outdoor']]
		]);
	});

	it('keeps equal scores in the table, and every row exactly once', () => {
		const { groups, same } = layout({ listings: [home('a'), home('b')] });
		expect(groups.map((g) => g.key)).toEqual(['score']);
		const travel = [{ place: 'Jobbet', mode: 'cycling' as const, minutes: [12, 30] }];
		const rows = compareRows(input({ travel }));
		const laid = layoutRows(rows);
		expect(laid.groups.find((g) => g.key === 'place')?.rows[0].key).toBe('travel_1');
		expect(same.length + groups[0].rows.length).toBe(
			compareRows(input({ listings: [home('a'), home('b')] })).length
		);
		expect(laid.same.length + laid.groups.flatMap((g) => g.rows).length).toBe(rows.length);
	});
});

describe('comparePrompt', () => {
	function prompt(over: Partial<CompareInput> = {}) {
		const data = input(over);
		const scores = compareScores(data);
		return comparePrompt({
			homes: ['Storgatan 1', 'Hamnvägen 8'],
			rows: summaryRows(compareRows(data, scores)),
			members: data.members,
			scores
		});
	}

	it('sends the rows by key and what each member weighs, most first', () => {
		const text = prompt();
		expect(text).toMatch(/\[rent\] Hyra \(kr\/mån\) \| Storgatan 1: 9\s000.*Hamnvägen 8: 7\s500/);
		expect(text).toContain('<member who="the reader">\nHighest rent: 10000');
		const sam = text.slice(text.indexOf('<member name="Sam">'));
		expect(sam).toContain(
			'- outdoor, weight 9 [outdoor]: Storgatan 1: unknown; Hamnvägen 8: 100\n- size'
		);
	});

	it('leaves out unweighed factors, status, viewing and rating comments', () => {
		const text = prompt({
			listings: [
				home('a', {
					viewingAt: '2026-12-22T12:00:00Z',
					ratings: {
						...NO_RATINGS,
						mine: rating(true, true, { overall: 4 }),
						other: rating(false, true, { overall: 3 })
					}
				}),
				home('b')
			]
		});
		expect(text).toContain('[rating]');
		expect(text).not.toMatch(/\[status\]|\[viewing\]|hemlig|condition, weight|freshness/);
	});
});

describe('the answer', () => {
	const rows = summaryRows(compareRows(input()));

	it('can only point to a row that was sent', () => {
		const schema = compareSchema(rows);
		expect(schema.safeParse({ claims: [{ text: 'A', row: 'rent' }] }).success).toBe(true);
		expect(schema.safeParse({ claims: [{ text: 'A', row: 'status' }] }).success).toBe(false);
	});

	it('is tidied and capped, without claims nobody can check', () => {
		expect(
			normalizeClaims(
				[
					{ text: '  Hyran\nskiljer. ', row: 'rent' },
					{ text: 'Utan rad.', row: 'kitchen' },
					{ text: '', row: 'rent' },
					{ text: 'x'.repeat(MAX_CLAIM_CHARS + 1), row: 'rent' }
				],
				rows
			)
		).toEqual([{ text: 'Hyran skiljer.', row: 'rent' }]);
		const many = Array.from({ length: 9 }, () => ({ text: 'A.', row: 'rent' }));
		expect(normalizeClaims(many, rows)).toHaveLength(MAX_CLAIMS);
	});
});

describe('compareRows: warning signs', () => {
	const rows = (...homes: CompareListing[]) =>
		compareRows({
			...input(),
			listings: homes
		});
	const warnings = (...homes: CompareListing[]) =>
		rows(...homes).find((row) => row.key === 'warnings');

	it('has no row when no home is warned', () => {
		expect(warnings(home('a'), home('b'))).toBeUndefined();
	});

	it('names each home’s signs and flag, and says where nothing was looked for', () => {
		const row = warnings(
			home('a', {
				warnings: { signs: ['pay_before_viewing', 'keys_by_post'], flagged: true, looked: true }
			}),
			home('b'),
			home('c', { warnings: { signs: [], flagged: false, looked: false } })
		);
		expect(row?.values).toEqual([
			'Flaggad av er, betalning före visning, nycklar med post',
			'Inga hittade',
			null
		]);
		expect(row?.missing).toBe('Inte sökt');
	});
});
