import { describe, expect, it } from 'vitest';
import { buildSummary, formatBand } from './summary.ts';
import type { SummaryPayload } from '#lib/supabase/database.types.ts';

const payload: SummaryPayload = {
	fields: ['names', 'intro', 'employment', 'income', 'ratio', 'savings_range', 'pets_smoking'],
	household: 'Testhushållet',
	introduction: 'Vi är två lugna vuxna.',
	combined_income: 72000,
	rent_sek: 9000,
	rent_to_income: 0.125,
	combined_savings_band: [100000, 250000],
	members: [
		{
			name: 'Alice',
			employer: 'Exempelbolaget AB',
			employment_type: 'permanent',
			employment_start: '2020-03-01',
			monthly_income: 42000,
			savings_band: [100000, 250000],
			smoking: false
		},
		{ monthly_income: 30000, savings_band: [0, 25000] }
	]
};

/** Swedish and English number formats use other spaces; compare with plain ones. */
const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

describe('buildSummary', () => {
	it('writes the facts and members in Swedish', () => {
		const doc = buildSummary(payload, { locale: 'sv' });
		expect(doc.title).toBe('Underlag för hyresvärd');
		expect(doc.household).toBe('Testhushållet');
		expect(doc.facts.map((f) => [f.label, plain(f.value)])).toEqual([
			['Inkomst före skatt', '72 000 kr/mån'],
			['Hyra', '9 000 kr/mån'],
			['Hyra av inkomst', '13 %'],
			['Sparande', '100 000–250 000 kr']
		]);
		expect(doc.ratioNote).toBe('Hushållets inkomst före skatt är 8 gånger hyran.');
		expect(doc.members[0].name).toBe('Alice');
		expect(doc.members[0].rows.map((r) => [r.label, plain(r.value)])).toEqual([
			['Arbetsgivare', 'Exempelbolaget AB'],
			['Anställning', 'Tillsvidareanställning'],
			['Anställd sedan', 'mars 2020'],
			['Inkomst före skatt', '42 000 kr/mån'],
			['Sparande', '100 000–250 000 kr'],
			['Rökning', 'Röker inte']
		]);
		// A member without a name gets a neutral one.
		expect(doc.members[1].name).toBe('Person 2');
		expect(doc.empty).toBe(false);
	});

	it('writes English when the link is in English', () => {
		const doc = buildSummary(payload, { locale: 'en' });
		expect(doc.title).toBe('Tenant summary');
		expect(doc.facts[0]).toEqual({
			label: 'Income before tax',
			value: 'SEK 72,000/month',
			figure: true
		});
		expect(doc.facts[2].value).toBe('13%');
		expect(doc.members[0].rows.find((r) => r.label === 'Employed since')?.value).toBe('March 2020');
	});

	it('leaves out members with nothing to show', () => {
		const doc = buildSummary({ fields: ['intro'], members: [{}, {}] }, { locale: 'sv' });
		expect(doc.members).toEqual([]);
		expect(doc.empty).toBe(true);
	});

	it('lists the documents sent separately, with names and dates', () => {
		const withDocuments: SummaryPayload = {
			fields: ['names', 'documents'],
			members: [
				{
					name: 'Alice',
					documents: [{ item: 'id' }, { item: 'employment_certificate', ready_on: '2026-11-02' }]
				},
				{ documents: [{ item: 'income_proof', ready_on: '2026-12-01' }] }
			]
		};
		const sv = buildSummary(withDocuments, { locale: 'sv' });
		expect(sv.documents?.heading).toBe('Bifogas separat');
		expect(sv.documents?.lines).toEqual([
			'Anställningsintyg (Alice), daterat 2 november 2026',
			'Inkomstbevis (Person 2), daterat 1 december 2026'
		]);
		expect(sv.empty).toBe(false);

		const en = buildSummary(withDocuments, { locale: 'en' });
		expect(en.documents?.heading).toBe('Sent separately');
		expect(en.documents?.lines[0]).toBe('Employment certificate (Alice), dated 2 November 2026');
	});

	it('says since when a member has run a business, not been employed', () => {
		const doc = buildSummary(
			{
				fields: ['employment'],
				members: [{ employment_type: 'self_employed', employment_start: '2021-03-01' }]
			},
			{ locale: 'sv' }
		);
		expect(doc.members[0].rows).toContainEqual({
			label: 'Företagare sedan',
			value: 'mars 2021'
		});
	});

	it('never offers to send ID, or a look at the own credit record', () => {
		const doc = buildSummary(
			{
				fields: ['documents'],
				members: [{ name: 'Alice', documents: [{ item: 'id' }, { item: 'credit_check' }] }]
			},
			{ locale: 'sv' }
		);
		expect(doc.documents).toBeNull();
	});

	it('says the current housing once, as part of the reference', () => {
		const rows = (current_housing: string, reference_info?: string) =>
			buildSummary(
				{ fields: ['housing', 'references'], members: [{ current_housing, reference_info }] },
				{ locale: 'sv' }
			).members[0].rows.map((row) => [row.label, row.value]);
		expect(rows('Trea', 'Trea\nFråga kontoret')).toEqual([
			['Boendereferens', 'Trea\nFråga kontoret']
		]);
		// An older link with only the current housing still shows it.
		expect(rows('Trea')).toEqual([['Nuvarande boende', 'Trea']]);
	});

	it('has no documents section without ready documents', () => {
		expect(buildSummary(payload, { locale: 'sv' }).documents).toBeNull();
		expect(buildSummary({ fields: ['documents'], members: [{}] }, { locale: 'sv' }).empty).toBe(
			true
		);
	});

	it('names the listing when made for one', () => {
		expect(buildSummary(payload, { locale: 'sv', listing: 'Storgatan 1' }).subtitle).toBe(
			'Intresseanmälan för Storgatan 1'
		);
		expect(buildSummary(payload, { locale: 'en', listing: 'Storgatan 1' }).subtitle).toBe(
			'Application for Storgatan 1'
		);
		expect(buildSummary(payload, { locale: 'sv' }).subtitle).toBeNull();
	});

	it('shows an open-ended savings range', () => {
		expect(plain(formatBand([1000000, null], 'sv'))).toBe('Över 1 000 000 kr');
		expect(formatBand([1000000, null], 'en')).toBe('Over SEK 1,000,000');
	});
});

describe('contact details, household size and move-in date', () => {
	const payload = {
		fields: ['names', 'contact', 'household_size', 'move_in'],
		adults: 2,
		children: 1,
		move_in: '2027-04-01',
		members: [{ name: 'Alex', phone: '0701234567', email: 'alex@example.com' }]
	} satisfies Parameters<typeof buildSummary>[0];

	it('says them in Swedish and English', () => {
		const sv = buildSummary(payload, { locale: 'sv' });
		expect(sv.facts.map((f) => f.value)).toEqual(['2 vuxna, 1 barn', '1 april 2027']);
		expect(sv.members[0].rows.map((r) => r.value)).toEqual(['070-123 45 67', 'alex@example.com']);
		const en = buildSummary({ ...payload, adults: 1, children: 2 }, { locale: 'en' });
		expect(en.facts.map((f) => f.value)).toEqual(['1 adult, 2 children', '1 April 2027']);
	});

	it('takes the listing start date when that is later', () => {
		const moveIn = (availableFrom: string, move_in: string | undefined = payload.move_in) =>
			buildSummary({ ...payload, move_in }, { locale: 'en', availableFrom }).facts.at(-1)?.value;
		expect(moveIn('2027-05-01')).toBe('1 May 2027');
		expect(moveIn('2027-02-01')).toBe('1 April 2027');
		// Nobody has set a date: the listing's own.
		const noDate = { ...payload, move_in: undefined };
		const doc = buildSummary(noDate, { locale: 'en', availableFrom: '2027-02-01' });
		expect(doc.facts.at(-1)?.value).toBe('1 February 2027');
	});

	it('leaves the date out when the group is not chosen', () => {
		const doc = buildSummary(
			{ fields: ['names'], members: [] },
			{ locale: 'sv', availableFrom: '2027-05-01' }
		);
		expect(doc.facts).toEqual([]);
	});
});

describe('the guarantor', () => {
	it('is one line that never says who', () => {
		const payload = { fields: ['guarantor'], guarantor: true, members: [] } satisfies Parameters<
			typeof buildSummary
		>[0];
		expect(buildSummary(payload, { locale: 'sv' }).facts).toEqual([
			{ label: 'Borgensman', value: 'Finns' }
		]);
		expect(buildSummary(payload, { locale: 'en' }).facts).toEqual([
			{ label: 'Guarantor', value: 'Yes' }
		]);
	});

	it('says nothing when the household has none', () => {
		const doc = buildSummary({ fields: ['guarantor'], members: [] }, { locale: 'sv' });
		expect(doc.empty).toBe(true);
	});
});

describe('member photos', () => {
	const photo = '/9j/4AAQ';

	it('shows the photo with the member, named in the summary language', () => {
		const doc = buildSummary(
			{ fields: ['names', 'photo'], members: [{ name: 'Alex', photo }, { name: 'Sam' }] },
			{ locale: 'sv' }
		);
		expect(doc.members[0].photo).toEqual({
			src: 'data:image/jpeg;base64,/9j/4AAQ',
			alt: 'Foto på Alex'
		});
		expect(doc.members[1].photo).toBeNull();
	});

	it('shows a photo of both once, with both names', () => {
		const doc = buildSummary(
			{ fields: ['names', 'photo'], photo, members: [{ name: 'Alex' }, { name: 'Sam' }] },
			{ locale: 'sv' }
		);
		expect(doc.photo).toEqual({
			src: 'data:image/jpeg;base64,/9j/4AAQ',
			alt: 'Foto på Alex och Sam',
			caption: 'Alex och Sam'
		});
		expect(doc.members.map((member) => member.photo)).toEqual([null, null]);
	});

	it('leaves out the names of a photo of both when they are not chosen', () => {
		const doc = buildSummary({ fields: ['photo'], photo, members: [{}, {}] }, { locale: 'en' });
		expect(doc.empty).toBe(false);
		expect(doc.photo).toMatchObject({ alt: 'Photo of the applicants', caption: null });
	});

	it('keeps a member with nothing but a photo', () => {
		const doc = buildSummary({ fields: ['photo'], members: [{ photo }, {}] }, { locale: 'en' });
		expect(doc.empty).toBe(false);
		expect(doc.members.map((member) => member.photo?.alt)).toEqual(['Photo of Person 1']);
	});
});
