import { describe, expect, it } from 'vitest';
import type { ScoringPreferences } from '#lib/scoring.ts';
import {
	countShown,
	moveInPassed,
	pairOf,
	undoOf,
	unsentWeights,
	type CountedListing
} from './wishes.ts';

const prefs: ScoringPreferences = {
	rent_min: 5000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 10,
	rooms_min: 2,
	rooms_max: 3,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12,
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0,
	commute_target_min: 15,
	commute_max_min: 45
};

const areas = [{ center: { lat: 55.55, lng: 14.35 } }];

function home(overrides: Partial<CountedListing> = {}): CountedListing {
	return {
		title: null,
		lat: 55.55,
		lng: 14.35,
		position_looked_up: false,
		rooms: 2,
		rent_sek: 9000,
		utilities_sek: null,
		balcony: null,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		first_seen_at: '2026-12-20T08:00:00Z',
		condition: null,
		contract_type: 'unknown',
		available_to: null,
		status: 'new',
		...overrides
	};
}

describe('countShown', () => {
	it('leaves out homes that are too expensive or too far away', () => {
		const homes = [home(), home({ rent_sek: 11001 }), home({ lat: 56 })];
		expect(countShown(homes, prefs, areas).shown).toBe(1);
		expect(countShown(homes, { ...prefs, rent_max: 12000, radius_km: 100 }, areas)).toEqual({
			shown: 3,
			hiding: null
		});
	});

	it('counts homes with other room numbers or a lower rent, which are shown', () => {
		expect(countShown([home({ rooms: 1 }), home({ rent_sek: 3000 })], prefs, areas).shown).toBe(2);
	});

	it('counts homes the feed never hides, as the feed does', () => {
		const homes = [
			home({ rent_sek: 20000, status: 'saved' }),
			home({ lat: 56, position_looked_up: true })
		];
		expect(countShown(homes, prefs, areas).shown).toBe(2);
	});

	it('leaves out second-hand homes the member ruled out, and says so', () => {
		const homes = [home({ contract_type: 'second_hand' })];
		expect(countShown(homes, { ...prefs, second_hand: 'no' }, areas)).toEqual({
			shown: 0,
			hiding: 'second_hand'
		});
	});

	it('names the limit that hides the most', () => {
		const dear = home({ rent_sek: 20000 });
		const far = home({ lat: 56 });
		expect(countShown([dear, dear, far], prefs, areas)).toEqual({ shown: 0, hiding: 'rent_max' });
		expect(countShown([dear, far, far], prefs, areas)).toEqual({ shown: 0, hiding: 'radius_km' });
	});
});

describe('moveInPassed', () => {
	it('is true from the day after the date', () => {
		expect(moveInPassed(null, '2026-12-23')).toBe(false);
		expect(moveInPassed('2027-01-01', '2026-12-23')).toBe(false);
		expect(moveInPassed('2026-12-23', '2026-12-23')).toBe(false);
		expect(moveInPassed('2026-12-22', '2026-12-23')).toBe(true);
	});
});

it('knows which range a field belongs to', () => {
	expect(pairOf('rent_max')).toBe('rent');
	expect(pairOf('rooms_min')).toBe('rooms');
	expect(pairOf('radius_km')).toBeNull();
	expect(pairOf(undefined)).toBeNull();
});

describe('unsentWeights', () => {
	it('keeps weights that came after the save was sent', () => {
		expect(unsentWeights({ weight_outdoor: 7 }, {})).toEqual({ weight_outdoor: 7 });
	});

	it('drops the ones the save carried, unless they changed meanwhile', () => {
		const sent = { weight_outdoor: 7, weight_distance: 5 };
		expect(unsentWeights(sent, sent)).toEqual({});
		expect(unsentWeights({ weight_outdoor: 4, weight_distance: 5 }, sent)).toEqual({
			weight_outdoor: 4
		});
	});
});

describe('undoOf', () => {
	const proposal = { search: { rent_max: 9000, rooms_min: 2 }, weights: { weight_outdoor: 7 } };
	const previous = { search: { rent_max: 11000, rooms_min: 2 }, weights: { weight_outdoor: 4 } };
	const undo = (search: object, weights: object = {}) =>
		undoOf(
			{ ...proposal, unused: [] },
			{ ...previous, unused: [] },
			{
				search: { ...prefs, rent_max: 9000, rooms_min: 2, ...search },
				weights: { ...prefs, weight_outdoor: 7, ...weights }
			}
		);

	it('puts back what the proposal changed', () => {
		expect(undo({})).toEqual({
			search: { rent_max: 11000 },
			weights: { weight_outdoor: 4 },
			unused: [],
			kept: false
		});
	});

	it('leaves what the member changed afterwards', () => {
		expect(undo({ rent_max: 9500 })).toMatchObject({
			search: {},
			weights: { weight_outdoor: 4 },
			kept: true
		});
	});

	it('is nothing when everything was changed afterwards', () => {
		expect(undo({ rent_max: 9500 }, { weight_outdoor: 6 })).toBeNull();
	});
});
