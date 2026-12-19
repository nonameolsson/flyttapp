import type { FetchedSourceName } from '#lib/supabase/database.types.ts';

/**
 * Local landlords (spec 5, 7.10). The catalog lives in the database
 * (`public.landlord`), managed by admins on /admin/landlords; a household
 * turns landlords on per search area. A landlord is fetched automatically
 * when it has an adapter in `src/lib/server/sources/` whose name is the
 * landlord's id, or when an admin stored its vacancy page (read as text); the
 * others are listed with a link to their site.
 */
export type Landlord = {
	/** Stable id; also the adapter name for landlords that are fetched. */
	id: string;
	name: string;
	/** The municipality (kommun) whose homes the landlord lets. */
	municipality: string;
	website: string | null;
	/** The vacancy page, read hourly as text when there is no adapter. */
	vacancy_url?: string | null;
};

/** Landlord ids that have an adapter. Add a new landlord adapter here too. */
export const LANDLORD_ADAPTERS: readonly FetchedSourceName[] = [
	'simrishamns_bostader',
	'mkb_fastighets_ab'
];

/** Whether the landlord has an adapter of its own. */
export function hasAdapter(id: string): boolean {
	return (LANDLORD_ADAPTERS as readonly string[]).includes(id);
}

/** Whether the app fetches the landlord's homes: an adapter, or its vacancy page. */
export function isFetched(landlord: Pick<Landlord, 'id' | 'vacancy_url'>): boolean {
	return hasAdapter(landlord.id) || Boolean(landlord.vacancy_url);
}

/** Sources that are not a landlord: everything else a listing comes from is one. */
const NOT_LANDLORDS: readonly string[] = ['manual', 'facebook', 'qasa', 'boio'];

/** Whether a listing source is a landlord (with an adapter or a vacancy page). */
export function isLandlordSource(source: string): boolean {
	return !NOT_LANDLORDS.includes(source);
}

/**
 * The id for a new landlord, from its name: "Simrishamns Bostäder" gives
 * "simrishamns_bostader", "Stångåstaden AB" gives "stangastaden_ab".
 */
export function landlordId(name: string): string | null {
	const id = name
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 60)
		.replace(/_+$/, '');
	return /^[a-z0-9][a-z0-9_]{1,59}$/.test(id) ? id : null;
}

/**
 * A website as people type it: "stangastaden.se" gives
 * "https://stangastaden.se". Empty gives null; anything that is not a web
 * address gives undefined.
 */
export function parseWebsite(input: string): string | null | undefined {
	const text = input.trim();
	if (text === '') return null;
	const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
	try {
		const url = new URL(withScheme);
		if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return undefined;
		if (/\s/.test(withScheme) || withScheme.length > 300) return undefined;
		return withScheme;
	} catch {
		return undefined;
	}
}

export type LandlordInput = {
	name: string;
	municipality: string;
	website: string | null;
	vacancy_url: string | null;
};
export type LandlordErrors = Partial<
	Record<'name' | 'municipality' | 'website' | 'vacancy_url', true>
>;

/** Reads a landlord form (admin catalog or a member's suggestion). */
export function parseLandlordForm(
	form: FormData
): { ok: true; value: LandlordInput } | { ok: false; errors: LandlordErrors } {
	const text = (key: string) => {
		const value = form.get(key);
		return typeof value === 'string' ? value.trim() : '';
	};
	const errors: LandlordErrors = {};
	const name = text('name');
	const municipality = text('municipality');
	const website = parseWebsite(text('website'));
	const vacancyUrl = parseWebsite(text('vacancy_url'));
	if (name === '' || name.length > 100) errors.name = true;
	if (municipality === '' || municipality.length > 100) errors.municipality = true;
	if (website === undefined) errors.website = true;
	if (vacancyUrl === undefined) errors.vacancy_url = true;
	if (Object.keys(errors).length > 0 || website === undefined || vacancyUrl === undefined) {
		return { ok: false, errors };
	}
	return { ok: true, value: { name, municipality, website, vacancy_url: vacancyUrl } };
}

/** Whether a landlord lets homes in this municipality. */
export function inMunicipality(landlord: Landlord, municipality: string): boolean {
	return landlord.municipality.trim().toLowerCase() === municipality.trim().toLowerCase();
}

/**
 * The catalog in the order a search area shows it: landlords in the area's
 * own municipality first, then the rest by municipality and name. The
 * municipality is the picked town's, or the area's name when typed by hand.
 */
export function landlordsFor(catalog: Landlord[], municipality: string): Landlord[] {
	const local = (l: Landlord) => (inMunicipality(l, municipality) ? 0 : 1);
	return [...catalog].sort(
		(a, b) =>
			local(a) - local(b) ||
			a.municipality.localeCompare(b.municipality, 'sv') ||
			a.name.localeCompare(b.name, 'sv')
	);
}
