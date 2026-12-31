import { describe, expect, it } from 'vitest';
import { labelParts } from './search-chips.ts';

describe('labelParts', () => {
	it('sets the figures apart, spaces and dashes included', () => {
		expect(labelParts('Högst 9\u00a0000 kr')).toEqual([
			{ text: 'Högst ', figure: false },
			{ text: '9\u00a0000', figure: true },
			{ text: ' kr', figure: false }
		]);
		expect(labelParts('2–3 rum')).toEqual([
			{ text: '2–3', figure: true },
			{ text: ' rum', figure: false }
		]);
		expect(labelParts('Balkong')).toEqual([{ text: 'Balkong', figure: false }]);
	});

	it('leaves the square of m² alone', () => {
		expect(labelParts('Minst 60 m²').map((part) => part.text)).toEqual(['Minst ', '60', ' m²']);
	});
});
