/**
 * Numbers as people type them (spec 7.2, 7.5): "11 000", "11.000", "11000 kr",
 * "35000:-", "10 km", "10%". What is read is a plain number; each form keeps
 * its own limits. Null when the text is not one clear number.
 */
export type TypedUnit = 'money' | 'km' | 'percent' | 'rooms' | 'none';

/** What may stand after the figure, written without spaces. */
const UNITS: Record<TypedUnit, RegExp | null> = {
	money: /(?::-|,-|(?:kr|kronor|sek)(?:[/.](?:mån|månad|month|m))?\.?)$/i,
	km: /km$/i,
	percent: /(?:%|procent|percent)$/i,
	rooms: /(?:rum|rooms?|rok)$/i,
	none: null
};

/** The text without spaces (also the narrow and fixed ones) and its unit. */
function bare(raw: string, unit: TypedUnit): string {
	const text = raw.replace(/\s/g, '');
	const after = UNITS[unit];
	return after ? text.replace(after, '') : text;
}

/** Whether nothing was typed. */
export function isBlank(raw: string): boolean {
	return raw.trim() === '';
}

/**
 * A whole number. For money a dot or comma before three digits separates
 * thousands ("11.000", "1,250,000"): kronor have no decimals here.
 */
export function wholeNumber(raw: string, unit: TypedUnit = 'none'): number | null {
	let text = bare(raw, unit);
	if (unit === 'money' && /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(text)) {
		text = text.replace(/[.,]/g, '');
	}
	return /^\d+$/.test(text) ? Number(text) : null;
}

/** A number that may have decimals, after a comma or a dot. */
export function decimalNumber(raw: string, unit: TypedUnit = 'none'): number | null {
	const text = bare(raw, unit).replace(',', '.');
	return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
}
