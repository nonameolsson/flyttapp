import { describe, expect, it } from 'vitest';
import type { SummaryField } from '#lib/supabase/database.types.ts';
import {
	AI_SUMMARY_FIELDS,
	DEFAULT_SUMMARY_FIELDS,
	financeGaps,
	gapField,
	summaryGaps,
	hasPersonnummer,
	housingReference,
	linkState,
	parseFinanceForm,
	parseIntroForm,
	parseLinkDays,
	parseSummaryOptions,
	summaryQuery,
	shownParts,
	withGuarantor
} from './finance.ts';

function formOf(values: Record<string, string | string[]>): FormData {
	const form = new FormData();
	for (const [key, value] of Object.entries(values)) {
		for (const one of Array.isArray(value) ? value : [value]) form.append(key, one);
	}
	return form;
}

describe('hasPersonnummer', () => {
	it('finds identity numbers in the usual forms', () => {
		expect(hasPersonnummer('900101-1234')).toBe(true);
		expect(hasPersonnummer('Mitt nr: 19900101-1234.')).toBe(true);
		expect(hasPersonnummer('121212+1212')).toBe(true);
		// Co-ordination numbers add 60 to the day.
		expect(hasPersonnummer('900161-1234')).toBe(true);
	});

	it('lets phone numbers, amounts and dates through', () => {
		expect(hasPersonnummer('070-123 45 67')).toBe(false);
		expect(hasPersonnummer('0701234567')).toBe(false);
		expect(hasPersonnummer('32 000 kr')).toBe(false);
		expect(hasPersonnummer('2021-03-01')).toBe(false);
		expect(hasPersonnummer('901301-1234')).toBe(false);
	});
});

describe('parseFinanceForm', () => {
	it('reads a filled form', () => {
		const parsed = parseFinanceForm(
			formOf({
				employer: ' Exempelbolaget AB ',
				position: 'Utvecklare',
				employment_type: 'permanent',
				employment_start: '2020-03-01',
				monthly_income: '42 000',
				savings: '180\u00a0000 kr',
				current_housing: '',
				reference_info: 'Hyresvärden kan nås via kontoret',
				pets: 'En katt',
				smoking: 'no'
			})
		);
		expect(parsed).toEqual({
			ok: true,
			value: {
				employer: 'Exempelbolaget AB',
				position: 'Utvecklare',
				employment_type: 'permanent',
				employment_start: '2020-03-01',
				monthly_income: 42000,
				savings: 180000,
				current_housing: null,
				reference_info: 'Hyresvärden kan nås via kontoret',
				pets: 'En katt',
				smoking: false
			}
		});
	});

	it('stores empty fields as null', () => {
		const parsed = parseFinanceForm(formOf({}));
		expect(parsed.ok && parsed.value).toMatchObject({
			employer: null,
			employment_type: null,
			monthly_income: null,
			savings: null,
			smoking: null
		});
	});

	it('keeps both texts from a page that still had two fields', () => {
		const parsed = parseFinanceForm(
			formOf({ current_housing: 'Trea i Exempelstad', reference_info: 'Fråga kontoret' })
		);
		expect(parsed.ok && parsed.value).toMatchObject({
			current_housing: null,
			reference_info: 'Trea i Exempelstad\nFråga kontoret'
		});
	});

	it('names each problem', () => {
		const parsed = parseFinanceForm(
			formOf({
				employment_type: 'astronaut',
				employment_start: '2020-13-45',
				monthly_income: '-5',
				savings: 'lots',
				reference_info: 'Ring mig, 900101-1234',
				pets: 'x'.repeat(201)
			})
		);
		expect(parsed).toEqual({
			ok: false,
			errors: {
				employment_type: 'invalid',
				employment_start: 'invalid',
				monthly_income: 'invalid',
				savings: 'invalid',
				reference_info: 'personnummer',
				pets: 'too_long'
			}
		});
	});
});

describe('housingReference', () => {
	it('puts the current housing first and says nothing twice', () => {
		expect(housingReference('Trea', 'Fråga kontoret')).toBe('Trea\nFråga kontoret');
		expect(housingReference('Trea', 'Trea\nFråga kontoret')).toBe('Trea\nFråga kontoret');
		expect(housingReference('Trea', null)).toBe('Trea');
		expect(housingReference(null, ' Fråga kontoret ')).toBe('Fråga kontoret');
		expect(housingReference(undefined, undefined)).toBe('');
	});
});

describe('parseIntroForm', () => {
	it('accepts text and refuses identity numbers', () => {
		expect(parseIntroForm(formOf({ summary_intro: ' Hej! ' }))).toEqual({
			ok: true,
			value: 'Hej!'
		});
		expect(parseIntroForm(formOf({ summary_intro: '' }))).toEqual({ ok: true, value: null });
		expect(parseIntroForm(formOf({ summary_intro: '19900101-1234' }))).toEqual({
			ok: false,
			problem: 'personnummer'
		});
	});
});

describe('summary options', () => {
	it('starts with the defaults, without savings', () => {
		const options = parseSummaryOptions(new URLSearchParams(), 'sv');
		expect(options).toEqual({
			fields: DEFAULT_SUMMARY_FIELDS,
			savings: 'none',
			rent: null,
			language: 'sv'
		});
	});

	it('never offers contact details or photos to an AI draft', () => {
		expect(AI_SUMMARY_FIELDS).not.toContain('contact');
		expect(AI_SUMMARY_FIELDS).not.toContain('photo');
	});

	it('includes the guarantor only when asked, and offers it only to those who have one', () => {
		expect(DEFAULT_SUMMARY_FIELDS).not.toContain('guarantor');
		expect(AI_SUMMARY_FIELDS).not.toContain('guarantor');
		const { fields } = parseSummaryOptions(new URLSearchParams('set=1&f=names&f=guarantor'), 'sv');
		expect(withGuarantor(fields, true)).toEqual(['names', 'guarantor']);
		expect(withGuarantor(fields, false)).toEqual(['names']);
	});

	it('reads the chosen fields, rent and language, and drops unknown ones', () => {
		const options = parseSummaryOptions(
			new URLSearchParams('set=1&f=income&f=ratio&f=bank&savings=exact&rent=9%20500&lang=en'),
			'sv'
		);
		expect(options).toEqual({
			fields: ['income', 'ratio', 'savings'],
			savings: 'exact',
			rent: 9500,
			language: 'en'
		});
	});

	it('reads the old current housing group as the housing reference', () => {
		const preset = {
			summary_fields: ['names', 'housing'] as SummaryField[],
			summary_language: 'sv' as const
		};
		expect(parseSummaryOptions(new URLSearchParams(), 'sv', preset).fields).toEqual([
			'names',
			'references'
		]);
		expect(
			parseSummaryOptions(new URLSearchParams('set=1&f=housing&f=references'), 'sv').fields
		).toEqual(['references']);
	});

	it('can leave everything out', () => {
		const options = parseSummaryOptions(new URLSearchParams('set=1&savings=none'), 'en');
		expect(options.fields).toEqual([]);
	});

	it('round-trips through the query string', () => {
		const options = parseSummaryOptions(
			new URLSearchParams('set=1&f=names&f=intro&savings=none&rent=8000&lang=sv'),
			'en'
		);
		expect(parseSummaryOptions(new URLSearchParams(summaryQuery(options)), 'en')).toEqual(options);
	});

	it("starts from the household's saved defaults, with the rent from the query", () => {
		const preset = {
			summary_fields: ['documents', 'names', 'savings', 'bank'] as SummaryField[],
			summary_language: 'en' as const
		};
		expect(parseSummaryOptions(new URLSearchParams('rent=8000'), 'sv', preset)).toEqual({
			fields: ['names', 'documents', 'savings'],
			savings: 'exact',
			rent: 8000,
			language: 'en'
		});
	});

	it('lets the chosen options win over the saved defaults', () => {
		const preset = { summary_fields: ['names'] as SummaryField[], summary_language: 'en' as const };
		const options = parseSummaryOptions(
			new URLSearchParams('set=1&f=income&savings=none'),
			'sv',
			preset
		);
		expect(options).toEqual({ fields: ['income'], savings: 'none', rent: null, language: 'sv' });
	});
});

describe('share links', () => {
	it('accepts 1 to 90 days', () => {
		expect(parseLinkDays('7')).toBe(7);
		expect(parseLinkDays('90')).toBe(90);
		expect(parseLinkDays('0')).toBeNull();
		expect(parseLinkDays('91')).toBeNull();
		expect(parseLinkDays('7.5')).toBeNull();
	});

	it('tells active, expired and revoked links apart', () => {
		const now = new Date('2026-12-19T12:00:00Z');
		expect(linkState({ expires_at: '2026-12-26T12:00:00Z', revoked_at: null }, now)).toBe('active');
		expect(linkState({ expires_at: '2026-12-18T12:00:00Z', revoked_at: null }, now)).toBe(
			'expired'
		);
		expect(
			linkState({ expires_at: '2026-12-26T12:00:00Z', revoked_at: '2026-12-19T11:00:00Z' }, now)
		).toBe('revoked');
	});
});

describe('shownParts', () => {
	it('counts the rent beside the income only when there is a rent', () => {
		expect(shownParts({ fields: ['names', 'income', 'ratio'], rent: null })).toBe(2);
		expect(shownParts({ fields: ['names', 'income', 'ratio'], rent: 9000 })).toBe(3);
	});
});

describe('financeGaps', () => {
	it('lists everything for a member who has not started', () => {
		expect(financeGaps(undefined)).toEqual(['employment', 'income']);
	});

	it('asks an employee for the employer and start date', () => {
		expect(
			financeGaps({
				employment_type: 'permanent',
				employer: 'Exempel AB',
				monthly_income: 30000,
				savings: 0
			})
		).toEqual(['employment']);
		expect(
			financeGaps({
				employment_type: 'permanent',
				employer: 'Exempel AB',
				employment_start: '2020-01-01',
				monthly_income: 30000,
				savings: 0
			})
		).toEqual([]);
	});

	it('does not ask a student or a self-employed member for an employer', () => {
		expect(financeGaps({ employment_type: 'student', monthly_income: 9000 })).toEqual([]);
		expect(
			financeGaps({
				employment_type: 'self_employed',
				employment_start: '2021-03-01',
				monthly_income: 40000
			})
		).toEqual([]);
	});

	it('asks a self-employed member since when, as landlords do', () => {
		expect(financeGaps({ employment_type: 'self_employed', monthly_income: 40000 })).toEqual([
			'employment'
		]);
	});

	it('never says savings are missing', () => {
		expect(financeGaps({ employment_type: 'retired', monthly_income: 20000 })).toEqual([]);
	});
});

describe('summaryGaps', () => {
	const sam = { monthly_income: 12000, employment_type: 'permanent' as const, employer: 'X AB' };

	it('names every chosen part that says nothing, with its field', () => {
		expect(
			summaryGaps(sam, ['employment', 'income', 'references', 'pets_smoking', 'savings_range'])
		).toEqual([
			{ gap: 'employment', field: 'employment_start' },
			{ gap: 'savings', field: 'savings' },
			{ gap: 'references', field: 'reference_info' },
			{ gap: 'pets_smoking', field: 'pets' }
		]);
	});

	it('leaves out what is not chosen or is filled in', () => {
		expect(summaryGaps(sam, ['income'])).toEqual([]);
		expect(
			summaryGaps({ ...sam, savings: 0, smoking: false, reference_info: 'Hyr sedan 2020' }, [
				'references',
				'pets_smoking',
				'savings'
			])
		).toEqual([]);
	});

	it('leads to the first empty field about the work', () => {
		expect(gapField('employment', undefined)).toBe('employment_type');
		expect(gapField('employment', { employment_type: 'hourly' })).toBe('employer');
		expect(gapField('income', undefined)).toBe('monthly_income');
	});
});
