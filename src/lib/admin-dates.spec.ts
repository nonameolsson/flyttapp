import { describe, expect, it } from 'vitest';
import { adminDate, adminTime } from './admin-dates.ts';

const now = new Date('2026-12-22T12:00:00Z');

describe('admin dates', () => {
	it('names the day, the month and the time in Sweden', () => {
		expect(adminTime('2026-12-19T13:07:00Z', now)).toMatch(/^19 dec\.?,? (kl\. )?14:07$/);
		expect(adminDate('2026-12-19T13:07:00Z', now)).toMatch(/^19 dec\.?$/);
	});

	it('names the year only when it is another one, by the Swedish clock', () => {
		expect(adminDate('2025-12-19T13:07:00Z', now)).toMatch(/2025$/);
		expect(adminDate('2025-12-31T23:30:00Z', now)).not.toMatch(/202/);
	});

	it('has a dash for what never happened', () => {
		expect(adminTime(null, now)).toBe('–');
	});
});
