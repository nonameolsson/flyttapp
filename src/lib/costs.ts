import { formText } from '#lib/form.ts';
import type { Household, Listing, ListingType } from '#lib/supabase/database.types.ts';

/**
 * What a home really costs each month (spec 7.2), and whether the household's
 * income meets the landlord's usual rule (spec 7.5).
 *
 * The monthly total is the rent, plus fees the listing states, plus estimates
 * for what the rent usually leaves out: household electricity and heating
 * (per m²), water and internet (per month), and other costs the household adds
 * to every home. The listing text decides what is included where it says so
 * ("värme och vatten ingår", "el tillkommer"); otherwise the usual Swedish
 * pattern for the type of home is assumed. Pure, so the feed and the listing
 * page compute it on read.
 *
 * Commute costs wait for places and travel distances (spec 7.8).
 */

export const COST_ITEMS = ['electricity', 'heating', 'water', 'internet'] as const;
export type CostItem = (typeof COST_ITEMS)[number];

/** Per item: true when the text says it is included, false when it says it is not. */
export type Included = Record<CostItem, boolean | null>;

export type CostSettings = {
	electricityPerM2: number;
	heatingPerM2: number;
	waterMonth: number;
	internetMonth: number;
	otherMonth: number;
	incomeMultiple: number;
	/** Deposit in monthly rents when the listing does not say. */
	depositMonths: number;
	/** One-time estimates, SEK. */
	movingHelp: number;
	moveInOther: number;
};

export const DEFAULT_COSTS: CostSettings = {
	electricityPerM2: 7,
	heatingPerM2: 10,
	waterMonth: 200,
	internetMonth: 350,
	otherMonth: 0,
	incomeMultiple: 3,
	depositMonths: 0,
	movingHelp: 5000,
	moveInOther: 0
};

type CostColumns = Pick<
	Household,
	| 'cost_electricity_per_m2'
	| 'cost_heating_per_m2'
	| 'cost_water_month'
	| 'cost_internet_month'
	| 'cost_other_month'
	| 'income_multiple'
	| 'move_in_deposit_months'
	| 'move_in_moving_help'
	| 'move_in_other'
>;

function numberOr(value: unknown, fallback: number): number {
	const n = typeof value === 'string' ? Number(value) : value;
	return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

/** The household's settings; the defaults stand in for columns not there yet. */
export function costSettings(household: Partial<CostColumns>): CostSettings {
	return {
		electricityPerM2: numberOr(household.cost_electricity_per_m2, DEFAULT_COSTS.electricityPerM2),
		heatingPerM2: numberOr(household.cost_heating_per_m2, DEFAULT_COSTS.heatingPerM2),
		waterMonth: numberOr(household.cost_water_month, DEFAULT_COSTS.waterMonth),
		internetMonth: numberOr(household.cost_internet_month, DEFAULT_COSTS.internetMonth),
		otherMonth: numberOr(household.cost_other_month, DEFAULT_COSTS.otherMonth),
		incomeMultiple: numberOr(household.income_multiple, DEFAULT_COSTS.incomeMultiple),
		depositMonths: numberOr(household.move_in_deposit_months, DEFAULT_COSTS.depositMonths),
		movingHelp: numberOr(household.move_in_moving_help, DEFAULT_COSTS.movingHelp),
		moveInOther: numberOr(household.move_in_other, DEFAULT_COSTS.moveInOther)
	};
}

// --- What the listing text says is included ---

const NOT_LETTER_BEFORE = '(?<!\\p{L})';
const NOT_LETTER_AFTER = '(?!\\p{L})';

const ITEM_WORDS: Record<CostItem, string> = {
	electricity: 'hushålls-?el|hushållsel|elen|el|elförbrukning|elkostnad\\p{L}*|electricity',
	heating: 'värme|värmen|uppvärmning\\p{L}*|fjärrvärme|heating',
	water: 'vatten|vattnet|varmvatten|kallvatten|water',
	internet: 'internet\\p{L}*|bredband\\p{L}*|wi-?fi|fiber\\p{L}*|broadband'
};

const ITEM_PATTERNS = Object.fromEntries(
	COST_ITEMS.map((item) => [
		item,
		new RegExp(`${NOT_LETTER_BEFORE}(?:${ITEM_WORDS[item]})${NOT_LETTER_AFTER}`, 'gu')
	])
) as Record<CostItem, RegExp>;

/**
 * Words that say whether a cost is included. A trailing word ("värme ingår",
 * "el tillkommer") speaks of what comes before it; a leading word ("inkl.
 * värme", "exkl. el") of what comes after it. Earlier alternatives win where
 * they start at the same place ("ingår ej" before "ingår").
 */
const TRAILING: [string, boolean][] = [
	['ingår\\s+(?:ej|inte)', false],
	['(?:ej|inte)\\s+ingår', false],
	['(?:ej|inte)\\s+inkluderad\\p{L}*', false],
	['tillkommer', false],
	['betalas\\s+separat', false],
	['not\\s+included', false],
	['ingår', true],
	['included', true]
];
const LEADING: [string, boolean][] = [
	['exkl\\p{L}*', false],
	['excluding', false],
	['står\\s+(?:hyresgästen|ni|du)\\s+(?:själv\\s+)?för', false],
	['inkl\\p{L}*', true],
	['including', true]
];

function keywordPattern(words: [string, boolean][]): RegExp {
	return new RegExp(words.map(([word]) => `${NOT_LETTER_BEFORE}(?:${word})`).join('|'), 'gu');
}
const TRAILING_PATTERN = keywordPattern(TRAILING);
const LEADING_PATTERN = keywordPattern(LEADING);

function isIncluded(words: [string, boolean][], match: string): boolean {
	return words.find(([word]) => new RegExp(`^(?:${word})$`, 'u').test(match))?.[1] ?? true;
}

/** Phrases that on their own say the tenant pays for electricity. */
const OWN_ELECTRICITY = /eget\s+elavtal|egen\s+elmätare|tecknar\s+(?:eget\s+)?elavtal/u;

/** How far, in characters, a keyword may be from the item it is about. */
const TRAILING_WINDOW = 60;
const LEADING_WINDOW = 40;

type Keyword = { at: number; end: number; included: boolean };

function keywords(sentence: string, pattern: RegExp, words: [string, boolean][]): Keyword[] {
	return [...sentence.matchAll(pattern)].map((match) => ({
		at: match.index,
		end: match.index + match[0].length,
		included: isIncluded(words, match[0])
	}));
}

/**
 * What the text says about each cost item: "värme, vatten och el ingår",
 * "el tillkommer", "inkl. bredband", "exkl. el". The nearest keyword in the
 * same sentence that speaks of the item decides.
 */
export function detectIncluded(text: string | null | undefined): Included {
	const result: Included = { electricity: null, heating: null, water: null, internet: null };
	if (!text) return result;

	// Sentences end at a full stop followed by a capital, so "inkl. el" stays whole.
	for (const raw of text.split(/(?<=[.!?])\s+(?=\p{Lu})|[\n;]+/u)) {
		const sentence = raw.toLowerCase().replace(/\s+/g, ' ');
		if (result.electricity === null && OWN_ELECTRICITY.test(sentence)) result.electricity = false;
		const trailing = keywords(sentence, TRAILING_PATTERN, TRAILING);
		const leading = keywords(sentence, LEADING_PATTERN, LEADING);
		if (trailing.length === 0 && leading.length === 0) continue;

		for (const item of COST_ITEMS) {
			if (result[item] !== null) continue;
			for (const match of sentence.matchAll(ITEM_PATTERNS[item])) {
				const end = match.index + match[0].length;
				const after = trailing.find((k) => k.at >= end && k.at - end <= TRAILING_WINDOW);
				const before = leading.findLast(
					(k) => k.end <= match.index && match.index - k.end <= LEADING_WINDOW
				);
				const keyword =
					after && before
						? after.at - end <= match.index - before.end
							? after
							: before
						: (after ?? before);
				if (keyword) {
					result[item] = keyword.included;
					break;
				}
			}
		}
	}
	return result;
}

/**
 * What the rent usually covers when the listing does not say: in a Swedish
 * rental flat (or room) heating and water are part of the rent, while
 * electricity and internet are the tenant's own. A house usually covers none.
 */
export function assumedIncluded(type: ListingType): Record<CostItem, boolean> {
	const house = type === 'house';
	return { electricity: false, heating: !house, water: !house, internet: false };
}

// --- The monthly total ---

export type CostBasis =
	/** The listing says it is included. */
	| 'included'
	/** The rent usually covers it. */
	| 'assumed_included'
	/** Estimated from the household's settings. */
	| 'estimate'
	/** An amount the listing states. */
	| 'stated'
	/** Cannot be estimated without the size. */
	| 'unknown';

export type CostLine = {
	item: CostItem | 'fees' | 'other';
	/** SEK per month; 0 when included, null when unknown. */
	amount: number | null;
	basis: CostBasis;
};

export type MonthlyCost = {
	rent: number;
	lines: CostLine[];
	/** Rent plus every known line, in SEK per month. */
	total: number;
	/** Some cost could not be estimated (the size is missing), so the total is low. */
	incomplete: boolean;
};

export type CostListing = Pick<Listing, 'rent_sek' | 'utilities_sek' | 'size_m2' | 'type'> & {
	/** What the text says is included; read ahead of time to keep the feed small. */
	included: Included;
};

/** The listing's estimated monthly cost, or null when its rent is unknown. */
export function monthlyCost(listing: CostListing, settings: CostSettings): MonthlyCost | null {
	if (listing.rent_sek === null) return null;
	const assumed = assumedIncluded(listing.type);
	const size = listing.size_m2;

	const estimates: Record<CostItem, number | null> = {
		electricity: size === null ? null : Math.round(size * settings.electricityPerM2),
		heating: size === null ? null : Math.round(size * settings.heatingPerM2),
		water: settings.waterMonth,
		internet: settings.internetMonth
	};

	const lines: CostLine[] = [];
	if (listing.utilities_sek !== null && listing.utilities_sek > 0) {
		lines.push({ item: 'fees', amount: listing.utilities_sek, basis: 'stated' });
	}
	for (const item of COST_ITEMS) {
		const said = listing.included[item];
		if (said === true) lines.push({ item, amount: 0, basis: 'included' });
		else if (said === null && assumed[item]) {
			lines.push({ item, amount: 0, basis: 'assumed_included' });
		} else if (estimates[item] === null) lines.push({ item, amount: null, basis: 'unknown' });
		else lines.push({ item, amount: estimates[item], basis: 'estimate' });
	}
	if (settings.otherMonth > 0) {
		lines.push({ item: 'other', amount: settings.otherMonth, basis: 'estimate' });
	}

	return {
		rent: listing.rent_sek,
		lines,
		total: listing.rent_sek + lines.reduce((sum, line) => sum + (line.amount ?? 0), 0),
		incomplete: lines.some((line) => line.basis === 'unknown')
	};
}

// --- Moving in ---

/** What the listing text says about a deposit. */
export type Deposit =
	{ kind: 'none' } | { kind: 'months'; months: number } | { kind: 'amount'; amount: number };

const DEPOSIT_WORD = '(?:depositionen|depositionsavgift\\p{L}*|deposition|deposit)';

const NUMBER_WORDS: Record<string, number> = {
	en: 1,
	ett: 1,
	one: 1,
	två: 2,
	two: 2,
	tre: 3,
	three: 3,
	fyra: 4,
	four: 4
};

const COUNT = `(\\d+(?:[.,]\\d)?|${Object.keys(NUMBER_WORDS).join('|')})`;
/** "3 månadshyror", "två hyror", "2 months' rent", "1 månad". */
const MONTHS = `${NOT_LETTER_BEFORE}${COUNT}\\s*(?:st\\.?\\s*)?(?:månadshyr\\p{L}*|hyr(?:a|or)|månad(?:er)?|months?)${NOT_LETTER_AFTER}`;
/** "15 000 kr", "15.000:-", "SEK 15,000", "12000". */
const AMOUNT = `(?:sek\\s*)?(\\d{1,3}(?:[ .,\\u00a0]\\d{3})+|\\d{3,7})(?!\\s*(?:m²|m2|kvm|%))`;

const NO_DEPOSIT = new RegExp(
	`${NOT_LETTER_BEFORE}(?:ingen|utan|no|without)\\s+${DEPOSIT_WORD}|${DEPOSIT_WORD}\\p{L}*\\s*(?::\\s*)?(?:nej|ingen|krävs\\s+(?:ej|inte)|0\\s*kr)${NOT_LETTER_AFTER}`,
	'u'
);
const DEPOSIT_AFTER = new RegExp(`${NOT_LETTER_BEFORE}${DEPOSIT_WORD}${NOT_LETTER_AFTER}`, 'gu');
const MONTHS_PATTERN = new RegExp(MONTHS, 'u');
const AMOUNT_PATTERN = new RegExp(`${NOT_LETTER_BEFORE}${AMOUNT}`, 'u');
/** "3 månadshyror i deposition", "two months' rent as deposit". */
const MONTHS_BEFORE = new RegExp(
	`${MONTHS}\\s*(?:'s\\s+rent\\s+)?(?:i|som|as|in)\\s+(?:a\\s+)?${DEPOSIT_WORD}`,
	'u'
);

/** How far after the word "deposition" its amount may stand, in characters. */
const DEPOSIT_WINDOW = 40;

function count(word: string): number {
	return NUMBER_WORDS[word] ?? Number(word.replace(',', '.'));
}

/**
 * What the text says about a deposit: "ingen deposition", "deposition 2
 * månadshyror", "deposition: 15 000 kr", "3 månadshyror i deposition";
 * null when it says nothing the app can read.
 */
export function detectDeposit(text: string | null | undefined): Deposit | null {
	if (!text) return null;
	const lower = text.toLowerCase().replace(/\s+/g, ' ');
	if (NO_DEPOSIT.test(lower)) return { kind: 'none' };

	const before = lower.match(MONTHS_BEFORE);
	if (before) return { kind: 'months', months: count(before[1]) };

	for (const match of lower.matchAll(DEPOSIT_AFTER)) {
		const after = lower.slice(match.index + match[0].length).slice(0, DEPOSIT_WINDOW);
		const months = after.match(MONTHS_PATTERN);
		const amount = after.match(AMOUNT_PATTERN);
		if (months && (!amount || months.index! <= amount.index!)) {
			const n = count(months[1]);
			if (n > 0 && n <= 12) return { kind: 'months', months: n };
		}
		if (amount) {
			const n = Number(amount[1].replace(/[ .,\u00a0]/g, ''));
			if (n > 0) return { kind: 'amount', amount: n };
		}
	}
	return null;
}

export type MoveInBasis =
	/** The first rent plus the fees the listing states. */
	| 'first_rent'
	/** The listing states the deposit (an amount or a number of rents). */
	| 'stated'
	/** The listing says there is no deposit. */
	| 'none'
	/** The household's usual number of rents, or one of its estimates. */
	| 'estimate'
	/** The listing does not say, and the household assumes none. */
	| 'not_stated';

export type MoveInLine = {
	item: 'first_rent' | 'deposit' | 'moving_help' | 'other';
	amount: number;
	basis: MoveInBasis;
	/** For a deposit counted in rents. */
	months?: number;
};

export type MoveInCost = {
	lines: MoveInLine[];
	/** Everything paid before or when moving in, in SEK. */
	total: number;
	/** The part that comes back when moving out. */
	refundable: number;
};

export type MoveInListing = Pick<Listing, 'rent_sek' | 'utilities_sek'> & {
	/** What the text says about a deposit; read ahead of time like `included`. */
	deposit: Deposit | null;
};

/**
 * What moving into the home costs once (spec 7.5): the first month's rent
 * with the fees the listing states, the deposit, moving help and other
 * one-time costs. Null when the rent is unknown.
 */
export function moveInCost(listing: MoveInListing, settings: CostSettings): MoveInCost | null {
	const rent = listing.rent_sek;
	if (rent === null) return null;
	const fees =
		listing.utilities_sek !== null && listing.utilities_sek > 0 ? listing.utilities_sek : 0;

	const lines: MoveInLine[] = [{ item: 'first_rent', amount: rent + fees, basis: 'first_rent' }];

	const said = listing.deposit;
	if (said?.kind === 'amount') {
		lines.push({ item: 'deposit', amount: said.amount, basis: 'stated' });
	} else if (said?.kind === 'months') {
		const amount = Math.round(said.months * rent);
		lines.push({ item: 'deposit', amount, basis: 'stated', months: said.months });
	} else if (said?.kind === 'none') {
		lines.push({ item: 'deposit', amount: 0, basis: 'none' });
	} else if (settings.depositMonths > 0) {
		const amount = Math.round(settings.depositMonths * rent);
		lines.push({ item: 'deposit', amount, basis: 'estimate', months: settings.depositMonths });
	} else {
		lines.push({ item: 'deposit', amount: 0, basis: 'not_stated' });
	}

	if (settings.movingHelp > 0) {
		lines.push({ item: 'moving_help', amount: settings.movingHelp, basis: 'estimate' });
	}
	if (settings.moveInOther > 0) {
		lines.push({ item: 'other', amount: settings.moveInOther, basis: 'estimate' });
	}

	return {
		lines,
		total: lines.reduce((sum, line) => sum + line.amount, 0),
		refundable: lines.find((line) => line.item === 'deposit')?.amount ?? 0
	};
}

// --- Rent to income ---

export type RentCheck = 'within' | 'close' | 'over';

/** A rent up to this much over the limit counts as close. */
const CLOSE_MARGIN = 0.1;

/**
 * The highest rent the combined monthly income (before tax) meets under the
 * landlord's rule, or null without an income. Only this limit leaves the
 * server, never the income itself.
 */
export function rentLimit(incomes: (number | null)[], multiple: number): number | null {
	const known = incomes.filter((income): income is number => income !== null && income > 0);
	if (known.length === 0 || multiple <= 0) return null;
	return Math.floor(known.reduce((sum, income) => sum + income, 0) / multiple);
}

/** Whether a rent is within the rule, close to it, or above it; null when either is unknown. */
export function rentCheck(rent: number | null, limit: number | null): RentCheck | null {
	if (rent === null || limit === null) return null;
	if (rent <= limit) return 'within';
	if (rent <= limit * (1 + CLOSE_MARGIN)) return 'close';
	return 'over';
}

// --- The household's settings form ---

export const COST_FIELDS = {
	cost_electricity_per_m2: { min: 0, max: 1000, decimals: true },
	cost_heating_per_m2: { min: 0, max: 1000, decimals: true },
	cost_water_month: { min: 0, max: 100000, decimals: false },
	cost_internet_month: { min: 0, max: 100000, decimals: false },
	cost_other_month: { min: 0, max: 100000, decimals: false },
	income_multiple: { min: 1, max: 10, decimals: true },
	move_in_deposit_months: { min: 0, max: 12, decimals: true },
	move_in_moving_help: { min: 0, max: 1000000, decimals: false },
	move_in_other: { min: 0, max: 1000000, decimals: false }
} as const;

export type CostField = keyof typeof COST_FIELDS;
export type CostValues = Record<CostField, number>;
export type ParsedCosts =
	{ ok: true; value: CostValues } | { ok: false; errors: Partial<Record<CostField, true>> };

/** Reads the cost form. Decimals take a comma or a point; one decimal is kept. */
export function parseCostForm(form: FormData): ParsedCosts {
	const value = {} as CostValues;
	const errors: Partial<Record<CostField, true>> = {};
	for (const [field, rule] of Object.entries(COST_FIELDS) as [
		CostField,
		(typeof COST_FIELDS)[CostField]
	][]) {
		const raw = formText(form, field).replace(/\s/g, '').replace(',', '.');
		const pattern = rule.decimals ? /^\d+(?:\.\d+)?$/ : /^\d+$/;
		const n = Number(raw);
		if (!pattern.test(raw) || n < rule.min || n > rule.max) errors[field] = true;
		else value[field] = rule.decimals ? Math.round(n * 10) / 10 : n;
	}
	return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}
