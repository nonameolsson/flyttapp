import { describe, expect, it } from 'vitest';
import type { ScoringPreferences } from '#lib/scoring.ts';
import { moveInPassed, pairOf, shownCount, type CountedListing } from './wishes.ts';

const prefs: ScoringPreferences = {
	rent_min: 5000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 10,
	rooms_min: 2,
	rooms_max: 3,
	target_move_in: null,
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
		status: 'new',
		...overrides
	};
}

describe('shownCount', () => {
	it('leaves out homes that are too expensive or too far away', () => {
		const homes = [home(), home({ rent_sek: 11001 }), home({ lat: 56 })];
		expect(shownCount(homes, prefs, areas)).toBe(1);
		expect(shownCount(homes, { ...prefs, rent_max: 12000, radius_km: 100 }, areas)).toBe(3);
	});

	it('counts homes with other room numbers or a lower rent, which are shown', () => {
		expect(shownCount([home({ rooms: 1 }), home({ rent_sek: 3000 })], prefs, areas)).toBe(2);
	});

	it('counts homes the feed never hides, as the feed does', () => {
		const homes = [
			home({ rent_sek: 20000, status: 'saved' }),
			home({ lat: 56, position_looked_up: true })
		];
		expect(shownCount(homes, prefs, areas)).toBe(2);
	});
});

describe('moveInPassed', () => {
	it('speaks up only when homes free today lose points', () => {
		expect(moveInPassed(null, '2026-12-23')).toBe(false);
		expect(moveInPassed('2027-01-01', '2026-12-23')).toBe(false);
		expect(moveInPassed('2026-12-09', '2026-12-23')).toBe(false);
		expect(moveInPassed('2026-12-08', '2026-12-23')).toBe(true);
	});
});

it('knows which range a field belongs to', () => {
	expect(pairOf('rent_max')).toBe('rent');
	expect(pairOf('rooms_min')).toBe('rooms');
	expect(pairOf('radius_km')).toBeNull();
	expect(pairOf(undefined)).toBeNull();
});
