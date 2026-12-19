import type { ContractType, Json, ListingType } from '#lib/supabase/database.types.ts';
import {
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
 * Boio's terms of use do not forbid this. It pauses between requests and
 * refuses towns with more than MAX_LISTINGS listings rather than send
 * hundreds of requests an hour.
 */

const BASE_URL = 'https://boio.se';
const PAGE_SIZE = 48;
const MAX_LIST_PAGES = 3;
const MAX_LISTINGS = 40;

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

/** Maps a listing page into the common listing model, or null when it has no listing data. */
export function mapBoioPage(url: string, html: string): NormalizedListing | null {
	const listing = ofType<BoioListing>(jsonLd(html), 'RealEstateListing');
	if (!listing) return null;
	const pageUrl = str(listing.url) ?? url;
	const externalId = new URL(pageUrl).pathname.split('/').filter(Boolean).pop();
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
		contract_type: contractType(html),
		furnished: null,
		// Boio shows the landlord's images through an image proxy; the landlord's
		// own source brings them when it is a source too.
		images: [],
		raw: listing as Json
	};
}

export function createBoio({ pauseMs }: { pauseMs: number }): SourceAdapter {
	const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));

	return {
		name: 'boio',
		// Every area, by its name; Boio sends a village to its municipality's page.
		keyFor: (area) => boioTownSlug(area.name),
		async fetchListings(slug, fetcher) {
			const get = (url: string) =>
				fetcher(url, { headers: { accept: 'text/html', 'user-agent': USER_AGENT } });

			const urls = new Set<string>();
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
			}

			if (urls.size > MAX_LISTINGS) {
				throw new Error(
					`Boio lists more than ${MAX_LISTINGS} homes for "${slug}", more than this adapter fetches each hour`
				);
			}

			const listings: NormalizedListing[] = [];
			for (const url of urls) {
				await pause();
				const response = await get(url);
				// Let out since the town page was read.
				if (response.status === 404 || response.status === 410) continue;
				if (!response.ok) throw new Error(`Boio answered HTTP ${response.status}`);
				const listing = mapBoioPage(url, await response.text());
				if (listing) listings.push(listing);
			}
			return listings;
		}
	};
}

export const boio = createBoio({ pauseMs: 500 });
