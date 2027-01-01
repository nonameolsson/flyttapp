import { describe, expect, it } from 'vitest';
import { doneText } from './done.ts';

describe('doneText', () => {
	const today = '2027-01-06';
	it('says who ticked it and when', () => {
		expect(doneText({ day: today, today, by: null })).toBe('Klart i dag av dig');
		expect(doneText({ day: '2027-01-05', today, by: 'Sam' })).toBe('Klart i går av Sam');
		expect(doneText({ day: '2027-01-02', today, by: 'Sam' })).toBe('Klart 2 januari av Sam');
	});
	it('says nothing when it is not known', () => {
		expect(doneText({ day: today, today, by: '' })).toBe('');
	});
});
