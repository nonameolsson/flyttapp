import type { Landlord } from '#lib/landlords.ts';
import { parsePastedListing } from '#lib/listings/text.ts';
import type { FetchedSourceName } from '#lib/supabase/database.types.ts';
import { blockKey } from '#lib/vacancy-page-change.ts';
import { USER_AGENT, landlordKey, type NormalizedListing, type SourceAdapter } from './types.ts';

/**
 * A landlord's vacancy page, read as text (spec 5, 7.10). Small landlords
 * often list their vacancies as a few paragraphs ("2 rum och kök på
 * Påhittegatan 4B, 54 kvm, 10 300 kr i varmhyra, ledig 1 februari"), which a
 * dedicated adapter would read no better. An admin stores the page's address
 * on the landlord (`landlord.vacancy_url`); each hourly run then reads it once
 * and turns every paragraph that names a rent and a size or number of rooms
 * into a listing, with the same text reader as pasted Facebook posts.
 *
 * Before an admin turns this on for a landlord, the landlord's robots.txt and
 * terms must allow it (docs/landlord-adapters.md, step 1). The listings are
 * saved with the landlord's id as their source.
 */

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	ndash: '–',
	mdash: '—',
	aring: 'å',
	auml: 'ä',
	ouml: 'ö',
	Aring: 'Å',
	Auml: 'Ä',
	Ouml: 'Ö',
	eacute: 'é'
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
		return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? match;
	});
}

const BLOCK_TAGS =
	'p|div|li|ul|ol|br|h[1-6]|tr|td|th|table|section|article|main|aside|blockquote|dd|dt|figure|figcaption|hr';

/**
 * The page's text in blocks (paragraphs, list items, headings), without
 * scripts, styles, navigation, header and footer.
 */
export function pageBlocks(html: string): string[] {
	const body = html
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/<(script|style|noscript|template|svg|head|nav|header|footer)\b[\s\S]*?<\/\1>/gi, ' ')
		.replace(new RegExp(`</?(?:${BLOCK_TAGS})\\b[^>]*>`, 'gi'), '\n')
		.replace(/<[^>]*>/g, ' ');
	return decodeEntities(body)
		.split('\n')
		.map((line) => line.replace(/\s+/g, ' ').trim())
		.filter((line) => line !== '');
}

/** Whether a block reads like one home: a monthly rent and a size or number of rooms. */
function looksLikeHome(block: string): boolean {
	const text = block.toLowerCase();
	const rent = /\d[\d\s.\u00a0]{2,}\s?(?:kr|sek|:-)/.test(text);
	const shape = /\d\s?(?:kvm|m2|m²|rum|rok|r\.o\.k)\b|\b\d:a\b/.test(text);
	return rent && shape && block.length <= 1500;
}

const STREET = /(\p{Lu}[\p{L}-]*(?:\s+\p{Lu}[\p{L}-]*)*)\s+(\d{1,4}(?:\s?[A-Z]\b)?)/gu;
const STREET_ENDING =
	/(?:gatan|gata|vägen|väg|torget|torg|gränd|gränden|backe|backen|stigen|allé|allén|plan|platsen|plats|leden|stråket|esplanaden|promenaden|parken|ringen|tvärgatan)$/i;

/** The first street address in a text: "Gamla Torget 4B", "Kapellgatan 9". */
export function findAddress(text: string): string | null {
	for (const match of text.matchAll(STREET)) {
		const name = match[1].trim();
		if (STREET_ENDING.test(name)) return `${name} ${match[2].replace(/\s+/g, '')}`;
	}
	return null;
}

/** A short, stable hash for text without an address (FNV-1a, 32 bits). */
function hash(text: string): string {
	let h = 0x811c9dc5;
	for (const char of text) {
		h ^= char.codePointAt(0)!;
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(36);
}

/**
 * The id of a home on the page. Built from the address, rooms and size, so
 * it stays the same when the landlord edits the rest of the text; text
 * without an address falls back to a hash of the text.
 */
function externalId(
	address: string | null,
	rooms: number | null,
	size: number | null,
	block: string
) {
	if (!address) return `text-${hash(block.toLowerCase().replace(/\s+/g, ' '))}`;
	const key = address
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	return [key, rooms ?? '', size ?? ''].join('_');
}

/** The first clause of a block as its title: "2 rum och kök på Gamla Torget 4B". */
function titleOf(block: string): string {
	const first = block.split(/[,.;]\s/)[0].trim();
	return first.length <= 90 ? first : `${first.slice(0, 87).trim()}…`;
}

/** Longest page text kept for comparison with the next read (as the database allows). */
export const MAX_PAGE_TEXT = 20_000;

/**
 * The text a fingerprint is made from, as the page writes it: one block per
 * line, outside the homes read from it (issue #160). Kept with the
 * fingerprint, so a change can be described by comparing it with the
 * previous read.
 */
export function pageText(html: string): string {
	const text = pageBlocks(html)
		.filter((block) => !looksLikeHome(block))
		.join('\n');
	return text.length > MAX_PAGE_TEXT ? text.slice(0, MAX_PAGE_TEXT) : text;
}

/**
 * A fingerprint of a vacancy page's text outside the homes read from it
 * (issue #51). When it changes and no new listing came from the same read,
 * the landlord may have written a vacancy the reader cannot see, and the
 * households that follow it are told. Home paragraphs are left out, so an
 * edited rent or a home taken down does not count as a change; so are dates
 * and times, which many pages print as "updated" stamps.
 */
export function pageFingerprint(html: string): string {
	const text = pageBlocks(html)
		.filter((block) => !looksLikeHome(block))
		.map(blockKey)
		.filter((block) => block !== '')
		.join('\n');
	// Two hashes of the text together, so a change is never missed by a collision in practice.
	return `${hash(text)}-${hash([...text].reverse().join(''))}-${text.length.toString(36)}`;
}

/** Every home on a vacancy page, in the common listing model. */
export function parseVacancyPage(
	html: string,
	landlord: Pick<Landlord, 'municipality'>,
	pageUrl: string,
	today = new Date()
): NormalizedListing[] {
	const byId = new Map<string, NormalizedListing>();
	for (const block of pageBlocks(html).filter(looksLikeHome)) {
		const read = parsePastedListing(block, today);
		const address = findAddress(block);
		const id = externalId(address, read.rooms, read.size_m2, block);
		if (byId.has(id)) continue;
		byId.set(id, {
			external_id: id,
			url: pageUrl,
			posted_at: null,
			title: titleOf(block),
			description: block,
			address,
			area: landlord.municipality,
			lat: null,
			lng: null,
			type: read.type ?? 'apartment',
			rooms: read.rooms,
			size_m2: read.size_m2,
			rent_sek: read.rent_sek,
			utilities_sek: null,
			balcony: read.balcony,
			garden: read.garden,
			build_year: read.build_year,
			renovation_year: null,
			available_from: read.available_from,
			available_to: null,
			closes_at: null,
			// A landlord's own homes.
			contract_type: 'first_hand',
			furnished: read.furnished,
			images: [],
			raw: { text: block }
		});
	}
	return [...byId.values()];
}

/** The source for one landlord's vacancy page. */
export function vacancyPageAdapter(landlord: Landlord & { vacancy_url: string }): SourceAdapter {
	const name = landlord.id as FetchedSourceName;
	let fingerprint: string | null = null;
	let text: string | null = null;
	return {
		name,
		keyFor: landlordKey(name),
		fingerprint: () => fingerprint,
		pageText: () => text,
		async fetchListings(_key, fetcher) {
			fingerprint = null;
			text = null;
			const response = await fetcher(landlord.vacancy_url, {
				headers: { accept: 'text/html', 'user-agent': USER_AGENT }
			});
			if (!response.ok) {
				throw new Error(`${landlord.name}'s vacancy page answered HTTP ${response.status}`);
			}
			const html = await response.text();
			fingerprint = pageFingerprint(html);
			text = pageText(html);
			// No homes on the page is a normal answer: the landlord has none free.
			return parseVacancyPage(html, landlord, landlord.vacancy_url);
		}
	};
}
