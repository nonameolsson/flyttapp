import { describe, expect, it } from 'vitest';
import { mentionsPets, ownQuestions, type Unsaid } from './questions.ts';

const full: Unsaid = {
	rent_sek: 8900,
	rooms: 3,
	size_m2: 74,
	available_from: '2027-02-01',
	deposit: { kind: 'none' },
	pets: true
};
const none = { hasPets: false, askIncome: false };
const about = (listing: Unsaid, household = none, asked: { sv: string; en: string }[] = []) =>
	ownQuestions(listing, household, asked).map(({ ask }) => ask.sv);

describe('ownQuestions', () => {
	it('asks nothing when the listing says it all', () => {
		expect(about(full)).toEqual([]);
	});

	it('asks about each missing fact, in both languages', () => {
		const empty = {
			rent_sek: null,
			rooms: null,
			size_m2: null,
			available_from: null,
			deposit: null,
			pets: null
		};
		expect(about(empty, { hasPets: true, askIncome: true })).toHaveLength(7);
		for (const { ask } of ownQuestions(empty, none)) expect(ask.sv).not.toBe(ask.en);
	});

	it('leaves out what the AI already asks about', () => {
		const flag = { sv: 'Är två månadshyror i deposition förhandlingsbart?', en: 'x' };
		expect(about({ ...full, deposit: null }, none, [flag])).toEqual([]);
		// Another question about money is not the same one.
		const power = { sv: 'Vad kostar elen i månaden?', en: 'x' };
		expect(about({ ...full, rent_sek: null }, none, [power])).toHaveLength(1);
	});

	it('asks about pets only for a household that has them, until it is settled', () => {
		const pets = { hasPets: true, askIncome: false };
		expect(about({ ...full, pets: 'agreed' }, pets)).toHaveLength(1);
		expect(about({ ...full, pets: null }, pets)).toHaveLength(1);
		expect(about({ ...full, pets: false }, pets)).toEqual([]);
		expect(about({ ...full, pets: null })).toEqual([]);
	});
});

describe('mentionsPets', () => {
	it.each([
		['En katt', true],
		['Hund, 4 år', true],
		['Nej', false],
		['Inga husdjur', false],
		['No', false],
		['Norsk skogkatt', true],
		['  ', false],
		[null, false]
	])('%s: %s', (text, expected) => expect(mentionsPets(text)).toBe(expected));
});
