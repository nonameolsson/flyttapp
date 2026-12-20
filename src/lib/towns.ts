import type { AreaCenter } from '#lib/area.ts';
import type { TownRow } from '#lib/supabase/database.types.ts';

/**
 * Swedish towns a search area can be picked from (spec 7.10): the `town`
 * table, seeded from every populated place in GeoNames (CC BY 4.0) and SCB's
 * municipality names by `scripts/towns/build-seed.mjs`. Searched with
 * `search_towns()` through the household page's `towns` endpoint.
 */
export type Town = {
	/** The GeoNames id. */
	id: number;
	name: string;
	/** The municipality (kommun), spelled as in the landlord catalog: "Simrishamn". */
	municipality: string;
	/** The county (län): "Skåne län". */
	county: string;
	center: AreaCenter;
};

export function townFromRow(
	row: Pick<TownRow, 'id' | 'name' | 'municipality' | 'county' | 'lat' | 'lng'>
): Town {
	return {
		id: row.id,
		name: row.name,
		municipality: row.municipality,
		county: row.county,
		center: { lat: row.lat, lng: row.lng }
	};
}

/**
 * Where a town is, for the picker's second line: "Skåne län" for a town that
 * names its municipality, "Simrishamn · Skåne län" for one that doesn't.
 */
export function townPlace(town: Pick<Town, 'name' | 'municipality' | 'county'>): string {
	return town.name === town.municipality ? town.county : `${town.municipality} · ${town.county}`;
}

/** Reads a town id from a form field; null when empty or not an id. */
export function parseTownId(value: FormDataEntryValue | null): number | null {
	if (typeof value !== 'string' || !/^\d{1,10}$/.test(value.trim())) return null;
	const id = Number(value.trim());
	return id > 0 && id <= 2147483647 ? id : null;
}

/** The query sent to the towns endpoint, trimmed and capped like search_towns() does. */
export function townQuery(input: string): string {
	return input.trim().slice(0, 100);
}
