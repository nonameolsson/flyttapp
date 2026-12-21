/**
 * Reads facts out of free listing text (Swedish, sometimes English). Used by
 * the source adapters for details their data lacks, by manual entry when a
 * Facebook post or other text is pasted, and by scoring for the condition of
 * the home (spec 6, "newness").
 */

export type Condition = 'good' | 'poor';

/** Phrases that describe a home in good, new or newly renovated condition. */
const GOOD_CONDITION = [
	/nyrenover/,
	/nyproduktion/,
	/nybygg/,
	/nybyggd/,
	/totalrenover/,
	/helrenover/,
	/renoverad[e]? (?:20\d\d|i år|förra året)/,
	/nytt kök/,
	/nya? badrum/,
	/nyskick/,
	/nyligen renover/,
	/newly (?:renovated|built)/,
	/new build/
];

/** Phrases that describe a home that needs work. */
const POOR_CONDITION = [
	/renoveringsbehov/,
	/behov av renovering/,
	/behöver renoveras/,
	/renoveringsobjekt/,
	/sliten/,
	/slitet/,
	/originalskick/,
	/needs renovation/
];

function normalize(text: string): string {
	return text.toLowerCase().replace(/\s+/g, ' ');
}

/** 'good', 'poor' or null when the text says nothing either way (or both). */
export function detectCondition(text: string | null | undefined): Condition | null {
	if (!text) return null;
	const t = normalize(text);
	const good = GOOD_CONDITION.some((re) => re.test(t));
	const poor = POOR_CONDITION.some((re) => re.test(t));
	if (good === poor) return null;
	return good ? 'good' : 'poor';
}

/** True when the text mentions a balcony or patio, null when it does not say. */
export function mentionsBalcony(text: string | null | undefined): true | null {
	if (!text) return null;
	return /balkong|uteplats|altan|terrass|balcony|patio/.test(normalize(text)) ? true : null;
}

/** True when the text mentions a garden of the home's own, null when it does not say. */
export function mentionsGarden(text: string | null | undefined): true | null {
	if (!text) return null;
	const t = normalize(text);
	if (/ingen trädgård|utan trädgård|no garden/.test(t)) return null;
	return /trädgård|tomt|gräsmatta|garden/.test(t) ? true : null;
}

const CURRENT_YEAR_LIMIT = 2200;

function year(value: string | undefined): number | null {
	if (!value) return null;
	const n = Number(value);
	return n >= 1600 && n < CURRENT_YEAR_LIMIT ? n : null;
}

/** "byggt 1992", "uppförd 2003", "byggår: 1965". */
export function detectBuildYear(text: string | null | undefined): number | null {
	if (!text) return null;
	const match = normalize(text).match(
		/(?:byggd|byggt|byggår|byggnadsår|uppförd|uppfört|built(?: in)?)[:\s]+(?:år\s+)?(\d{4})/
	);
	return year(match?.[1]);
}

/** "renoverad 2021", "renoverades 2019". */
export function detectRenovationYear(text: string | null | undefined): number | null {
	if (!text) return null;
	const match = normalize(text).match(
		/renover(?:ad|at|ades|ing)[a-z]*[:\s]+(?:år\s+|i\s+)?(\d{4})/
	);
	return year(match?.[1]);
}

/** A whole number from Swedish formatting: "8 500", "8.500", "8500:-". */
function swedishInt(raw: string): number {
	return Number(raw.replace(/[\s.\u00a0]/g, ''));
}

/** A decimal from Swedish formatting: "2,5" or "2.5". */
function swedishDecimal(raw: string): number {
	return Number(raw.replace(',', '.'));
}

/** What could be read from pasted listing text; every field may be missing. */
export type PastedListing = {
	url: string | null;
	rent_sek: number | null;
	rooms: number | null;
	size_m2: number | null;
	balcony: true | null;
	garden: true | null;
	build_year: number | null;
	available_from: string | null;
	type: 'apartment' | 'house' | 'room' | null;
	furnished: true | null;
	description: string;
};

const MONTHS: Record<string, number> = {
	jan: 1,
	feb: 2,
	mar: 3,
	apr: 4,
	maj: 5,
	may: 5,
	jun: 6,
	jul: 7,
	aug: 8,
	sep: 9,
	okt: 10,
	oct: 10,
	nov: 11,
	dec: 12
};

function pad(n: number): string {
	return String(n).padStart(2, '0');
}

/** "från 1 mars", "tillträde 2027-02-01", "ledig från 1/3". `today` sets the year. */
export function detectAvailableFrom(text: string, today: Date): string | null {
	const t = normalize(text);
	const iso = t.match(
		/(?:från|tillträde|inflytt\w*|ledig\w*|available)[^\d]{0,20}(\d{4}-\d{2}-\d{2})/
	);
	if (iso) return iso[1];

	const named = t.match(
		/(?:från|tillträde|inflytt\w*|ledig\w*|available)[^\d]{0,20}(\d{1,2})(?:e|a)? (jan|feb|mar|apr|maj|may|jun|jul|aug|sep|okt|oct|nov|dec)[a-z]*(?: (\d{4}))?/
	);
	const numeric = t.match(
		/(?:från|tillträde|inflytt\w*|ledig\w*)[^\d]{0,20}(\d{1,2})\/(\d{1,2})(?:[ /-](\d{4}))?/
	);

	let day: number | null = null;
	let month: number | null = null;
	let yearValue: number | null = null;
	if (named) {
		day = Number(named[1]);
		month = MONTHS[named[2]];
		yearValue = named[3] ? Number(named[3]) : null;
	} else if (numeric) {
		day = Number(numeric[1]);
		month = Number(numeric[2]);
		yearValue = numeric[3] ? Number(numeric[3]) : null;
	}
	if (!day || !month || day > 31 || month > 12) return null;

	if (yearValue === null) {
		// Without a year, assume the next time that date comes round.
		yearValue = today.getUTCFullYear();
		const candidate = Date.UTC(yearValue, month - 1, day);
		const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
		if (candidate < startOfToday) yearValue += 1;
	}
	return `${yearValue}-${pad(month)}-${pad(day)}`;
}

const STREET = /(\p{Lu}[\p{L}-]*(?:\s+\p{Lu}[\p{L}-]*)*)\s+(\d{1,4}(?:\s?[A-Z]\b)?)/gu;
const STREET_ENDING =
	/(?:gatan|gata|vägen|väg|torget|torg|gränd|gränden|backe|backen|stigen|allé|allén|plan|platsen|plats|leden|stråket|esplanaden|promenaden|parken|ringen|tvärgatan)$/i;
// A street named without a number ("på Storgatan"): one word with a street ending.
const STREET_NAME =
	/\b(\p{Lu}[\p{L}-]*(?:gatan|vägen|torget|gränden|backen|stigen|allén|platsen|leden|stråket))\b/u;

/** The first street address in a text: "Gamla Torget 4B", "Kapellgatan 9". */
export function findAddress(text: string): string | null {
	for (const match of text.matchAll(STREET)) {
		const name = match[1].trim();
		if (STREET_ENDING.test(name)) return `${name} ${match[2].replace(/\s+/g, '')}`;
	}
	return null;
}

/**
 * The street a post names, with its number when it has one ("Storgatan 12"),
 * else the street alone ("Storgatan"), which is still enough to tell homes
 * apart on a manual listing.
 */
export function findStreet(text: string): string | null {
	return findAddress(text) ?? text.match(STREET_NAME)?.[1] ?? null;
}

/**
 * Reads what it can from a pasted listing, such as a Facebook post, so the
 * manual entry form starts filled in. The user checks and corrects it.
 */
export function parsePastedListing(text: string, today = new Date()): PastedListing {
	const t = normalize(text);

	const url = text.match(/https?:\/\/[^\s<>"]+/)?.[0] ?? null;

	// Rent: "8 500 kr", "8500:-", "hyra 8500", "8 500 sek/mån".
	let rent_sek: number | null = null;
	const rentMatch =
		t.match(/(?:hyra|hyran|rent)[^\d]{0,15}(\d{1,3}(?:[ .\u00a0]?\d{3})+|\d{4,6})/) ??
		t.match(/(\d{1,3}(?:[ .\u00a0]?\d{3})+|\d{4,6}) ?(?:kr|sek|:-)/);
	if (rentMatch) {
		const value = swedishInt(rentMatch[1]);
		if (value >= 500 && value <= 100000) rent_sek = value;
	}

	// Rooms: "3 rum", "3 rok", "3:a", "2,5 rum".
	let rooms: number | null = null;
	const roomsMatch = t.match(
		/(\d{1,2}(?:[,.]5)?) ?(?:rum|rok|r\.o\.k|rooms?\b)|\b(\d)(?::a|:or)\b/
	);
	if (roomsMatch) {
		const value = swedishDecimal(roomsMatch[1] ?? roomsMatch[2]);
		if (value > 0 && value <= 20) rooms = value;
	}

	// Size: "75 kvm", "75 m2", "75 m²", "75 kvadrat".
	let size_m2: number | null = null;
	const sizeMatch = t.match(/(\d{2,4}(?:[,.]\d)?) ?(?:kvm|m2|m²|kvadrat|sqm)/);
	if (sizeMatch) {
		const value = swedishDecimal(sizeMatch[1]);
		if (value >= 5 && value <= 2000) size_m2 = value;
	}

	let type: PastedListing['type'] = null;
	if (/\b(?:villa|hus|radhus|parhus|kedjehus|stuga|house)\b/.test(t)) type = 'house';
	else if (/\b(?:lägenhet|lgh|apartment|flat)\b/.test(t)) type = 'apartment';
	else if (/\b(?:rum att hyra|inneboende|room for rent)\b/.test(t)) type = 'room';

	return {
		url,
		rent_sek,
		rooms,
		size_m2,
		balcony: mentionsBalcony(t),
		garden: mentionsGarden(t),
		build_year: detectBuildYear(t),
		available_from: detectAvailableFrom(t, today),
		type,
		furnished: /\bmöblerad|\bfurnished/.test(t) && !/omöblerad|unfurnished/.test(t) ? true : null,
		description: text.trim()
	};
}
