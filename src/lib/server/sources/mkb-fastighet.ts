import { readHomePages, type HomePage } from './home-pages.ts';
import { USER_AGENT, landlordKey, type NormalizedListing, type SourceAdapter } from './types.ts';

/**
 * MKB Fastighets AB (spec 5), Malmö's municipal housing company: first-hand
 * rentals. Its "Lediga lägenheter" page lists every vacancy on one page,
 * rendered on the server, so the adapter reads that page once an hour. The
 * floor plan and most photos are only on each home's own page, which is read
 * once per home, a few an hour (`home-pages.ts`). robots.txt allows /vill-hyra/ (it disallows only /episerver/,
 * /utils/, /globalassets/ and /sok), and the site publishes no terms of use
 * that restrict reading it. People apply through Boplats Syd, which the
 * listing page links to.
 *
 * Each vacancy is a card in the page's HTML; the map on the same page holds
 * each card's coordinates (the `markers` attribute, URL-encoded JSON).
 */

const BASE_URL = 'https://www.mkbfastighet.se';
const LIST_PATH = '/vill-hyra/lediga-lagenheter/';
const CARD_START = '<div class="border-lightgrey relative flex w-full cursor-pointer';

/** What one card on the list page says, kept as the listing's raw record. */
export type MkbCard = {
	/** The object number, e.g. "427-344-01". */
	id: string;
	path: string;
	heading: string;
	area: string | null;
	/** The tags under the heading: type, size and features, e.g. "Hiss, Balkong/Uteplats". */
	tags: string[];
	newBuild: boolean;
	/** The labelled lines: "Antal rum", "Hyra per månad", "Ledig fr.o.m". */
	facts: Record<string, string>;
	images: string[];
	lat: number | null;
	lng: number | null;
};

type MkbMarker = {
	url?: string;
	location?: { latitude?: number; longitude?: number } | null;
};

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
		if (code[0] === '#') {
			const value =
				code[1] === 'x' || code[1] === 'X'
					? parseInt(code.slice(2), 16)
					: parseInt(code.slice(1), 10);
			return Number.isFinite(value) ? String.fromCodePoint(value) : match;
		}
		return ENTITIES[code.toLowerCase()] ?? match;
	});
}

/** The text of an HTML fragment, with tags removed and spaces collapsed. */
function text(html: string): string {
	return decodeEntities(html.replace(/<[^>]*>/g, ' '))
		.replace(/\s+/g, ' ')
		.trim();
}

/** Coordinates per listing path, from the map's `markers` attribute. */
function readMarkers(html: string): Map<string, { lat: number; lng: number }> {
	const result = new Map<string, { lat: number; lng: number }>();
	const match = /<mkb-map\b[^>]*\smarkers="([^"]*)"/.exec(html);
	if (!match) return result;
	let markers: unknown;
	try {
		markers = JSON.parse(decodeURIComponent(decodeEntities(match[1])));
	} catch {
		return result;
	}
	if (!Array.isArray(markers)) return result;
	for (const marker of markers as MkbMarker[]) {
		const lat = marker?.location?.latitude;
		const lng = marker?.location?.longitude;
		if (typeof marker?.url === 'string' && typeof lat === 'number' && typeof lng === 'number') {
			result.set(marker.url, { lat, lng });
		}
	}
	return result;
}

/** Reads every vacancy card on the list page. */
export function parseMkbPage(html: string): MkbCard[] {
	const markers = readMarkers(html);
	const cards: MkbCard[] = [];

	for (const chunk of html.split(CARD_START).slice(1)) {
		const path = /<a href="(\/vill-hyra\/lediga-lagenheter\/[^"]+)"/.exec(chunk)?.[1];
		if (!path) continue;
		const id = /(\d{3}-\d{3}-\d{2})\/?$/.exec(path)?.[1];
		const heading = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(chunk);
		if (!id || !heading) continue;

		const afterHeading = chunk.slice(heading.index + heading[0].length);
		const area = /^\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(afterHeading)?.[1];

		// The tag row: one <p> per tag (type, size, features).
		const tagRow = /border-y[^"]*"[^>]*>([\s\S]*?)<div class="mt-3/.exec(chunk)?.[1] ?? '';
		const tags = [...tagRow.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
			.map((m) => text(m[1]))
			.filter((tag) => tag !== '');

		const facts: Record<string, string> = {};
		for (const m of chunk.matchAll(/<span class="font-bold">([\s\S]*?)<\/span>([\s\S]*?)<\/p>/g)) {
			facts[text(m[1])] = text(m[2]);
		}

		const images = [...chunk.matchAll(/<img[^>]*\ssrc="(https:\/\/[^"]+)"/g)].map((m) =>
			decodeEntities(m[1])
		);
		const position = markers.get(path);

		cards.push({
			id,
			path,
			heading: text(heading[1]),
			area: area ? text(area) || null : null,
			tags,
			newBuild: /bg-pink[^"]*"[^>]*>\s*<p[^>]*>\s*Nyproduktion\s*</.test(chunk),
			facts,
			images,
			lat: position?.lat ?? null,
			lng: position?.lng ?? null
		});
	}
	return cards;
}

/** The number of a picture on MKB's site, whatever size it is asked for in. */
const assetOf = (address: string) => /\/contentassets\/(\w+\/\w+)/.exec(address)?.[1];

/** Reads the photos and the floor plan from a home's own page. */
export function parseMkbHomePage(html: string): Pick<HomePage, 'images' | 'floorPlans'> {
	const addresses = (part: string, only: RegExp) =>
		[...part.matchAll(/<img\b[^>]*>/g)]
			.map(([tag]) => tag)
			.filter((tag) => only.test(tag))
			.map((tag) => decodeEntities(/\ssrc="([^"]+)"/.exec(tag)?.[1] ?? ''))
			.filter((address) => assetOf(address));
	// The photos come before the tabs; below them are other homes nearby.
	const photos = addresses(html.split('id="panel-1"')[0], /./).map(
		(address) => assetOf(address) as string
	);
	return {
		images: [...new Set(photos)].map(
			(asset) =>
				`${BASE_URL}/cdn-cgi/image/format=auto,width=750,height=498,quality=83/contentassets/${asset}/`
		),
		floorPlans: [
			...new Set(
				addresses(html, /\salt="Planritning"/).map((address) =>
					new URL(address, BASE_URL).toString()
				)
			)
		]
	};
}

/** The list's photos first, so the feed keeps its picture, then those only the home's page has. */
function allPhotos(card: MkbCard, page: HomePage | undefined): string[] {
	const listed = card.images.slice(0, 3);
	const known = new Set(listed.map(assetOf));
	return [...listed, ...(page?.images ?? []).filter((url) => !known.has(assetOf(url)))].slice(
		0,
		20
	);
}

/** "94,2 kvm" gives 94.2; "8501 kr/mån" gives 8501. */
function leadingNumber(value: string | undefined): number | null {
	const match = /(\d[\d\s]*(?:[.,]\d+)?)/.exec(value ?? '');
	if (!match) return null;
	const number = Number(match[1].replace(/\s/g, '').replace(',', '.'));
	return Number.isFinite(number) ? number : null;
}

/** The street address without the flat number: "Ladugårdsgatan 10 B lgh 1102 (693-008-01)" gives "Ladugårdsgatan 10 B". */
function streetAddress(heading: string): string {
	return heading
		.replace(/\s*\(\d{3}-\d{3}-\d{2}\)\s*$/, '')
		.replace(/\s+lgh\.?\s*\d+\s*$/i, '')
		.trim();
}

/** Maps one card into the common listing model. */
export function mapMkbCard(card: MkbCard, page?: HomePage): NormalizedListing {
	const sizeTag = card.tags.find((tag) => /\bkvm$/.test(tag));
	const featureTag = card.tags.find((tag) => /Hiss|Balkong|Uteplats/i.test(tag)) ?? '';
	const kind = card.tags[0] && card.tags[0] !== sizeTag ? card.tags[0] : null;
	const roomsText = card.facts['Antal rum'];
	const available = /(\d{4}-\d{2}-\d{2})/.exec(card.facts['Ledig fr.o.m'] ?? '')?.[1] ?? null;
	const rent = leadingNumber(card.facts['Hyra per månad']);

	const description =
		[
			kind && kind !== 'Lägenhet' ? kind : null,
			card.newBuild ? 'Nyproduktion' : null,
			roomsText ?? null,
			featureTag || null,
			card.area ? `Område: ${card.area}` : null
		]
			.filter(Boolean)
			.join('\n') || null;

	return {
		external_id: card.id,
		url: new URL(card.path, BASE_URL).toString(),
		posted_at: null,
		title: [kind, roomsText].filter(Boolean).join(', ') || null,
		description,
		address: streetAddress(card.heading),
		area: 'Malmö',
		lat: card.lat,
		lng: card.lng,
		// Lägenhet, Senior and Studentlägenhet are all flats.
		type: 'apartment',
		rooms: leadingNumber(roomsText),
		size_m2: leadingNumber(sizeTag),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		// The site's own filter: a flat without the tag has neither.
		balcony: /Balkong|Uteplats/i.test(featureTag),
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: available,
		available_to: null,
		closes_at: null,
		contract_type: 'first_hand',
		furnished: false,
		images: allPhotos(card, page),
		raw: { ...card, ...(page && { page, floorPlans: page.floorPlans }) }
	};
}

export const createMkbFastighet = ({ pauseMs }: { pauseMs: number }): SourceAdapter => ({
	name: 'mkb_fastighets_ab',
	// Runs for areas that turned it on. MKB lets homes in Malmö only; the
	// radius filter in scoring decides what is shown.
	keyFor: landlordKey('mkb_fastighets_ab'),
	reusesSaved: true,
	async fetchListings(_key, fetcher, saved) {
		const response = await fetcher(`${BASE_URL}${LIST_PATH}`, {
			headers: { accept: 'text/html', 'user-agent': USER_AGENT }
		});
		if (!response.ok) throw new Error(`MKB answered HTTP ${response.status}`);
		const html = await response.text();
		const cards = parseMkbPage(html);
		// The page always shows its result count; no cards at all means the page changed.
		if (cards.length === 0 && !/(^|[^\d])0\s+Resultat/.test(html)) {
			throw new Error('MKB: no vacancies found on the page (layout changed?)');
		}
		const pages = await readHomePages({
			homes: cards.map((card) => ({ id: card.id, url: new URL(card.path, BASE_URL).toString() })),
			saved,
			fetcher,
			parse: parseMkbHomePage,
			pauseMs
		});
		return cards.map((card) => mapMkbCard(card, pages.get(card.id)));
	}
});

export const mkbFastighet = createMkbFastighet({ pauseMs: 1000 });
