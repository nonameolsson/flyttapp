import { describe, expect, it } from 'vitest';
import {
	costAnswer,
	descriptionAnswer,
	factsText,
	openingText,
	rulesInText,
	tellingFacts
} from './facts.ts';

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

	it('names a balcony it says is not there, and leaves out what is not said', () => {
		expect(factsText({ ...nothing, balcony: false, build_year: 1972 })).toBe(
			'Ingen balkong eller uteplats, byggår 1972'
		);
	});

	it('says pets and smoking where the text settles them', () => {
		expect(factsText({ ...nothing, pets: false, smoking: false })).toBe('Inga husdjur, rökfritt');
	});

	it('says so when the listing says nothing', () => {
		expect(factsText(nothing)).toBe('Annonsen säger inget mer.');
	});
});

describe('tellingFacts', () => {
	it('names the two facts that tell most, and not what most homes have in common', () => {
		expect(
			tellingFacts({
				...nothing,
				balcony: true,
				garden: false,
				furnished: false,
				pets: 'agreed',
				renovation_year: 2019
			})
		).toBe('Balkong eller uteplats, husdjur efter överenskommelse');
	});

	it('names only the first when there is room for one', () => {
		expect(tellingFacts({ ...nothing, balcony: true, pets: true }, 1)).toBe(
			'Balkong eller uteplats'
		);
	});

	it('is null when the listing says none of them', () => {
		expect(tellingFacts({ ...nothing, garden: false, smoking: false })).toBeNull();
	});
});

describe('rulesInText', () => {
	it.each([
		['Inga husdjur och ej rökare.', false, false],
		['Husdjur accepteras ej. Rökfri lägenhet.', false, false],
		['Djurfritt och rökfritt hus.', false, false],
		['Rökning är förbjuden i huset.', null, false],
		['Husdjur är välkomna.', true, null],
		['No pets, non-smoking.', false, false],
		['Pets are welcome.', true, null],
		['Pets not allowed.', false, null],
		['Husdjur efter överenskommelse.', 'agreed', null],
		['Pets on request.', 'agreed', null],
		['Inga problem med husdjur i kvarteret.', null, null],
		['Ljus trea nära stranden.', null, null],
		[null, null, null]
	])('reads %j', (text, pets, smoking) => {
		expect(rulesInText(text)).toEqual({ pets, smoking });
	});
});

describe('descriptionAnswer', () => {
	it('names what the text covers, else shows how it starts', () => {
		expect(descriptionAnswer('Nytt kök och badrum. Tvättstuga i källaren.', 'sv')).toBe(
			'Om kök, badrum, tvätt och förråd'
		);
		expect(descriptionAnswer('Ljus trea.', 'sv')).toBe('Ljus trea.');
	});
});

describe('openingText', () => {
	it('cuts between words, without a stop before the ellipsis', () => {
		expect(openingText('Ljus trea. Nära stranden och torget.', 11)).toBe('Ljus trea…');
		expect(openingText('Ljus trea nära stranden', 12)).toBe('Ljus trea…');
	});

	it('keeps a short text whole, on one line', () => {
		expect(openingText('Ljus trea.\nNära stranden.')).toBe('Ljus trea. Nära stranden.');
	});
});

describe('costAnswer', () => {
	const label = (item: string) => item.toUpperCase();
	const line = (item: 'electricity' | 'internet' | 'water', amount: number | null) => ({
		item,
		amount,
		basis: 'estimate' as const
	});
	const plain = (text: string) => text.replace(/\s/g, ' ');

	it('says what comes on top of the rent', () => {
		const lines = [line('electricity', 600), line('water', 0), line('internet', 400)];
		expect(plain(costAnswer({ rent: 8900, total: 9900, lines }, label, 'sv'))).toBe(
			'Hyra 8 900 + 1 000 kr electricity och internet'
		);
	});

	it('names what is not known, and says so when there is only the rent', () => {
		expect(
			plain(costAnswer({ rent: 8900, total: 8900, lines: [line('water', 0)] }, label, 'sv'))
		).toBe('Hyra 8 900 kr, inget mer att betala');
		const lines = [line('electricity', null), line('internet', 400)];
		expect(plain(costAnswer({ rent: 8900, total: 9300, lines }, label, 'sv'))).toBe(
			'Hyra 8 900 + 400 kr internet. Okänt: electricity'
		);
	});
});
