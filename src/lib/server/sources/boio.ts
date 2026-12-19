import type { ContractType, Json, ListingType } from '#lib/supabase/database.types.ts';
import {
	SourceBusy,
	USER_AGENT,
	isoDate,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Boio (spec 5): first-hand rentals that many landlords publish there, in
 * most Swedish towns. Its listings often also appear on the landlord's own
 * site; duplicate detection merges them into one listing (spec 5).
 *
 * Boio has no public API (its robots.txt disallows /api/), so the adapter
 * reads the public pages that robots.txt allows: the town page
 * (boio.se/hyra/<town>, 48 listings a page) and each listing's page, both
 * through the schema.org data (JSON-LD) the pages publish for search engines.
 * Boio's terms of use do not forbid this.
 *
 * To keep requests few: a listing page is read only the first time a listing
 * is seen (later runs reuse what was saved, so a quiet hour is one request
 * per town), it reads at most MAX_NEW_PER_RUN new listing pages a run (a
 * big town is filled in over a few hours), it pauses between requests, and
 * it stops for the hour as soon as Boio answers "too many requests".
 */

const BASE_URL = 'https://boio.se';
const PAGE_SIZE = 48;
const MAX_LIST_PAGES = 5;
const MAX_NEW_PER_RUN = 10;

/**
 * What is saved per listing, so later runs need not read its page again.
 * `town` is the town page it was found on.
 */
export type BoioRecord = { listing: BoioListing; contract: ContractType; town?: string };

/** The parts of a schema.org RealEstateListing that Boio publishes. */
export type BoioListing = {
	'@type'?: string;
	name?: string | null;
	url?: string | null;
	datePosted?: string | null;
	offers?: {
		price?: number | null;
		priceCurrency?: string | null;
		validThrough?: string | null;
	} | null;
	about?: {
		'@type'?: string | string[];
		address?: { streetAddress?: string | null; addressLocality?: string | null } | null;
		floorSize?: { value?: number | null } | null;
		numberOfRooms?: number | null;
	} | null;
};

/** Boio's page name for a town: "Gärsnäs" becomes "garsnas". */
export function boioTownSlug(name: string): string | null {
	const slug = name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug === '' ? null : slug;
}

/** Every JSON-LD block in a page that parses. */
export function jsonLd(html: string): unknown[] {
	const blocks: unknown[] = [];
	const pattern = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
	for (const match of html.matchAll(pattern)) {
		try {
			blocks.push(JSON.parse(match[1]));
		} catch {
			// Not data; skip it.
		}
	}
	return blocks;
}

function ofType<T>(blocks: unknown[], type: string): T | undefined {
	return blocks.find(
		(block): block is T =>
			typeof block === 'object' &&
			block !== null &&
			(block as { '@type'?: unknown })['@type'] === type
	);
}

/** The listing URLs in a town page's ItemList. */
export function listingUrls(html: string): string[] {
	const list = ofType<{ itemListElement?: { url?: unknown }[] }>(jsonLd(html), 'ItemList');
	return (list?.itemListElement ?? [])
		.map((item) => (typeof item.url === 'string' ? item.url : null))
		.filter((url): url is string => url !== null && url.startsWith(`${BASE_URL}/objekt/`));
}

function listingType(about: BoioListing['about']): ListingType {
	const types = [about?.['@type'] ?? []].flat();
	if (types.includes('Apartment')) return 'apartment';
	if (types.some((type) => ['House', 'SingleFamilyResidence'].includes(type))) return 'house';
	return 'other';
}

function contractType(html: string): ContractType {
	if (/Ett andrahandskontrakt/.test(html)) return 'second_hand';
	if (/Ett förstahandskontrakt/.test(html)) return 'first_hand';
	return 'unknown';
}

/** The listing id in a Boio URL: the last part of its path. */
export function boioId(url: string): string | null {
	return new URL(url).pathname.split('/').filter(Boolean).pop() ?? null;
}

/** Reads a listing page, or null when it has no listing data. */
export function readBoioPage(html: string): BoioRecord | null {
	const listing = ofType<BoioListing>(jsonLd(html), 'RealEstateListing');
	return listing ? { listing, contract: contractType(html) } : null;
}

function isRecord(value: unknown): value is BoioRecord {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as BoioRecord).listing === 'object' &&
		(value as BoioRecord).listing !== null &&
		typeof (value as BoioRecord).contract === 'string'
	);
}

/** Maps a listing page into the common listing model, or null when it has no listing data. */
export function mapBoioPage(url: string, html: string): NormalizedListing | null {
	const record = readBoioPage(html);
	return record ? mapBoioRecord(url, record) : null;
}

/** Maps a saved or freshly read record into the common listing model. */
export function mapBoioRecord(url: string, record: BoioRecord): NormalizedListing | null {
	const { listing } = record;
	const pageUrl = str(listing.url) ?? url;
	const externalId = boioId(pageUrl);
	if (!externalId) return null;

	const about = listing.about;
	const sek = !listing.offers?.priceCurrency || listing.offers.priceCurrency === 'SEK';

	return {
		external_id: externalId,
		url: pageUrl,
		posted_at: isoDate(listing.datePosted),
		title: str(listing.name),
		// Boio's description is its own summary of the fields below; not kept.
		description: null,
		address: str(about?.address?.streetAddress),
		area: str(about?.address?.addressLocality),
		lat: null,
		lng: null,
		type: listingType(about),
		rooms: num(about?.numberOfRooms),
		size_m2: num(about?.floorSize?.value),
		rent_sek: sek ? num(listing.offers?.price) : null,
		utilities_sek: null,
		balcony: null,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		closes_at: isoDate(listing.offers?.validThrough),
		contract_type: record.contract,
		furnished: null,
		// Boio shows the landlord's images through an image proxy; the landlord's
		// own source brings them when it is a source too.
		images: [],
		raw: record as unknown as Json
	};
}

export function createBoio({ pauseMs }: { pauseMs: number }): SourceAdapter {
	const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));

	return {
		name: 'boio',
		// Every area, by its name; Boio sends a village to its municipality's page.
		keyFor: (area) => boioTownSlug(area.name),
		reusesSaved: true,
		async fetchListings(slug, fetcher, saved) {
			const get = async (url: string) => {
				const response = await fetcher(url, {
					headers: { accept: 'text/html', 'user-agent': USER_AGENT }
				});
				if (response.status === 429) {
					throw new SourceBusy(`Boio asked to slow down (HTTP 429) at ${new URL(url).pathname}`);
				}
				return response;
			};

			const urls = new Set<string>();
			let truncated = false;
			for (let page = 1; page <= MAX_LIST_PAGES; page++) {
				if (page > 1) await pause();
				const path = page === 1 ? `/hyra/${slug}` : `/hyra/${slug}/sida/${page}`;
				const response = await get(`${BASE_URL}${path}`);
				// Boio has no page for this town, or no further page.
				if (response.status === 404) break;
				if (!response.ok) throw new Error(`Boio answered HTTP ${response.status}`);
				const found = listingUrls(await response.text());
				const before = urls.size;
				for (const url of found) urls.add(url);
				if (found.length < PAGE_SIZE || urls.size === before) break;
				truncated = page === MAX_LIST_PAGES;
			}

			const listings: NormalizedListing[] = [];
			const seen = new Set<string>();
			let read = 0;
			for (const url of urls) {
				const id = boioId(url);
				if (id) seen.add(id);
				const known = id ? saved?.get(id) : undefined;
				if (isRecord(known)) {
					const listing = mapBoioRecord(url, known);
					if (listing) {
						listings.push(listing);
						continue;
					}
				}

				// New listings beyond this are read in later runs. Leaving them out
				// is harmless: only listings already saved can be marked removed.
				if (read >= MAX_NEW_PER_RUN) continue;
				read++;
				await pause();
				const response = await get(url);
				// Let out since the town page was read.
				if (response.status === 404 || response.status === 410) continue;
				if (!response.ok) throw new Error(`Boio answered HTTP ${response.status}`);
				const record = readBoioPage(await response.text());
				const listing = record ? mapBoioRecord(url, { ...record, town: slug }) : null;
				if (listing) listings.push(listing);
			}

			// The town has more pages than are read: keep this town's saved listings
			// that were not on the pages read, rather than mark them removed.
			if (truncated) {
				for (const [id, record] of saved ?? []) {
					if (seen.has(id) || !isRecord(record) || record.town !== slug) continue;
					const url = str(record.listing.url);
					const listing = url ? mapBoioRecord(url, record) : null;
					if (listing) listings.push(listing);
				}
			}
			return listings;
		}
	};
}

export const boio = createBoio({ pauseMs: 1500 });
