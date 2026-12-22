import { describe, expect, it } from 'vitest';
import { factsText } from './facts.ts';

const nothing = {
	balcony: null,
	garden: null,
	furnished: null,
	build_year: null,
	renovation_year: null
};

describe('factsText', () => {
	it('puts what the listing says in one line', () => {
		expect(
			factsText({
				balcony: true,
				garden: true,
				furnished: false,
				build_year: 1972,
				renovation_year: 2019
			})
		).toBe('Balkong eller uteplats, trädgård, omöblerad, byggår 1972, renoverad 2019');
	});

	it('leaves out what is not there or not said', () => {
		expect(factsText({ ...nothing, balcony: false, build_year: 1972 })).toBe('Byggår 1972');
	});

	it('says so when the listing says nothing', () => {
		expect(factsText(nothing)).toBe('Annonsen säger inget mer.');
	});
});
