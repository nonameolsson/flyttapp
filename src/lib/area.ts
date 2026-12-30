import { formText } from '#lib/form.ts';
import { parseTownId } from '#lib/towns.ts';
import type { SearchAreaRow } from '#lib/supabase/database.types.ts';

/**
 * Search areas (spec 4, 7.10): the towns a household searches in. Each has a
 * center for distance scoring, the Qasa area it searches and the local
 * landlords that cover it. The radius is a per-user setting
 * (`user_preferences.radius_km`), measured from the nearest center.
 */

export type AreaCenter = { lat: number; lng: number };

export type SearchArea = {
	id: string;
	name: string;
	/** The point distance is measured from (spec 6, distance to center). */
	center: AreaCenter;
	/** Qasa's area id, e.g. "se/simrishamn"; null when Qasa is not searched. */
	qasaArea: string | null;
	/** Ids of the landlords turned on for this area (the `landlord` table, see `#lib/landlords.ts`). */
	landlords: string[];
	/** The town it was picked from; null when typed by hand, unset when not loaded. */
	townId?: number | null;
};

export const MAX_AREAS = 10;

export function areaFromRow(
	row: Pick<
		SearchAreaRow,
		'id' | 'name' | 'center_lat' | 'center_lng' | 'qasa_area' | 'landlords'
	> &
		Partial<Pick<SearchAreaRow, 'town_id'>>
): SearchArea {
	return {
		id: row.id,
		name: row.name,
		center: { lat: row.center_lat, lng: row.center_lng },
		qasaArea: row.qasa_area,
		landlords: row.landlords,
		...(row.town_id === undefined ? {} : { townId: row.town_id })
	};
}

/** "55.5565, 14.3532" */
export function formatCoordinates(center: AreaCenter): string {
	return `${center.lat}, ${center.lng}`;
}

/**
 * Reads a point as people copy it: "55.5565, 14.3532" (Google Maps, right
 * click), "55,5565 14,3532" (Swedish decimal commas) or a map URL with
 * "@55.5565,14.3532" in it.
 */
export function parseCoordinates(input: string): AreaCenter | null {
	const text = input.trim();
	const fromUrl = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(text);
	let parts: string[] | null = null;
	if (fromUrl) parts = [fromUrl[1], fromUrl[2]];
	else if (/^-?\d+(\.\d+)?\s*[,;\s]\s*-?\d+(\.\d+)?$/.test(text))
		parts = text.split(/\s*[,;\s]\s*/);
	else if (/^-?\d+(,\d+)?\s*[;\s]\s*-?\d+(,\d+)?$/.test(text)) {
		parts = text.split(/\s*[;\s]\s*/).map((part) => part.replace(',', '.'));
	}
	if (!parts || parts.length !== 2) return null;

	const [lat, lng] = parts.map(Number);
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
	if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return { lat, lng };
}

/** Whether a point lies in Sweden's bounding box; swapped coordinates do not. */
export function inSweden({ lat, lng }: AreaCenter): boolean {
	return lat >= 55 && lat <= 69.2 && lng >= 10.5 && lng <= 24.3;
}

/**
 * Qasa's area id for a Swedish town, as Qasa spells it: "Simrishamn" gives
 * "se/simrishamn", "Ängelholm" gives "se/angelholm".
 */
export function suggestQasaArea(name: string): string | null {
	const slug = name
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug === '' ? null : `se/${slug.slice(0, 100)}`;
}

const QASA_AREA = /^[a-z]{2}\/[a-z0-9_-]{1,100}$/;

export type AreaInput = {
	name: string;
	center_lat: number;
	center_lng: number;
	qasa_area: string | null;
	landlords: string[];
	town_id: number | null;
};

export type AreaErrors = Partial<Record<'name' | 'center' | 'qasa_area', true>>;

export type ParsedArea = { ok: true; value: AreaInput } | { ok: false; errors: AreaErrors };

/**
 * Reads the area form. "qasa" is a checkbox; "qasa_area" overrides the id
 * suggested from the name; "town_id" is set when the name was picked from the
 * town list. Landlord ids not in `known` (the catalog) are dropped. Limits
 * match the checks on the search_area table.
 */
export function parseAreaForm(form: FormData, known: Iterable<string>): ParsedArea {
	const errors: AreaErrors = {};

	const name = formText(form, 'name');
	if (name === '' || name.length > 100) errors.name = true;

	const center = parseCoordinates(formText(form, 'center'));
	if (!center) errors.center = true;

	let qasaArea: string | null = null;
	if (form.has('qasa')) {
		const given = formText(form, 'qasa_area').toLowerCase();
		qasaArea = given === '' ? suggestQasaArea(name) : given;
		if (!qasaArea || !QASA_AREA.test(qasaArea)) errors.qasa_area = true;
	}

	const catalog = new Set(known);
	const landlords = [
		...new Set(
			form.getAll('landlords').filter((v): v is string => typeof v === 'string' && catalog.has(v))
		)
	];

	if (Object.keys(errors).length > 0 || !center) return { ok: false, errors };
	return {
		ok: true,
		value: {
			name,
			center_lat: center.lat,
			center_lng: center.lng,
			qasa_area: qasaArea,
			landlords,
			town_id: parseTownId(form.get('town_id'))
		}
	};
}

/** Form values sent back with errors, so the member does not retype them. */
export function areaFormValues(form: FormData): Record<string, string | string[]> {
	return {
		name: formText(form, 'name'),
		center: formText(form, 'center'),
		qasa: form.has('qasa') ? 'on' : '',
		qasa_area: formText(form, 'qasa_area'),
		landlords: form.getAll('landlords').filter((v): v is string => typeof v === 'string')
	};
}

/**
 * Whether the household's areas changed since listings were last fetched for
 * them, so the app fetches at once instead of at the next hourly run.
 */
export function areasNeedFetch(household: {
	areas_changed_at?: string | null;
	areas_fetched_at?: string | null;
}): boolean {
	if (!household.areas_changed_at) return false;
	if (!household.areas_fetched_at) return true;
	return Date.parse(household.areas_changed_at) > Date.parse(household.areas_fetched_at);
}
