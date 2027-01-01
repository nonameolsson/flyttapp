import { formText as text } from '#lib/form.ts';
import type {
	EmploymentType,
	FinanceFields,
	FormFields,
	Language,
	SummaryField
} from '#lib/supabase/database.types.ts';
import { isBlank, wholeNumber } from '#lib/typed-number.ts';

/** Finances and the landlord summary (spec 7.5): form parsing and options. */

export const EMPLOYMENT_TYPES: readonly EmploymentType[] = [
	'permanent',
	'probationary',
	'fixed_term',
	'hourly',
	'self_employed',
	'student',
	'retired',
	'other'
];

/** Employment types where a landlord asks who the employer is and since when. */
export const WITH_EMPLOYER: readonly EmploymentType[] = [
	'permanent',
	'probationary',
	'fixed_term',
	'hourly'
];

/** Employment types where a landlord asks since when: a business should often have run for a year. */
const DATED_EMPLOYMENT: readonly EmploymentType[] = [...WITH_EMPLOYER, 'self_employed'];

/** A part of a member's finances that a landlord usually asks for. */
export type FinanceGap = 'employment' | 'income';

/**
 * What a landlord usually asks for that a member has not filled in yet, in
 * form order. Savings are optional, so they are never missing.
 */
export function financeGaps(row: FinanceFields | undefined): FinanceGap[] {
	const gaps: FinanceGap[] = [];
	const type = row?.employment_type ?? null;
	if (
		type === null ||
		(WITH_EMPLOYER.includes(type) && !row?.employer) ||
		(DATED_EMPLOYMENT.includes(type) && !row?.employment_start)
	) {
		gaps.push('employment');
	}
	if (row?.monthly_income == null) gaps.push('income');
	return gaps;
}

/** The first field to fill in for a gap, as named on Om er (`f-<field>-<member>`). */
export function gapField(gap: FinanceGap, row: FinanceFields | undefined): FinanceField {
	if (gap === 'income') return 'monthly_income';
	const type = row?.employment_type ?? null;
	if (type === null) return 'employment_type';
	return WITH_EMPLOYER.includes(type) && !row?.employer ? 'employer' : 'employment_start';
}

/** A part of the summary that was chosen but that a member has nothing in. */
export type SummaryGap = FinanceGap | 'savings' | 'references' | 'pets_smoking';

/**
 * What the chosen parts of the summary lack for one member, each with the field
 * to fill in. Unlike `financeGaps()` it also names what is optional: a part
 * chosen for the landlord to see is expected to say something.
 */
export function summaryGaps(
	row: FinanceFields | undefined,
	fields: readonly SummaryField[]
): { gap: SummaryGap; field: FinanceField }[] {
	const gaps: { gap: SummaryGap; field: FinanceField }[] = financeGaps(row)
		.filter((gap) => fields.includes(gap))
		.map((gap) => ({ gap, field: gapField(gap, row) }));
	if ((fields.includes('savings') || fields.includes('savings_range')) && row?.savings == null) {
		gaps.push({ gap: 'savings', field: 'savings' });
	}
	if (
		fields.includes('references') &&
		!housingReference(row?.current_housing, row?.reference_info)
	) {
		gaps.push({ gap: 'references', field: 'reference_info' });
	}
	if (fields.includes('pets_smoking') && !row?.pets && row?.smoking == null) {
		gaps.push({ gap: 'pets_smoking', field: 'pets' });
	}
	return gaps;
}

/** Limits that match the checks in the finance_profile table. */
export const FINANCE_LIMITS = {
	employer: 200,
	position: 200,
	// Room for what was two fields, current housing and references.
	reference_info: 1600,
	pets: 200,
	first_name: 100,
	last_name: 100,
	home_address: 200,
	home_postal_code: 12,
	home_city: 100,
	current_landlord: 200,
	landlord_contact: 200,
	employer_contact: 200,
	summary_intro: 1500,
	monthly_income: 10_000_000,
	savings: 1_000_000_000
} as const;

/** What only landlords' own forms ask for (spec 7.20), in the order of Om er. */
export const FORM_FIELDS = [
	'first_name',
	'last_name',
	'home_address',
	'home_postal_code',
	'home_city',
	'current_landlord',
	'landlord_contact',
	'employer_contact'
] as const satisfies readonly (keyof FormFields)[];

/**
 * Something written like a Swedish personal identity number (YYMMDD-XXXX or
 * YYYYMMDD-XXXX, also with + or a co-ordination day). The app never stores
 * one (spec 10); the database refuses the same pattern.
 */
const PERSONNUMMER =
	/(^|[^0-9])((19|20)?[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01]|[6-8][0-9]|9[01])[-+][0-9]{4})([^0-9]|$)/;

export function hasPersonnummer(value: string): boolean {
	return PERSONNUMMER.test(value);
}

/**
 * The housing reference as one text. Current housing was a field of its own;
 * what is still there and not already part of the reference goes first.
 */
export function housingReference(
	currentHousing: string | null | undefined,
	referenceInfo: string | null | undefined
): string {
	const housing = currentHousing?.trim() ?? '';
	const reference = referenceInfo?.trim() ?? '';
	if (!housing || reference.includes(housing)) return reference;
	return reference ? `${housing}\n${reference}` : housing;
}

export type FinanceField = keyof FinanceFields;
export type FinanceProblem = 'invalid' | 'too_long' | 'personnummer';
export type FinanceErrors = Partial<Record<FinanceField, FinanceProblem>>;
export type ParsedFinance =
	| { ok: true; value: Required<Omit<FinanceFields, keyof FormFields>> & FormFields }
	| { ok: false; errors: FinanceErrors };

/** Whole kronor, as people type them ("32 000", "32.000 kr"). Empty gives null. */
function amount(raw: string, max: number): number | null | undefined {
	if (isBlank(raw)) return null;
	const value = wholeNumber(raw, 'money');
	return value !== null && value <= max ? value : undefined;
}

function isDate(raw: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`));
}

/** Reads and checks one member's finance form. Empty fields are stored as null. */
export function parseFinanceForm(form: FormData): ParsedFinance {
	const errors: FinanceErrors = {};

	const free = (
		name: Extract<FinanceField, keyof typeof FINANCE_LIMITS>,
		value: string = text(form, name)
	): string | null => {
		if (value.length > FINANCE_LIMITS[name]) errors[name] = 'too_long';
		else if (hasPersonnummer(value)) errors[name] = 'personnummer';
		return value === '' ? null : value;
	};

	const employer = free('employer');
	const position = free('position');
	// A page opened before the two fields became one still sends both.
	const reference_info = free(
		'reference_info',
		housingReference(text(form, 'current_housing'), text(form, 'reference_info'))
	);
	const pets = free('pets');
	// A page opened before these fields existed does not send them: it must not clear them.
	const formFields: FormFields = {};
	for (const name of FORM_FIELDS) if (form.has(name)) formFields[name] = free(name);

	const rawType = text(form, 'employment_type');
	const employment_type = rawType === '' ? null : (rawType as EmploymentType);
	if (employment_type !== null && !EMPLOYMENT_TYPES.includes(employment_type)) {
		errors.employment_type = 'invalid';
	}

	const rawStart = text(form, 'employment_start');
	const employment_start = rawStart === '' ? null : rawStart;
	if (employment_start !== null && !isDate(employment_start)) errors.employment_start = 'invalid';

	const monthly_income = amount(text(form, 'monthly_income'), FINANCE_LIMITS.monthly_income);
	if (monthly_income === undefined) errors.monthly_income = 'invalid';
	const savings = amount(text(form, 'savings'), FINANCE_LIMITS.savings);
	if (savings === undefined) errors.savings = 'invalid';

	const rawSmoking = text(form, 'smoking');
	const smoking = rawSmoking === 'yes' ? true : rawSmoking === 'no' ? false : null;

	if (Object.keys(errors).length > 0) return { ok: false, errors };

	return {
		ok: true,
		value: {
			employer,
			position,
			employment_type,
			employment_start,
			monthly_income: monthly_income ?? null,
			savings: savings ?? null,
			// No longer used: its text is part of the reference now.
			current_housing: null,
			reference_info,
			pets,
			smoking,
			...formFields
		}
	};
}

export type ParsedIntro =
	{ ok: true; value: string | null } | { ok: false; problem: 'too_long' | 'personnummer' };

export function parseIntroForm(form: FormData): ParsedIntro {
	const value = text(form, 'summary_intro');
	if (value.length > FINANCE_LIMITS.summary_intro) return { ok: false, problem: 'too_long' };
	if (hasPersonnummer(value)) return { ok: false, problem: 'personnummer' };
	return { ok: true, value: value === '' ? null : value };
}

// --- Summary options -------------------------------------------------------

/** The field groups in the order they are offered; savings are a separate choice. */
export const SUMMARY_FIELDS = [
	'names',
	'photo',
	'contact',
	'household_size',
	'move_in',
	'intro',
	'employment',
	'income',
	'ratio',
	'guarantor',
	'references',
	'pets_smoking',
	'documents'
] as const satisfies readonly SummaryField[];

/** The groups about money; the others are about the household. Savings are chosen beside these. */
const MONEY_FIELDS: readonly SummaryField[] = ['income', 'ratio', 'guarantor'];

/** The same groups in the two parts they are chosen in, here and for an AI draft. */
export const SUMMARY_FIELD_PARTS = {
	about: SUMMARY_FIELDS.filter((field) => !MONEY_FIELDS.includes(field)),
	money: SUMMARY_FIELDS.filter((field) => MONEY_FIELDS.includes(field))
};

/** Current housing was a group of its own; it is part of the housing reference now. */
function offered(chosen: readonly string[]): SummaryField[] {
	return SUMMARY_FIELDS.filter(
		(field) => chosen.includes(field) || (field === 'references' && chosen.includes('housing'))
	);
}

/**
 * The groups without the guarantor when the household has none: it is offered
 * only to those who have said so, and a choice made earlier then says nothing.
 */
export function withGuarantor<Field extends SummaryField>(
	fields: readonly Field[],
	hasGuarantor: boolean | undefined
): Field[] {
	return fields.filter((field) => field !== 'guarantor' || hasGuarantor);
}

/**
 * The groups an AI draft may use: contact details and photos never go to the
 * provider (spec 10), and the guarantor is said in the summary only.
 */
export const AI_SUMMARY_FIELDS = SUMMARY_FIELDS.filter(
	(field) => field !== 'contact' && field !== 'photo' && field !== 'guarantor'
);

export type SavingsMode = 'none' | 'range' | 'exact';

export type SummaryOptions = {
	fields: SummaryField[];
	savings: SavingsMode;
	rent: number | null;
	language: Language;
};

/** What a new summary includes before the household changes anything. */
export const DEFAULT_SUMMARY_FIELDS: SummaryField[] = [
	'names',
	// Says nothing until a member adds one, which is done for landlords only.
	'photo',
	'household_size',
	'move_in',
	'intro',
	'employment',
	'income',
	'ratio'
];

/** The household's saved default options (spec 7.5), as stored on `household`. */
export type SummaryPreset = {
	summary_fields: SummaryField[] | null;
	summary_language: Language | null;
};

/** The savings choice a stored field list encodes. */
export function savingsMode(fields: readonly SummaryField[]): SavingsMode {
	if (fields.includes('savings')) return 'exact';
	if (fields.includes('savings_range')) return 'range';
	return 'none';
}

/**
 * The options a summary starts from: the household's saved defaults, or the
 * built-in ones (without savings) until it has saved any.
 */
export function presetOptions(preset: SummaryPreset, fallbackLanguage: Language): SummaryOptions {
	const language = preset.summary_language ?? fallbackLanguage;
	if (!preset.summary_fields || preset.summary_fields.length === 0) {
		return {
			fields: summaryFields(DEFAULT_SUMMARY_FIELDS, 'none'),
			savings: 'none',
			rent: null,
			language
		};
	}
	const savings = savingsMode(preset.summary_fields);
	const known = offered(preset.summary_fields);
	return { fields: summaryFields(known, savings), savings, rent: null, language };
}

export const LINK_DAYS = { default: 7, min: 1, max: 90 } as const;
/** A link made anew where the message is written: long enough not to end before it is read. */
export const RENEWED_LINK_DAYS = 30;

/**
 * Reads the summary options from the query string or a form. With no `set`
 * marker (a first visit, or the one-tap PDF), the household's saved defaults
 * apply, or the built-in ones without a preset; a rent and a language in the
 * query still count. Unknown values are dropped.
 */
export function parseSummaryOptions(
	params: URLSearchParams | FormData,
	fallbackLanguage: Language,
	preset: SummaryPreset = { summary_fields: null, summary_language: null }
): SummaryOptions {
	const values = (name: string) =>
		params.getAll(name).filter((v): v is string => typeof v === 'string');
	const one = (name: string) => values(name)[0]?.trim() ?? '';

	const rentValue = amount(one('rent'), 1_000_000);
	const rent = rentValue && rentValue > 0 ? rentValue : null;

	const rawLanguage = one('lang');
	const asked: Language | null = rawLanguage === 'sv' || rawLanguage === 'en' ? rawLanguage : null;

	if (!params.has('set')) {
		const start = presetOptions(preset, fallbackLanguage);
		return { ...start, rent, language: asked ?? start.language };
	}

	const chosen = offered(values('f'));
	const rawSavings = one('savings');
	const savings: SavingsMode =
		rawSavings === 'exact' || rawSavings === 'range' ? rawSavings : 'none';

	return {
		fields: summaryFields(chosen, savings),
		savings,
		rent,
		language: asked ?? fallbackLanguage
	};
}

/** The field list stored on a link and sent to the database. */
export function summaryFields(
	fields: readonly SummaryField[],
	savings: SavingsMode
): SummaryField[] {
	const base = fields.filter((field) => field !== 'savings' && field !== 'savings_range');
	if (savings === 'exact') return [...base, 'savings'];
	if (savings === 'range') return [...base, 'savings_range'];
	return base;
}

/** The options as a query string, for the preview, the PDF link and the share form. */
export function summaryQuery(options: SummaryOptions): string {
	const query = new URLSearchParams({ set: '1' });
	for (const field of options.fields) {
		if (field !== 'savings' && field !== 'savings_range') query.append('f', field);
	}
	query.set('savings', options.savings);
	if (options.rent !== null) query.set('rent', String(options.rent));
	query.set('lang', options.language);
	return query.toString();
}

/** How many parts a landlord sees: the rent beside the income only counts once a rent is given. */
export function shownParts({ fields, rent }: Pick<SummaryOptions, 'fields' | 'rent'>): number {
	return fields.filter((field) => field !== 'ratio' || rent !== null).length;
}

/** Days a new link lasts; out-of-range or missing values give null. */
export function parseLinkDays(raw: string): number | null {
	if (!/^\d{1,3}$/.test(raw.trim())) return null;
	const days = Number(raw);
	return days >= LINK_DAYS.min && days <= LINK_DAYS.max ? days : null;
}

/** Whether a link still works, and if not, why. */
export function linkState(
	link: { expires_at: string; revoked_at: string | null },
	now: Date = new Date()
): 'active' | 'expired' | 'revoked' {
	if (link.revoked_at) return 'revoked';
	return new Date(link.expires_at) > now ? 'active' : 'expired';
}
