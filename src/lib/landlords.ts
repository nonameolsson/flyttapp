import { m } from '#lib/paraglide/messages.js';
import { wholeNumber } from '#lib/typed-number.ts';
import { MAX_RENEW_MONTHS, parseQueueUrl } from '#lib/queues.ts';
import type { FetchedSourceName, LandlordQueue } from '#lib/supabase/database.types.ts';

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
	/** The municipality (kommun) whose homes the landlord lets; the main one for a landlord in several. */
	municipality: string;
	/** Every municipality the landlord lets homes in, when known (seeded from Boio). */
	municipalities?: string[];
	website: string | null;
	/** The vacancy page, read hourly as text when there is no adapter. */
	vacancy_url?: string | null;
	/** The landlord's page on Boio (boio.se/hyra/hyresvard/<slug>): its homes come through Boio. */
	boio_slug?: string | null;
	/** Whether it has a queue of its own (spec 7.14); null when nobody has checked. */
	has_queue?: boolean | null;
	/** The page where a member joins the queue. */
	queue_url?: string | null;
	/** How often the place in the queue must be renewed, when its page says so. */
	queue_renew_months?: number | null;
	/** Whether its page says that the queue costs money. */
	queue_costs?: boolean;
};

/** Landlord ids that have an adapter. Add a new landlord adapter here too. */
export const LANDLORD_ADAPTERS: readonly FetchedSourceName[] = [
	'simrishamns_bostader',
	'mkb_fastighets_ab',
	'hkm',
	'stangastaden',
	'stena_fastigheter',
	'thule_fastigheter',
	'telge_bostader',
	'sollentunahem',
	'sveafastigheter',
	'balder',
	'bostadsformedlingen_stockholm'
];

/** Whether the landlord has an adapter of its own. */
export function hasAdapter(id: string): boolean {
	return (LANDLORD_ADAPTERS as readonly string[]).includes(id);
}

/**
 * Whether the landlord's homes come through Boio, which the app fetches for
 * every search area by name. Such a landlord needs no adapter of its own.
 */
export function viaBoio(landlord: Pick<Landlord, 'id' | 'boio_slug'>): boolean {
	return !hasAdapter(landlord.id) && Boolean(landlord.boio_slug);
}

/** Whether the app fetches the landlord's homes: an adapter, its vacancy page, or Boio. */
export function isFetched(landlord: Pick<Landlord, 'id' | 'vacancy_url' | 'boio_slug'>): boolean {
	return hasAdapter(landlord.id) || Boolean(landlord.vacancy_url) || viaBoio(landlord);
}

/** How the app gets the landlord's homes, for a short note beside its name. */
export function fetchText(landlord: Pick<Landlord, 'id' | 'vacancy_url' | 'boio_slug'>): string {
	if (viaBoio(landlord)) return m.landlord_via_boio();
	return isFetched(landlord) ? m.landlord_fetched() : m.landlord_listed();
}

/** The landlord's page on Boio. */
export function boioUrl(slug: string): string {
	return `https://boio.se/hyra/hyresvard/${encodeURIComponent(slug)}`;
}

/** Sources that are not a landlord: everything else a listing comes from is one. */
const NOT_LANDLORDS: readonly string[] = ['manual', 'facebook', 'qasa', 'boio'];

/** Housing agencies in the catalog: they let other landlords' homes, whose names they may not say. */
const AGENCIES: readonly string[] = ['bostadsformedlingen_stockholm'];

/** Whether a source only passes on a home, so its name is not the landlord's. */
export function isAgency(source: string): boolean {
	return AGENCIES.includes(source);
}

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
	queue: LandlordQueue;
	queue_url: string | null;
	queue_renew_months: number | null;
	queue_costs: boolean;
};
export type LandlordErrors = Partial<
	Record<
		'name' | 'municipality' | 'website' | 'vacancy_url' | 'queue_url' | 'queue_renew_months',
		true
	>
>;

/** What the catalog says about a landlord's queue, as the admin form's answer. */
export function queueAnswer(landlord: Pick<Landlord, 'has_queue'>): LandlordQueue {
	if (landlord.has_queue == null) return 'unknown';
	return landlord.has_queue ? 'yes' : 'no';
}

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
	const answer = text('queue');
	const queue: LandlordQueue = answer === 'yes' || answer === 'no' ? answer : 'unknown';
	// Only a landlord with a queue has more to say about it; the form hides the fields otherwise.
	const queueUrl = queue === 'yes' ? parseQueueUrl(text('queue_url')) : null;
	const typedMonths = queue === 'yes' ? text('queue_renew_months') : '';
	const months = typedMonths === '' ? null : wholeNumber(typedMonths);
	if (name === '' || name.length > 100) errors.name = true;
	if (municipality === '' || municipality.length > 100) errors.municipality = true;
	if (website === undefined) errors.website = true;
	if (vacancyUrl === undefined) errors.vacancy_url = true;
	if (queueUrl === undefined) errors.queue_url = true;
	if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= MAX_RENEW_MONTHS)) {
		errors.queue_renew_months = true;
	}
	if (
		Object.keys(errors).length > 0 ||
		website === undefined ||
		vacancyUrl === undefined ||
		queueUrl === undefined
	) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		value: {
			name,
			municipality,
			website,
			vacancy_url: vacancyUrl,
			queue,
			queue_url: queueUrl,
			queue_renew_months: months,
			queue_costs: queue === 'yes' && text('queue_costs') !== ''
		}
	};
}

/** Whether a landlord lets homes in this municipality (its main one or any other it is known in). */
export function inMunicipality(
	landlord: Pick<Landlord, 'municipality' | 'municipalities'>,
	municipality: string
): boolean {
	const wanted = municipality.trim().toLowerCase();
	return [landlord.municipality, ...(landlord.municipalities ?? [])].some(
		(m) => m.trim().toLowerCase() === wanted
	);
}

/**
 * The landlords a search area offers to tick: those in the area's own
 * municipality, plus any already ticked so a choice never disappears. Local
 * ones come first, then the rest by municipality and name. Landlords whose
 * homes come through Boio are left out unless ticked: Boio is fetched for
 * every area. The municipality is the picked town's, or the area's name
 * when typed by hand.
 */
export function areaLandlords(
	catalog: Landlord[],
	municipality: string,
	ticked: readonly string[]
): Landlord[] {
	const local = (l: Landlord) => municipality.trim() !== '' && inMunicipality(l, municipality);
	return catalog
		.filter((l) => ticked.includes(l.id) || (!viaBoio(l) && local(l)))
		.sort(
			(a, b) =>
				Number(local(b)) - Number(local(a)) ||
				a.municipality.localeCompare(b.municipality, 'sv') ||
				a.name.localeCompare(b.name, 'sv')
		);
}

/** Lower case without diacritics, so "malmo" finds "Malmö". */
function fold(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
}

/**
 * Landlords elsewhere that a search area can add, found by name or
 * municipality: those not already shown and not covered by Boio. Names that
 * start with the query come first. Needs at least two characters.
 */
export function searchLandlords(
	catalog: Landlord[],
	query: string,
	shown: readonly string[],
	limit = 8
): Landlord[] {
	const q = fold(query);
	if (q.length < 2) return [];
	const rank = (l: Landlord): number => {
		const name = fold(l.name);
		if (name.startsWith(q)) return 0;
		if (name.includes(q)) return 1;
		return [l.municipality, ...(l.municipalities ?? [])].some((m) => fold(m).startsWith(q)) ? 2 : 3;
	};
	return catalog
		.filter((l) => !viaBoio(l) && !shown.includes(l.id))
		.map((l) => ({ l, r: rank(l) }))
		.filter(({ r }) => r < 3)
		.sort((a, b) => a.r - b.r || a.l.name.localeCompare(b.l.name, 'sv'))
		.slice(0, limit)
		.map(({ l }) => l);
}

/** Whether any landlord outside the shown ones could be added by search. */
export function hasOtherLandlords(catalog: Landlord[], shown: readonly string[]): boolean {
	return catalog.some((l) => !viaBoio(l) && !shown.includes(l.id));
}
