import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';

/**
 * A member's contact details for the landlord summary (spec 7.5): the phone
 * number's check and how it is written.
 */

export type PhoneProblem = 'invalid' | 'personnummer';

/** An empty field gives a null number. */
export type ParsedPhone = { ok: true; value: string | null } | { ok: false; problem: PhoneProblem };

/** Swedish mobile numbers, national or with +46. */
const MOBILE = /^(07|\+467)[02369][0-9]{7}$/;
/** What the database accepts: a Swedish number with its 0, or + and a country code. */
const STORED = /^(0[1-9][0-9]{5,8}|\+[1-9][0-9]{6,14})$/;

/**
 * Reads a phone number as people write it and stores it compact: digits only,
 * with a leading + for a number with a country code. `070123-4567` looks like a
 * personal identity number, so a number written like one is accepted only when
 * it is a Swedish mobile number.
 */
export function parsePhone(raw: string): ParsedPhone {
	const typed = raw.trim();
	if (typed === '') return { ok: true, value: null };
	const invalid = { ok: false, problem: 'invalid' } as const;
	if (!/^\+?[0-9\s()-]+$/.test(typed)) return invalid;

	// "+46 (0)70" and "0046 070": the 0 is dropped after the country code.
	const compact = typed
		.replace(/[\s()-]/g, '')
		.replace(/^00/, '+')
		.replace(/^\+460/, '+46');

	const written = typed
		.replace(/^\+/, '')
		.replace(/[\s()]/g, '')
		.replace(/-+/g, '-');
	if (!MOBILE.test(compact) && hasPersonnummer(written)) {
		return { ok: false, problem: 'personnummer' };
	}
	if (!STORED.test(compact)) return invalid;
	if (compact.startsWith('+46') && !/^\+46[1-9][0-9]{6,8}$/.test(compact)) return invalid;
	return { ok: true, value: compact };
}

/** Area codes of three digits; Stockholm has two, and the rest four. */
const AREA_OF_THREE = /^0(10|11|13|16|18|19|20|21|23|26|31|33|35|36|40|42|44|46|54|60|63|77|90)/;

/** A Swedish landline number with its area code apart: "08-123 456 78", "0414-123 45". */
function formatLandline(stored: string): string {
	const code = stored.startsWith('08') ? 2 : AREA_OF_THREE.test(stored) ? 3 : 4;
	const rest = stored.slice(code);
	const groups =
		rest.length === 8
			? [3, 3, 2]
			: rest.length === 7
				? [3, 2, 2]
				: rest.length === 6
					? [2, 2, 2]
					: rest.length === 5
						? [3, 2]
						: null;
	if (!groups) return stored;
	let at = 0;
	return `${stored.slice(0, code)}-${groups.map((size) => rest.slice(at, (at += size))).join(' ')}`;
}

/** A stored number as it is shown, in groups; numbers from abroad as they are. */
export function formatPhone(stored: string): string {
	const national = /^(07[0-9])([0-9]{3})([0-9]{2})([0-9]{2})$/.exec(stored);
	if (national) return `${national[1]}-${national[2]} ${national[3]} ${national[4]}`;
	const abroad = /^\+46(7[0-9])([0-9]{3})([0-9]{2})([0-9]{2})$/.exec(stored);
	if (abroad) return `+46 ${abroad.slice(1).join(' ')}`;
	return stored.startsWith('0') ? formatLandline(stored) : stored;
}

export type ParsedContact =
	| { ok: true; value: { phone: string | null; share_email: boolean } }
	| { ok: false; problem: PhoneProblem; share_email: boolean };

/** A wrong number still gives the email choice, which is saved on its own. */
export function parseContactForm(form: FormData): ParsedContact {
	const phone = parsePhone(formText(form, 'phone'));
	const share_email = form.get('share_email') === 'on';
	if (!phone.ok) return { ...phone, share_email };
	return { ok: true, value: { phone: phone.value, share_email } };
}

export const HOUSEHOLD_LIMITS = {
	adults: { min: 1, max: 20 },
	children: { min: 0, max: 20 }
} as const;

export type HouseholdCount = keyof typeof HOUSEHOLD_LIMITS;

export type ParsedHouseholdSize =
	| { ok: true; value: { adults: number | null; children: number } }
	| { ok: false; wrong: HouseholdCount[] };

/**
 * How many will live in the home. Adults equal to the number of members (or
 * left empty) are stored as null, so they keep following the members.
 */
export function parseHouseholdSizeForm(form: FormData, members: number): ParsedHouseholdSize {
	const count = (name: HouseholdCount, empty: number) => {
		const raw = formText(form, name);
		if (raw === '') return empty;
		if (!/^[0-9]{1,2}$/.test(raw)) return null;
		const value = Number(raw);
		const { min, max } = HOUSEHOLD_LIMITS[name];
		return value >= min && value <= max ? value : null;
	};
	const adults = count('adults', members);
	const children = count('children', 0);
	if (adults === null || children === null) {
		const wrong: HouseholdCount[] = [];
		if (adults === null) wrong.push('adults');
		if (children === null) wrong.push('children');
		return { ok: false, wrong };
	}
	return { ok: true, value: { adults: adults === members ? null : adults, children } };
}
