import { describe, expect, it } from 'vitest';
import { calledText } from './called.ts';

describe('calledText', () => {
	const call = {
		day: '2027-01-04',
		today: '2027-01-04',
		caller: 'Sam',
		noAnswer: false,
		written: false
	};
	it('says who called, as near as it was, and without the year', () => {
		expect(calledText(call)).toBe('Sam ringde i dag');
		expect(calledText({ ...call, today: '2027-01-05', noAnswer: true })).toBe(
			'Sam ringde i går, inget svar'
		);
		expect(calledText({ ...call, today: '2027-01-09', caller: null })).toBe('Du ringde 4 januari');
		expect(calledText({ ...call, caller: '' })).toBe('Ringt i dag');
		expect(calledText({ ...call, caller: null, written: true })).toBe('Du hörde av dig i dag');
		expect(calledText({ ...call, day: null })).toBe('');
	});
});
