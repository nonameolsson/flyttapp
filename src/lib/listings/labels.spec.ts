import { describe, expect, it } from 'vitest';
import { earliestAnswerDay } from './labels.ts';

describe('earliestAnswerDay', () => {
	const now = new Date('2026-12-23T23:30:00Z');

	it("is today in the member's time zone", () => {
		expect(earliestAnswerDay(null, 'Europe/Stockholm', now)).toBe('2026-12-24');
		expect(earliestAnswerDay('2027-01-14', 'Europe/Stockholm', now)).toBe('2026-12-24');
	});

	it('goes back to a saved day that has passed, so the form can still be sent', () => {
		expect(earliestAnswerDay('2026-12-20', 'Europe/Stockholm', now)).toBe('2026-12-20');
	});
});
