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
			'Id-handling (Alice)',
			'Anställningsintyg (Alice), daterat 2 november 2026',
			'Lönebesked eller inkomstintyg (Person 2), daterat 1 december 2026'
		]);
		expect(sv.empty).toBe(false);

		const en = buildSummary(withDocuments, { locale: 'en' });
		expect(en.documents?.heading).toBe('Sent separately');
		expect(en.documents?.lines[1]).toBe('Employment certificate (Alice), dated 2 November 2026');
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
