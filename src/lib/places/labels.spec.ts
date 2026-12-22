import { describe, expect, it } from 'vitest';
import type { TravelRow } from '#lib/places.ts';
import { transitText, travelText } from './labels.ts';

function row(minutes: TravelRow['minutes'], changes: number | null, departures = 0): TravelRow {
	return {
		place: { arrive_by: '08:30:00' } as TravelRow['place'],
		minutes,
		transit: { changes, departures }
	};
}

describe('travelText', () => {
	it('leaves out zero minutes', () => {
		expect(travelText(60)).toBe('1 h');
		expect(travelText(65)).toBe('1 h 5 min');
	});
});

describe('transitText', () => {
	it('says the time, the changes and the trips that arrive in time', () => {
		const text = transitText(row({ transit: 72 }, 1, 2));
		expect(text).toContain('1 h 12 min');
		expect(text).toContain('06:30–08:30');
	});

	it('leaves out its own walking time when the table already has one', () => {
		expect(transitText(row({ walking: 18, transit: 14 }, null))).not.toMatch(/\d/);
		expect(transitText(row({ transit: 14 }, null))).toContain('14 min');
		expect(transitText(row({ walking: null, transit: 14 }, null))).toContain('14 min');
	});
});
