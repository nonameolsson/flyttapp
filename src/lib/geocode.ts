import { distanceKm } from '#lib/scoring.ts';

/**
 * Finding the position of a fetched home from its street address, for the
 * sources that give none (spec 5, 7.8, issue #260): tidying the address,
 * reading OpenRouteService's geocoder (Pelias) and judging its matches.
 *
 * A wrong pin is worse than none, so a match counts only on the right street
 * and house number, in the home's own town or municipality.
 */

/** A street address taken apart. */
export type StreetAddress = {
	street: string;
	/** The house number without its letter: "24". */
	number: string;
	/** "a" for "24 A". */
	letter: string | null;
	/** Five digits, when the address names one. */
	postalCode: string | null;
	/** The postal town, when the address names one. */
	town: string | null;
};

/** What the matches are judged against. */
export type HomeToFind = StreetAddress & {
	/** The municipality of the home's town, as the town table spells it. */
	municipality: string | null;
};

/** One answer from the geocoder. */
export type AddressCandidate = {
	lat: number;
	lng: number;
	/** "address", "street", "venue", "locality" and so on. */
	layer: string | null;
	/** "exact", "interpolated" or "fallback", when the service says. */
	matchType: string | null;
	street: string | null;
	houseNumber: string | null;
	postalCode: string | null;
	neighbourhood: string | null;
	borough: string | null;
	locality: string | null;
	localadmin: string | null;
	county: string | null;
};

export type Position = { lat: number; lng: number };

/** `none`: nothing fits. `ambiguous`: several places fit, far apart. */
export type Judgement = { ok: true; position: Position } | { ok: false; why: 'none' | 'ambiguous' };

/** Matches this close are one place (two entrances, a building and its address). */
const SAME_PLACE_KM = 0.3;

const POSTAL_CODE = /\b(\d{3})\s?(\d{2})\b/;

/**
 * Takes an address apart, or null when it has no street with a house number.
 * Real forms: "Alsättersgatan 24 A, 58432 Linköping", "Industrigatan 42- A",
 * "Ryds Allé 1.111" (house 1, flat 111).
 */
export function parseAddress(address: string): StreetAddress | null {
	const [first, ...rest] = address.replace(/\([^)]*\)/g, ' ').split(',');
	const postal = POSTAL_CODE.exec(rest.join(',')) ?? POSTAL_CODE.exec(first);
	const after = rest.map((part) => POSTAL_CODE.exec(part)).find((match) => match !== null);
	const town = after ? after.input.slice(after.index + after[0].length).trim() : '';
	const line = first
		.replace(POSTAL_CODE, ' ')
		.replace(/(?<![a-zåäö])(lgh|lägenhet)\.?\s*\d+/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const match = /^(.*?[a-zåäöéü.])\s+(\d{1,4})(?:\s*-?\s*([a-zåäö])(?![a-zåäö0-9]))?(?!\d)/i.exec(
		line
	);
	if (!match) return null;
	return {
		street: match[1].trim(),
		number: match[2],
		letter: match[3]?.toLowerCase() ?? null,
		postalCode: postal ? postal[1] + postal[2] : null,
		town: town || null
	};
}

/** The town of an area name: "Simrishamn, Skåne" is Simrishamn. */
export function townOfArea(area: string | null): string | null {
	return area?.split(',')[0].trim() || null;
}

const foldStreet = (text: string) =>
	text
		.toLowerCase()
		.replace(/[éè]/g, 'e')
		.replace(/ü/g, 'u')
		.replace(/[\s.'’-]/g, '');

/** "42- A" is 42a; the line of a range ("18–20") stays, as a hyphen. */
const foldNumber = (text: string) =>
	text
		.toLowerCase()
		.replace(/\s/g, '')
		.replace(/–/g, '-')
		.replace(/-(?=\D|$)/g, '');

/**
 * Whether a map's house number is the asked one: "exact", or the "building"
 * it is in. Maps give one building several numbers as "18-20" (every other
 * number, as a side of a street has) or "18;20", and a home at 104 may stand
 * there only by its entrances, 104A and 104B.
 */
function numberFit(onMap: string, asked: string, entrances: boolean): 'exact' | 'building' | null {
	const parts = onMap.split(/[;,/]/).map(foldNumber);
	if (parts.length === 1 && parts[0] === asked) return 'exact';
	const number = /^\d+$/.test(asked) ? Number(asked) : null;
	const inside = parts.some((part) => {
		if (part === asked) return true;
		if (number === null) return false;
		const range = /^(\d+)[a-zåäö]?-(\d+)[a-zåäö]?$/.exec(part);
		if (range) {
			const [from, to] = [Number(range[1]), Number(range[2])];
			return from <= number && number <= to && (number - from) % 2 === 0;
		}
		return entrances && /^\d+[a-zåäö]$/.test(part) && Number.parseInt(part, 10) === number;
	});
	return inside ? 'building' : null;
}

const foldTown = (text: string) =>
	text
		.toLowerCase()
		.replace(/[åä]/g, 'a')
		.replace(/[öø]/g, 'o')
		.replace(/é/g, 'e')
		.replace(/\s+(kommun|municipality)$/, '')
		.trim();

/** Whether two names are one town; "Linköpings kommun" is Linköping. */
function sameTown(name: string | null, town: string | null): boolean {
	if (!name || !town) return false;
	const a = foldTown(name);
	const b = foldTown(town);
	return a === b || a === `${b}s`;
}

/** The candidates in the home's own town or municipality, the surest kind first. */
function inOwnTown(home: HomeToFind, candidates: AddressCandidate[]): AddressCandidate[] {
	const tiers: ((c: AddressCandidate) => boolean)[] = [
		(c) => home.postalCode !== null && c.postalCode?.replace(/\s/g, '') === home.postalCode,
		(c) => [c.locality, c.borough, c.neighbourhood].some((name) => sameTown(name, home.town)),
		// The municipality: enough for a home named by it, and for a match that
		// names no town. A match in another town than a village home's is not.
		(c) =>
			(!home.town || sameTown(home.municipality, home.town) || !c.locality) &&
			[c.county, c.localadmin].some((name) => sameTown(name, home.municipality))
	];
	for (const fits of tiers) {
		const found = candidates.filter(fits);
		if (found.length > 0) return found;
	}
	return [];
}

/** Judges the geocoder's answers for a house number (`number`, with or without its letter). */
export function judge(home: HomeToFind, number: string, candidates: AddressCandidate[]): Judgement {
	const street = foldStreet(home.street);
	const onStreet = candidates.filter(
		(c) =>
			c.layer === 'address' &&
			c.matchType !== 'interpolated' &&
			c.matchType !== 'fallback' &&
			c.street !== null &&
			foldStreet(c.street) === street
	);
	const fitting = (wanted: 'exact' | 'building') =>
		inOwnTown(
			home,
			onStreet.filter(
				(c) =>
					c.houseNumber !== null &&
					numberFit(c.houseNumber, number, home.letter === null) === wanted
			)
		);
	const exact = fitting('exact');
	const own = exact.length > 0 ? exact : fitting('building');
	if (own.length === 0) return { ok: false, why: 'none' };
	const [first] = own;
	if (own.some((other) => distanceKm(first, other) > SAME_PLACE_KM)) {
		return { ok: false, why: 'ambiguous' };
	}
	return { ok: true, position: { lat: first.lat, lng: first.lng } };
}

/** What to ask the geocoder for a house number. */
export function searchText(home: HomeToFind, number: string): string {
	const town = home.town ?? home.municipality;
	return [`${home.street} ${number}`, town].filter(Boolean).join(', ');
}

/** The geocoder's answer for one search text; null when the service could not be asked. */
export type Search = (text: string) => Promise<AddressCandidate[] | null>;

export type LookupOutcome =
	| { ok: true; position: Position }
	/** `unavailable`: the service could not be asked, so nothing is known. */
	| { ok: false; reason: 'not_found' | 'unavailable' };

/**
 * Looks a home up. When its letter is not found the number without it is tried
 * (the same building), first among the answers already there.
 */
export async function lookUpAddress(home: HomeToFind, search: Search): Promise<LookupOutcome> {
	const full = `${home.number}${home.letter ?? ''}`;
	const numbers = home.letter ? [full, home.number] : [full];
	for (const asked of numbers) {
		const candidates = await search(searchText(home, asked));
		if (candidates === null) return { ok: false, reason: 'unavailable' };
		for (const number of numbers) {
			const judged = judge(home, number, candidates);
			if (judged.ok) return judged;
			if (judged.why === 'ambiguous') return { ok: false, reason: 'not_found' };
		}
	}
	return { ok: false, reason: 'not_found' };
}

type PeliasFeature = {
	geometry?: { coordinates?: unknown };
	properties?: Record<string, unknown>;
};

/** The candidates in a Pelias answer (a GeoJSON feature collection). */
export function readCandidates(body: unknown): AddressCandidate[] {
	const features = (body as { features?: PeliasFeature[] } | null)?.features;
	if (!Array.isArray(features)) return [];
	return features.flatMap((feature) => {
		const coordinates = feature.geometry?.coordinates;
		const [lng, lat] = Array.isArray(coordinates) ? (coordinates as unknown[]) : [];
		if (typeof lat !== 'number' || typeof lng !== 'number') return [];
		const text = (key: string) => {
			const value = feature.properties?.[key];
			return typeof value === 'string' && value ? value : null;
		};
		return {
			lat,
			lng,
			layer: text('layer'),
			matchType: text('match_type'),
			street: text('street'),
			houseNumber: text('housenumber'),
			postalCode: text('postalcode'),
			neighbourhood: text('neighbourhood'),
			borough: text('borough'),
			locality: text('locality'),
			localadmin: text('localadmin'),
			county: text('county')
		};
	});
}

/** The parameters of a search for a home's address. */
export function addressParams(text: string, near: Position | null): URLSearchParams {
	const params = new URLSearchParams({
		text,
		'boundary.country': 'SE',
		layers: 'address',
		size: '10'
	});
	if (near) {
		params.set('focus.point.lat', String(near.lat));
		params.set('focus.point.lon', String(near.lng));
	}
	return params;
}
