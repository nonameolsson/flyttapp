import { describe, expect, it } from 'vitest';
import { SIMRISHAMN } from './testing/areas.ts';
import {
	commuteScore,
	distanceKm,
	letLength,
	scoreListing,
	type ScoringListing,
	type ScoringPreferences
} from './scoring.ts';

const NOW = new Date('2026-12-19T12:00:00Z');

const prefs: ScoringPreferences = {
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0,
	commute_target_min: 15,
	commute_max_min: 45,
	rent_min: 8000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12
};

/** A made-up listing in central Simrishamn. */
function listing(overrides: Partial<ScoringListing> = {}): ScoringListing {
	return {
		title: null,
		description: null,
		lat: SIMRISHAMN.center.lat,
		lng: SIMRISHAMN.center.lng,
		rooms: 3,
		rent_sek: 8000,
		utilities_sek: null,
		balcony: null,
		garden: true,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		contract_type: 'unknown',
		first_seen_at: '2026-12-19T08:00:00Z',
		sources: [],
		...overrides
	};
}

function factor(result: ReturnType<typeof scoreListing>, name: string) {
	return result.factors.find((f) => f.factor === name)!;
}

describe('scoreListing', () => {
	it('gives 100 for a perfect listing when only known factors are weighted', () => {
		const result = scoreListing(
			listing({ description: 'Nyrenoverad trea med trädgård' }),
			{ ...prefs, weight_move_in: 0 },
			[SIMRISHAMN],
			NOW
		);
		expect(result.score).toBe(100);
		expect(result.missing).toEqual([]);
		expect(result.hidden).toBeNull();
	});

	it('uses the plain weighted average from spec 6', () => {
		// Price 0.5 (9,500 of 8,000–11,000) weighted 10, size 1 weighted 5, the rest off.
		const result = scoreListing(
			listing({ rent_sek: 9500 }),
			{
				...prefs,
				weight_price: 10,
				weight_size: 5,
				weight_freshness: 0,
				weight_condition: 0,
				weight_outdoor: 0,
				weight_distance: 0,
				weight_move_in: 0
			},
			[SIMRISHAMN],
			NOW
		);
		expect(result.score).toBe(Math.round((100 * (10 * 0.5 + 5 * 1)) / 15));
	});

	it('gives 50 when every weight is zero', () => {
		const zero = { ...prefs };
		for (const key of Object.keys(zero) as (keyof ScoringPreferences)[]) {
			if (key.startsWith('weight_')) (zero as Record<string, unknown>)[key] = 0;
		}
		expect(scoreListing(listing(), zero, [SIMRISHAMN], NOW).score).toBe(50);
	});

	it('scores price from the low budget mark to the max plus the allowance', () => {
		expect(
			factor(scoreListing(listing({ rent_sek: 7000 }), prefs, [SIMRISHAMN], NOW), 'price').value
		).toBe(1);
		expect(
			factor(scoreListing(listing({ rent_sek: 11000 }), prefs, [SIMRISHAMN], NOW), 'price').value
		).toBe(0);
	});

	it('adds stated utilities to the rent only when the user counts them', () => {
		const withUtilities = listing({ rent_sek: 9500, utilities_sek: 800 });
		expect(scoreListing(withUtilities, prefs, [SIMRISHAMN], NOW).effectiveRent).toBe(10300);
		expect(
			scoreListing(withUtilities, { ...prefs, include_utilities: false }, [SIMRISHAMN], NOW)
				.effectiveRent
		).toBe(9500);
	});

	it('notes over-budget listings and hides those past the allowance', () => {
		const over = scoreListing(listing({ rent_sek: 10500 }), prefs, [SIMRISHAMN], NOW);
		expect(over.overBudget).toBe(true);
		expect(over.hidden).toBeNull();

		const tooExpensive = scoreListing(listing({ rent_sek: 11500 }), prefs, [SIMRISHAMN], NOW);
		expect(tooExpensive.hidden).toBe('over_budget');
	});

	it('hides listings outside the radius', () => {
		// About 20 km west of Simrishamn.
		const far = listing({ lat: 55.55, lng: 14.03 });
		expect(scoreListing(far, prefs, [SIMRISHAMN], NOW).hidden).toBe('too_far');
		expect(scoreListing(far, { ...prefs, radius_km: 25 }, [SIMRISHAMN], NOW).hidden).toBeNull();
	});

	it('gives missing data a neutral 0.5 and marks it', () => {
		const result = scoreListing(
			listing({ rent_sek: null, rooms: null, lat: null, lng: null, garden: null }),
			prefs,
			[SIMRISHAMN],
			NOW
		);
		for (const name of ['price', 'size', 'distance', 'outdoor', 'condition']) {
			expect(factor(result, name)).toMatchObject({ value: 0.5, missing: true });
		}
		expect(result.hidden).toBeNull();
	});

	it('scores rooms outside the preferred range lower', () => {
		expect(
			factor(scoreListing(listing({ rooms: 5 }), prefs, [SIMRISHAMN], NOW), 'size').value
		).toBeCloseTo(2 / 3);
		expect(
			factor(scoreListing(listing({ rooms: 1 }), prefs, [SIMRISHAMN], NOW), 'size').value
		).toBeCloseTo(2 / 3);
	});

	it('lets freshness decay over two weeks from the posting date', () => {
		const week = listing({ sources: [{ source: 'manual', posted_at: '2026-12-12T09:00:00Z' }] });
		expect(factor(scoreListing(week, prefs, [SIMRISHAMN], NOW), 'freshness').value).toBe(0.5);
		const old = listing({ sources: [{ source: 'manual', posted_at: '2026-11-01T09:00:00Z' }] });
		expect(factor(scoreListing(old, prefs, [SIMRISHAMN], NOW), 'freshness').value).toBe(0);
	});

	it('reads condition from the text first, then the year', () => {
		const renovated = listing({ description: 'Nyrenoverad lägenhet', build_year: 1960 });
		const worn = listing({ description: 'Lägenheten är sliten', build_year: 2024 });
		const yearOnly = listing({ build_year: 2024 });
		const c = (l: ScoringListing) => factor(scoreListing(l, prefs, [SIMRISHAMN], NOW), 'condition');
		expect(c(renovated).value).toBeGreaterThan(c(worn).value);
		expect(c(yearOnly)).toMatchObject({ value: 1, missing: false });
		expect(c(listing({ condition: 'poor' })).value).toBeCloseTo(0.1);
		// The AI's rating is used as it is, before the year (issue #18).
		expect(c(listing({ condition: 0.35 })).value).toBeCloseTo(0.35);
		expect(c(listing({ condition: 0.35, build_year: NOW.getUTCFullYear() })).value).toBeCloseTo(
			0.7 * 0.35 + 0.3
		);
		expect(c(listing({ condition: null, title: 'Nyrenoverad' })).missing).toBe(true);
	});

	it('scores garden above balcony above neither', () => {
		const o = (l: ScoringListing) =>
			factor(scoreListing(l, prefs, [SIMRISHAMN], NOW), 'outdoor').value;
		expect(o(listing({ garden: true }))).toBe(1);
		expect(o(listing({ garden: null, balcony: true }))).toBe(0.7);
		expect(o(listing({ garden: false, balcony: false }))).toBe(0);
	});

	it('scores move-in against the target date, neutral without one', () => {
		const l = listing({ available_from: '2027-04-01' });
		expect(factor(scoreListing(l, prefs, [SIMRISHAMN], NOW), 'move_in')).toMatchObject({
			value: 0.5,
			missing: false
		});
		const target = { ...prefs, target_move_in: '2027-04-01' };
		expect(factor(scoreListing(l, target, [SIMRISHAMN], NOW), 'move_in').value).toBe(1);
		const far = listing({ available_from: '2027-12-01' });
		expect(factor(scoreListing(far, target, [SIMRISHAMN], NOW), 'move_in').value).toBe(0);
	});

	it('counts a passed move-in date as today', () => {
		const passed = { ...prefs, target_move_in: '2026-01-01' };
		const free = listing({ available_from: '2026-02-01' });
		expect(factor(scoreListing(free, passed, [SIMRISHAMN], NOW), 'move_in').value).toBe(1);
	});
});

describe('distanceKm', () => {
	it('measures roughly the distance from Simrishamn to Kivik', () => {
		const km = distanceKm(SIMRISHAMN.center, { lat: 55.684, lng: 14.231 });
		expect(km).toBeGreaterThan(15);
		expect(km).toBeLessThan(18);
	});
	it('measures distance to the nearest area and is neutral without areas', () => {
		const kivik = { ...SIMRISHAMN, center: { lat: 55.684, lng: 14.231 } };
		const near = listing({ lat: 55.684, lng: 14.231 });
		expect(scoreListing(near, prefs, [SIMRISHAMN], NOW).distanceKm).toBeGreaterThan(10);
		expect(scoreListing(near, prefs, [SIMRISHAMN, kivik], NOW).distanceKm).toBe(0);
		const none = scoreListing(near, prefs, [], NOW);
		expect(none.distanceKm).toBeNull();
		expect(none.hidden).toBeNull();
		expect(factor(none, 'distance').missing).toBe(true);
	});
});

describe('commute factor', () => {
	it('says when some places are still being looked up', () => {
		const some = scoreListing(
			listing({ commute: [10, undefined] }),
			{ ...prefs, weight_commute: 5 },
			[],
			NOW
		);
		expect(some.missing).toContain('commute');
		expect(some.factors.find((f) => f.factor === 'commute')).toMatchObject({
			missing: false,
			waiting: 1
		});
	});

	it('leaves the score as it was while no travel time is known yet', () => {
		const home = listing({ commute: [undefined, undefined] });
		const before = scoreListing(home, { ...prefs, weight_commute: 0 }, [], NOW);
		const waiting = scoreListing(home, { ...prefs, weight_commute: 5 }, [], NOW);
		expect(waiting.score).toBe(before.score);
		expect(waiting.missing).toContain('commute');
		expect(waiting.factors.find((f) => f.factor === 'commute')).toMatchObject({
			leftOut: true,
			unused: false,
			waiting: 2
		});
	});

	it('is 1 at or below the target, falling to 0 at the maximum, averaged over places', () => {
		const limits = { commute_target_min: 15, commute_max_min: 45 };
		expect(commuteScore([10], limits)).toBe(1);
		expect(commuteScore([30], limits)).toBe(0.5);
		expect(commuteScore([10, 45], limits)).toBe(0.5);
		expect(commuteScore([null], limits)).toBe(0);
		expect(commuteScore([], limits)).toBeNull();
		// A place still being looked up is neutral, and alone it says nothing.
		expect(commuteScore([10, undefined], limits)).toBe(0.75);
		expect(commuteScore([undefined], limits)).toBeNull();
		expect(commuteScore(null, limits)).toBeNull();
	});

	it('only counts as missing data once it has a weight', () => {
		const areas = [SIMRISHAMN];
		const off = scoreListing(listing(), { ...prefs, weight_commute: 0 }, areas, NOW);
		expect(off.missing).not.toContain('commute');
		const on = scoreListing(listing(), { ...prefs, weight_commute: 5 }, areas, NOW);
		expect(on.missing).toContain('commute');
		const known = scoreListing(
			listing({ commute: [10] }),
			{ ...prefs, weight_commute: 5 },
			areas,
			NOW
		);
		expect(known.factors.find((f) => f.factor === 'commute')).toMatchObject({
			value: 1,
			missing: false,
			unused: false
		});
	});

	it('leaves a factor the member does not use out of what is missing', () => {
		const unknown = listing({ lat: null, lng: null });
		const on = scoreListing(unknown, prefs, [SIMRISHAMN], NOW);
		expect(on.missing).toContain('distance');
		const off = scoreListing(unknown, { ...prefs, weight_distance: 0 }, [SIMRISHAMN], NOW);
		expect(off.missing).not.toContain('distance');
	});

	it('marks factors that play no part as unused', () => {
		const areas = [SIMRISHAMN];
		const result = scoreListing(listing(), { ...prefs, weight_commute: 0 }, areas, NOW);
		const unused = result.factors.filter((f) => f.unused).map((f) => f.factor);
		// No move-in date and no commute places; commute also weighs 0.
		expect(unused).toEqual(['move_in', 'commute']);
		const wished = scoreListing(
			listing({ commute: [10] }),
			{ ...prefs, weight_commute: 3, target_move_in: '2027-04-01' },
			areas,
			NOW
		);
		expect(wished.factors.filter((f) => f.unused)).toEqual([]);
		const zero = scoreListing(listing(), { ...prefs, weight_size: 0 }, areas, NOW);
		expect(zero.factors.find((f) => f.factor === 'size')?.unused).toBe(true);
	});
});

describe('second-hand homes', () => {
	const let_ = (overrides: Partial<ScoringListing> = {}) =>
		listing({ contract_type: 'second_hand', ...overrides });
	const hidden = (wish: ScoringPreferences['second_hand'], home: ScoringListing) =>
		scoreListing(home, { ...prefs, second_hand: wish }, [SIMRISHAMN], NOW).hidden;

	it('counts them until the member says otherwise', () => {
		expect(hidden('yes', let_({ available_to: '2027-02-01' }))).toBeNull();
	});

	it('rules out every second-hand home for "no", and no other', () => {
		expect(hidden('no', let_())).toBe('second_hand');
		expect(hidden('no', listing({ contract_type: 'first_hand' }))).toBeNull();
		expect(hidden('no', listing({ contract_type: 'unknown' }))).toBeNull();
	});

	it('rules out a let shorter than the months asked for', () => {
		const six = let_({ available_from: '2027-01-01', available_to: '2027-06-30' });
		const twelve = let_({ available_from: '2027-01-01', available_to: '2027-12-31' });
		const dayShort = let_({ available_from: '2027-01-01', available_to: '2027-12-30' });
		expect(hidden('min_months', six)).toBe('short_let');
		expect(hidden('min_months', twelve)).toBeNull();
		expect(hidden('min_months', dayShort)).toBe('short_let');
	});

	it('keeps a let without an end date', () => {
		expect(hidden('min_months', let_({ available_from: '2027-01-01' }))).toBeNull();
	});

	it('counts from today when the first day is missing or past', () => {
		// NOW is 19 December 2026.
		expect(hidden('min_months', let_({ available_to: '2027-12-18' }))).toBeNull();
		expect(hidden('min_months', let_({ available_to: '2027-12-17' }))).toBe('short_let');
		const started = let_({ available_from: '2026-01-01', available_to: '2027-06-30' });
		expect(hidden('min_months', started)).toBe('short_let');
	});

	it('takes a shorter month as a whole one', () => {
		const home = let_({ available_from: '2027-01-31', available_to: '2027-02-27' });
		const prefs1 = { ...prefs, second_hand: 'min_months' as const, second_hand_min_months: 1 };
		expect(scoreListing(home, prefs1, [SIMRISHAMN], NOW).hidden).toBeNull();
	});

	it('says second-hand before too far, so a looked-up position cannot let it through', () => {
		const home = let_({ lat: 59.33, lng: 18.07 });
		expect(hidden('no', home)).toBe('second_hand');
		expect(hidden('yes', home)).toBe('too_far');
	});
});

describe('homes let by queue time', () => {
	const home = (posted_at: string) =>
		listing({ sources: [{ source: 'simrishamns_bostader', posted_at }] });
	const score = (l: ReturnType<typeof home>) => scoreListing(l, prefs, [SIMRISHAMN], NOW);

	it('scores two homes that differ only in publish date the same', () => {
		expect(score(home('2026-12-19T09:00:00Z')).score).toBe(
			score(home('2026-10-01T09:00:00Z')).score
		);
	});

	it('leaves freshness out of the sum rather than at a neutral value, and says so', () => {
		const result = score(home('2026-12-19T09:00:00Z'));
		expect(factor(result, 'freshness')).toMatchObject({ leftOut: true, unused: true });
		const counted = result.factors.filter((f) => f.factor !== 'freshness');
		const weight = counted.reduce((sum, f) => sum + f.weight, 0);
		const sum = counted.reduce((total, f) => total + f.weight * f.value, 0);
		expect(result.score).toBe(Math.round((100 * sum) / weight));
	});

	it('scores a second-hand home with its freshness as before', () => {
		const sublet = listing({
			contract_type: 'second_hand',
			sources: [{ source: 'manual', posted_at: '2026-12-19T09:00:00Z' }]
		});
		expect(factor(score(sublet), 'freshness').leftOut).toBeUndefined();
	});
});

describe('letLength', () => {
	const now = new Date('2026-12-23T12:00:00Z');

	it('counts whole months, both ends lived in', () => {
		expect(letLength('2027-02-01', '2027-07-31', now)).toEqual({ months: 6, left: false });
		expect(letLength('2027-02-01', '2027-07-30', now)).toEqual({ months: 5, left: false });
	});

	it('counts what is left of a let that has started', () => {
		expect(letLength('2026-01-01', '2027-01-10', now)).toEqual({ months: 0, left: true });
		expect(letLength(null, '2027-12-31', now)).toEqual({ months: 12, left: true });
	});
});
