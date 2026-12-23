import { describe, expect, it } from 'vitest';
import { factorDetail, longestStops } from './factor-detail.ts';
import { formatUntil } from './labels.ts';
import type { Factor, ScoringListing } from '#lib/scoring.ts';

const now = new Date('2026-12-21T12:00:00Z');
const listing: ScoringListing = {
	title: null,
	lat: null,
	lng: null,
	rooms: 3,
	rent_sek: 8450,
	utilities_sek: null,
	balcony: true,
	garden: null,
	build_year: 1962,
	renovation_year: 2015,
	available_from: '2027-02-01',
	available_to: null,
	contract_type: 'unknown',
	first_seen_at: '2026-12-20T08:00:00Z',
	condition: 'good',
	commute: null
};
const preferences = {
	rent_min: 0,
	rent_max: 9000,
	rooms_min: 2,
	rooms_max: 3,
	target_move_in: '2027-03-01',
	second_hand: 'yes',
	second_hand_min_months: 12,
	time_zone: 'Europe/Stockholm',
	commute_mode: 'transit' as const,
	commute_target_min: 30,
	commute_max_min: 75
};

/** The line for one factor, with plain spaces. */
function line(
	factor: Factor,
	over: Partial<ScoringListing & { available_to: string }> = {},
	state = {},
	rentMin = 0
) {
	return (
		factorDetail(
			{ factor, missing: false, unused: false, ...state },
			{
				listing: { ...listing, ...over },
				result: { effectiveRent: 8450, distanceKm: 1.24 },
				preferences: { ...preferences, rent_min: rentMin },
				commute: [
					{ name: 'Jobbet', minutes: 72 },
					{ name: 'Skolan', minutes: null },
					{ name: 'Farmor', minutes: undefined }
				],
				postedAt: '2026-12-20T08:00:00Z',
				now
			}
		)?.replace(/\s/g, ' ') ?? null
	);
}

describe('factorDetail', () => {
	it("shows the listing's own value beside the member's wish", () => {
		expect(line('price')).toBe('8 450 kr, din gräns är 9 000 kr');
		expect(line('size')).toBe('3 rum, du söker 2–3');
		expect(line('freshness')).toBe('publicerad i går');
		expect(line('distance')).toBe('1,2 km från centrum');
		expect(line('move_in')).toBe('ledig 1 feb. 2027, du vill flytta 1 mars 2027');
		expect(line('commute')).toBe(
			'Buss och tåg: Jobbet 1 h 12 min, Skolan ingen väg, Farmor söks. Mål 30 min, max 75 min'
		);
	});

	it('explains a rent that does not get full marks under the limit', () => {
		expect(line('price', {}, {}, 5000)).toBe(
			'8 450 kr, din gräns är 9 000 kr. 5 000 kr eller mindre ger 100'
		);
	});

	it('says when a let ends', () => {
		expect(line('move_in', { available_to: '2027-12-31' })).toContain('31 dec. 2027');
	});

	it('says what the condition rests on, with the newest year', () => {
		expect(line('condition')).toBe('enligt orden i annonsen, renoverat 2015');
		expect(line('condition', { condition: 0.8, renovation_year: null })).toBe(
			'bedömt av AI, byggt 1962'
		);
		expect(line('condition', { condition: null, build_year: null, renovation_year: null })).toBe(
			null
		);
	});

	it('names the best outdoor space', () => {
		expect(line('outdoor')).toBe('har balkong. En trädgård ger 100');
		expect(line('outdoor', { garden: true })).toBe('har trädgård');
		expect(line('outdoor', { garden: false, balcony: false })).toBe(
			'varken trädgård eller balkong'
		);
	});

	it('says nothing for a factor that is missing or unused', () => {
		expect(line('price', {}, { missing: true })).toBeNull();
		expect(line('price', {}, { unused: true })).toBeNull();
	});
});

describe('formatUntil', () => {
	it('counts calendar days ahead and goes quiet once the day has passed', () => {
		expect(formatUntil('2026-12-28', 'Europe/Stockholm', now)).toBe('om 7 dagar');
		expect(formatUntil('2026-12-21', 'Europe/Stockholm', now)).toBe('i dag');
		expect(formatUntil('2026-12-20', 'Europe/Stockholm', now)).toBeNull();
	});
});

describe('longestStops', () => {
	it('names the trips that decide: no way there, then the longest', () => {
		const stops = [
			{ name: 'Skolan', minutes: 4 },
			{ name: 'Jobbet', minutes: 28 },
			{ name: 'Farmor', minutes: 51 },
			{ name: 'Verkstan', minutes: undefined }
		];
		expect(longestStops(stops, 2).map((stop) => stop.name)).toEqual(['Jobbet', 'Farmor']);
		expect(
			longestStops([...stops, { name: 'Ön', minutes: null }], 2).map((stop) => stop.name)
		).toEqual(['Farmor', 'Ön']);
	});
});
