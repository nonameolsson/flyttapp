import { describe, expect, it } from 'vitest';
import { answerState, earliestAnswerDay, offerDayText } from './labels.ts';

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

describe('an offer’s last day to answer', () => {
	const now = new Date('2027-01-10T12:00:00Z');
	const zone = 'Europe/Stockholm';

	it('is pressing today and tomorrow, and passed after it', () => {
		expect(answerState('2027-01-09', zone, now)).toBe('passed');
		expect(answerState('2027-01-10', zone, now)).toBe('soon');
		expect(answerState('2027-01-11', zone, now)).toBe('soon');
		expect(answerState('2027-01-12', zone, now)).toBe('later');
	});

	it('is named with how long is left, or asks how it went', () => {
		expect(offerDayText('2027-01-14', zone, now)).toContain('Svara senast');
		expect(offerDayText('2027-01-09', zone, now)).toContain('Hur gick det?');
	});
});
