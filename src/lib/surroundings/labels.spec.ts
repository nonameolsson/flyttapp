import { describe, expect, it } from 'vitest';
import { areaAnswer, nameText, sunText } from './labels.ts';

describe('nameText', () => {
	it.each([
		[{ name: 'Storgatan', ref: '9' }, 'Storgatan'],
		[{ name: null, ref: '9' }, 'väg 9'],
		[{ name: null, ref: 'E 22' }, 'E22'],
		[{ name: null, ref: 'E22' }, 'E22'],
		[{ name: null }, null]
	])('%o', (place, expected) => {
		expect(nameText(place)).toBe(expected);
	});
});

describe('sunText', () => {
	it.each([
		[525, '8\u00a0h 45\u00a0min'],
		[540, '9\u00a0h'],
		[45, '45\u00a0min']
	])('%d minutes', (minutes, expected) => {
		expect(sunText(minutes)).toBe(expected);
	});
});

describe('areaAnswer', () => {
	it('says what could decide it', () => {
		const area = {
			closeBy: [],
			noise: [{ kind: 'road' as const, name: null, metres: 40 }]
		};
		expect(areaAnswer(area)).toBe('Större väg 40\u00a0m');
	});

	it('says that nothing noisy is near, and when the map data is missing', () => {
		expect(areaAnswer({ closeBy: [], noise: [] })).toMatch(/^Vi hittade ingen/);
		expect(areaAnswer(null)).toMatch(/^Vi kunde inte hämta/);
	});
});
