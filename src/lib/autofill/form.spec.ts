import { describe, expect, it } from 'vitest';
import type { AutofillData, AutofillMember } from '#lib/supabase/database.types.ts';
import {
	answer,
	fillForm,
	formSchema,
	matchPrompt,
	readMatches,
	ruleFor,
	shortcutFor,
	valueOf,
	type DetailKey,
	type Question
} from './form.ts';

const text = (id: number, label: string, type = 'text'): Question => ({
	id,
	kind: 'text',
	type,
	label,
	options: []
});
const choice = (id: number, label: string, options: string[]): Question => ({
	id,
	kind: 'choice',
	type: 'radio',
	label,
	options
});

// Made-up people.
const ada: AutofillMember = {
	display_name: 'Ada',
	email: 'ada@example.com',
	phone: '0701234567',
	first_name: 'Ada',
	last_name: 'Påhittad',
	home_address: 'Testgatan 1',
	home_postal_code: '123 45',
	home_city: 'Teststad',
	current_landlord: 'Testvärden AB',
	landlord_contact: 'Tove Test, 070-000 00 00',
	employer: 'Testbolaget',
	employer_contact: null,
	position: 'Testare',
	employment_type: 'permanent',
	employment_start: '2020-03-01',
	monthly_income: 30000,
	pets: null,
	smoking: false
};
const bo: AutofillMember = {
	...ada,
	display_name: 'Bo Exempel',
	first_name: null,
	last_name: null,
	employer: 'Annat bolag',
	monthly_income: 25000
};
const data: AutofillData = {
	language: 'sv',
	household: { adults: 2, children: 0, intro: 'Vi är två lugna testare.', move_in: '2027-03-01' },
	members: [ada, bo]
};

describe('what a question asks for', () => {
	// The questions on HKM's form as they stood on 2026-12-24.
	it.each<[string, DetailKey | null]>([
		['Förnamn', 'me.first_name'],
		['Efternamn', 'me.last_name'],
		['Personnummer – 10 siffror', null],
		['Epost', 'me.email'],
		['Mobil/Telefon', 'me.phone'],
		['Nuvarande hyresvärd', 'me.current_landlord'],
		['Adress', 'me.address'],
		['Postnr', 'me.postal_code'],
		['Ort', 'me.city'],
		['Uppge namn och telefonnummer till din nuvarande hyresvärd.', 'me.landlord_contact'],
		['Arbetsgivare', 'me.employer'],
		['Arbetsgivare referensperson och telefonnummer', 'me.employer_contact'],
		['Årsinkomst', 'me.yearly_income'],
		['Medsökandes personnummer – 10 siffror', null],
		['Medsökandes förnamn', 'other.first_name'],
		['Medsökandes efternamn', 'other.last_name'],
		['Medsökandes arbetsgivare', 'other.employer'],
		['Medsökandes arbetsgivare referensperson och telefonnummer', 'other.employer_contact'],
		['Medsökandes årsinkomst', 'other.yearly_income'],
		['Skriv en kort presentation om dig själv', 'presentation'],
		['Övriga kommentarer eller önskemål (t ex. hyresnivå, marklägenhet, hiss etc.)', null]
	])('%s', (label, key) => {
		expect(ruleFor(text(1, label))).toBe(key);
	});

	it.each<[string, DetailKey | null]>([
		['Har du betalningsanmärkningar eller skulder hos Kronofogen?', null],
		['Är ni två som söker bostad tillsammans?', 'co_applicant'],
		['Storlek på lägenheten', null],
		['Hur många vuxna ska bo i lägenheten', 'adults'],
		['Hur många barn ska bo i lägenheten', 'children'],
		['Har du husdjur?', 'me.pets']
	])('%s, with options', (label, key) => {
		expect(ruleFor(choice(1, label, ['Ja', 'Nej']))).toBe(key);
	});

	it('reads a count from options that say it themselves', () => {
		expect(ruleFor(choice(1, 'Hushåll', ['1 vuxen', '2 vuxna']))).toBe('adults');
		expect(ruleFor(choice(1, 'Hushåll', ['0 barn', '1 barn']))).toBe('children');
	});
});

describe('answers', () => {
	it('fills in the usual questions, and says what is missing', () => {
		const { fills, missing } = fillForm(
			[
				text(0, 'Förnamn'),
				text(1, 'Medsökandes förnamn'),
				text(2, 'Medsökandes efternamn'),
				text(3, 'Årsinkomst'),
				text(4, 'Arbetsgivare referensperson'),
				text(5, 'Telefon', 'tel'),
				choice(6, 'Antal vuxna', ['1 vuxen', '2 vuxna', '3 vuxna', '4 eller fler vuxna'])
			],
			new Map(),
			data
		);
		expect(fills).toEqual([
			{ id: 0, value: 'Ada' },
			{ id: 1, value: 'Bo' },
			{ id: 2, value: 'Exempel' },
			{ id: 3, value: '360000' },
			{ id: 5, value: '070-123 45 67' },
			{ id: 6, option: 1 }
		]);
		expect(missing).toEqual(['me.employer_contact']);
	});

	it('never answers what only the member may, whatever the model says', () => {
		const asked = [
			text(0, 'Personnummer'),
			text(1, 'Födelsedatum'),
			choice(2, 'Har du skulder hos Kronofogden?', ['Ja', 'Nej']),
			choice(3, 'Jag godkänner villkoren', ['Ja', 'Nej']),
			text(4, 'Kontonummer')
		];
		const matched = new Map<number, DetailKey>(asked.map(({ id }) => [id, 'me.smoking']));
		expect(fillForm(asked, matched, data)).toEqual({ fills: [], missing: [] });
	});

	it('picks an option only when one clearly fits', () => {
		const adults = ['1', '2', '3', '4 eller fler'];
		expect(answer(choice(0, 'Antal', adults), 5)).toEqual({ id: 0, option: 3 });
		expect(answer(choice(0, 'Antal', ['1-2', '3-4']), 2)).toEqual({ id: 0, option: 0 });
		expect(answer(choice(0, 'Rökare', ['Ja', 'Nej']), false)).toEqual({ id: 0, option: 1 });
		expect(answer(choice(0, 'Rökare', ['Ja, ute', 'Ibland']), false)).toBeNull();
		expect(answer(choice(0, 'Rökare', ['Inne', 'Ute']), false)).toBeNull();
		expect(
			answer(choice(0, 'Anställning', ['Välj', 'Fast anställning', 'Vikariat']), {
				employment: 'permanent'
			})
		).toEqual({ id: 0, option: 1 });
		expect(answer(choice(0, 'Stad', ['Lund', 'Malmö']), 'Ystad')).toBeNull();
	});

	it('reads yes or no out of what is written about pets', () => {
		const asked = [choice(0, 'Har du husdjur?', ['Ja', 'Nej'])];
		const withPets = (pets: string) =>
			fillForm(asked, new Map(), { ...data, members: [{ ...ada, pets }] }).fills;
		expect(withPets('En katt')).toEqual([{ id: 0, option: 0 }]);
		expect(withPets('Inga')).toEqual([{ id: 0, option: 1 }]);
	});

	it('leaves a field that would refuse the answer', () => {
		expect(answer(text(0, 'Inflyttning', 'date'), { day: '2027-03-01' })).toEqual({
			id: 0,
			value: '2027-03-01'
		});
		expect(answer(text(0, 'Inflyttning', 'date'), 'i mars')).toBeNull();
		expect(answer(text(0, 'Postnr', 'number'), '123 45')).toBeNull();
		expect(answer(text(0, 'Presentation'), 'Jag är 19900101-1234')).toBeNull();
	});

	it('has no other member to answer for in a household of one', () => {
		expect(valueOf({ ...data, members: [ada] }, 'other.first_name')).toBeNull();
		expect(valueOf({ ...data, members: [ada] }, 'co_applicant')).toBe(false);
	});
});

describe('the model', () => {
	it('sees the questions and no details', () => {
		const prompt = matchPrompt([text(3, 'Var jobbar du?')]);
		expect(JSON.parse(prompt)).toEqual([{ id: 3, label: 'Var jobbar du?' }]);
	});

	it('can only name details that exist, for questions it was asked', () => {
		const matches = readMatches(
			{
				matches: [
					{ id: 3, detail: 'me.employer' },
					{ id: 4, detail: 'me.employer' },
					{ id: 3.5, detail: 'me.savings' }
				]
			},
			[text(3, 'Var jobbar du?')]
		);
		expect([...matches]).toEqual([[3, 'me.employer']]);
	});
});

it('reads what the shortcut sends and drops what is not a question', () => {
	const read = formSchema.parse({
		questions: [
			{ id: 1, kind: 'text', label: '  Förnamn * ' },
			{ id: 'x' },
			{ id: 2, kind: 'text', label: '' }
		]
	});
	expect(read.questions).toEqual([text(1, 'Förnamn')]);
});

it('has a shortcut only for the addresses it was made for', () => {
	expect(shortcutFor('https://flyttapp-kappa.vercel.app')).toBe('/shortcuts/flyttapp.shortcut');
	expect(shortcutFor('http://localhost:5173')).toBeNull();
});
