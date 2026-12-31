import {
	SourceBusy,
	USER_AGENT,
	landlordKey,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * HKM (spec 5), Simrishamn's private landlord: first-hand rentals. The
 * "Lediga lägenheter" page on hkm.nu links to one page per vacant flat, and
 * each flat page holds a fact list (rooms, size, rent, balcony), a short
 * text, the photos and the coordinates of its map. The adapter reads the list
 * page and then each flat page the first time the flat is seen; later runs
 * reuse the saved record, so a quiet hour is one request. At most
 * MAX_NEW_PER_RUN flat pages are read a run, with a pause between requests.
 * Rent changes on a flat already saved are not picked up.
 *
 * Checked 2026-12-19: robots.txt disallows only /wp-admin/ (admin-ajax.php is
 * allowed); the site publishes no terms of use or privacy page that mention
 * automated reading. Vacancies need no login; the "intresseanmälan" form on
 * each flat page is free. Commercial premises ("Lediga lokaler") are not read.
 */

const BASE_URL = 'https://hkm.nu';
const LIST_PATH = '/lediga-lagenheter/';
const MAX_NEW_PER_RUN = 10;

/** What a flat page says, kept as the listing's raw record. */
export type HkmRecord = {
	slug: string;
	title: string | null;
	/** The short text under the heading, with line breaks as "\n". */
	intro: string | null;
	/** The labelled lines under "Fakta": "Adress", "Antal rum", "Yta", "Hyra", ... */
	facts: Record<string, string>;
	lat: number | null;
	lng: number | null;
	image: string | null;
	/** Every photo on the page; missing in records saved before 2026-12-29. */
	images?: string[];
};

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

function decodeEntities(value: string): string {
	return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
		if (code[0] === '#') {
			const n =
				code[1] === 'x' || code[1] === 'X'
					? parseInt(code.slice(2), 16)
					: parseInt(code.slice(1), 10);
			return Number.isFinite(n) ? String.fromCodePoint(n) : match;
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

/** The slug of every flat the list page links to, in page order. */
export function parseHkmList(html: string): string[] {
	const slugs = new Set<string>();
	for (const m of html.matchAll(/href="(?:https:\/\/hkm\.nu)?\/lagenhet\/([a-z0-9-]+)\/?"/g)) {
		slugs.add(m[1]);
	}
	return [...slugs];
}

/** Every photo on a flat page, the main one first, each in its largest size. */
function readPhotos(html: string, main: string | null): string[] {
	const page = html.slice(Math.max(0, html.indexOf('</head>'))).split('id="intresseanmalan"')[0];
	const found = [
		...page.matchAll(
			/https:\/\/hkm\.nu\/wp-content\/uploads\/[^\s"'<>()]+?\.(?:jpe?g|png|webp)(?=[\s"'<>()&]|$)/gi
		)
	]
		.map(([url]) => decodeEntities(url))
		.filter((url) => !/logo|favicon/i.test(url));
	const all = main ? [main, ...found] : found;
	// WordPress makes smaller copies named "-1024x768": kept only without the original.
	const original = (url: string) => url.replace(/-\d+x\d+(?=\.\w+$)/, '');
	return [...new Set(all.map((url) => (all.includes(original(url)) ? original(url) : url)))];
}

/** Reads one flat page. Null when it has no fact list (not a flat page). */
export function parseHkmPage(slug: string, html: string): HkmRecord | null {
	const factsStart = html.indexOf('id="fakta"');
	if (factsStart === -1) return null;
	const factsHtml = html.slice(factsStart).split('id="intresseanmalan"')[0];
	const facts: Record<string, string> = {};
	for (const m of factsHtml.matchAll(/<div class="[^"]*\bparagraph"[^>]*>([\s\S]*?)<\/div>/g)) {
		const line = text(m[1]);
		const colon = line.indexOf(':');
		if (colon > 0) facts[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
	}
	if (Object.keys(facts).length === 0) return null;

	const title = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1];
	const intro = /<div class="[^"]*\btruncate-text"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1];
	const ogImage = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
	const image = ogImage ? decodeEntities(ogImage) : null;

	let lat: number | null = null;
	let lng: number | null = null;
	const mapJson = /var mapData = (\{[^;]*\});/.exec(html)?.[1];
	if (mapJson) {
		try {
			const map = JSON.parse(mapJson) as { lat?: unknown; lng?: unknown };
			const la = Number(map.lat);
			const ln = Number(map.lng);
			if (Number.isFinite(la) && Number.isFinite(ln) && la !== 0 && ln !== 0) {
				lat = la;
				lng = ln;
			}
		} catch {
			// No coordinates; the listing is still useful.
		}
	}

	return {
		slug,
		title: title ? text(title) || null : null,
		intro: intro
			? decodeEntities(intro.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
					.split('\n')
					.map((line) => line.trim())
					.join('\n')
					.replace(/\n{3,}/g, '\n\n')
					.trim() || null
			: null,
		facts,
		lat,
		lng,
		image,
		images: readPhotos(html, image)
	};
}

/** "8027 SEK/mån" gives 8027; "75 kvm" gives 75; "3 rum och kök" gives 3. */
function leadingNumber(value: string | undefined): number | null {
	const match = /(\d[\d\s]*(?:[.,]\d+)?)/.exec(value ?? '');
	if (!match) return null;
	const n = Number(match[1].replace(/\s/g, '').replace(',', '.'));
	return Number.isFinite(n) ? n : null;
}

function yesNo(value: string | undefined): boolean | null {
	if (!value) return null;
	if (/^ja\b/i.test(value)) return true;
	if (/^nej\b/i.test(value)) return false;
	return null;
}

/** Maps one flat page into the common listing model. */
export function mapHkmRecord(record: HkmRecord): NormalizedListing {
	const f = record.facts;
	const rent = leadingNumber(f['Hyra']);
	const description =
		[
			record.intro,
			f['Våningsplan'] ? `Våning: ${f['Våningsplan']}` : null,
			f['Hiss'] ? `Hiss: ${f['Hiss']}` : null,
			f['Uteplats'] ? `Uteplats: ${f['Uteplats']}` : null
		]
			.filter(Boolean)
			.join('\n\n') || null;

	return {
		external_id: record.slug,
		url: `${BASE_URL}/lagenhet/${record.slug}/`,
		posted_at: null,
		title: record.title,
		description,
		address: f['Adress'] ?? null,
		area: f['Ort'] ?? 'Simrishamn',
		lat: record.lat,
		lng: record.lng,
		type: 'apartment',
		rooms: leadingNumber(f['Antal rum']),
		size_m2: leadingNumber(f['Yta']),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		balcony: yesNo(f['Balkong, terrass, uteplats']),
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		closes_at: null,
		contract_type: 'first_hand',
		furnished: false,
		images: (record.images ?? (record.image ? [record.image] : [])).slice(0, 20),
		raw: record
	};
}

function isRecord(value: unknown): value is HkmRecord {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as HkmRecord).slug === 'string' &&
		typeof (value as HkmRecord).facts === 'object'
	);
}

export function createHkm({ pauseMs }: { pauseMs: number }): SourceAdapter {
	const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));

	return {
		name: 'hkm',
		keyFor: landlordKey('hkm'),
		reusesSaved: true,
		async fetchListings(_key, fetcher, saved) {
			const get = async (path: string) => {
				const response = await fetcher(`${BASE_URL}${path}`, {
					headers: { accept: 'text/html', 'user-agent': USER_AGENT }
				});
				if (response.status === 429) {
					throw new SourceBusy(`HKM asked to slow down (HTTP 429) at ${path}`);
				}
				return response;
			};

			const listResponse = await get(LIST_PATH);
			if (!listResponse.ok) throw new Error(`HKM answered HTTP ${listResponse.status}`);
			const listHtml = await listResponse.text();
			const slugs = parseHkmList(listHtml);
			if (slugs.length === 0) {
				// The page says so in words when nothing is vacant; anything else means a new layout.
				if (/inga lediga|för tillfället|för närvarande/i.test(listHtml)) return [];
				throw new Error('HKM: no vacancies found on the page (layout changed?)');
			}

			const listings: NormalizedListing[] = [];
			let read = 0;
			for (const slug of slugs) {
				const known = saved?.get(slug);
				// One saved with only its main photo is read once more, for the others.
				if (isRecord(known) && (known.images || read >= MAX_NEW_PER_RUN)) {
					listings.push(mapHkmRecord(known));
					continue;
				}
				// New flats beyond this are read in later runs; leaving them out is
				// harmless, since only saved listings can be marked removed.
				if (read >= MAX_NEW_PER_RUN) continue;
				if (read > 0) await pause();
				read++;
				const response = await get(`/lagenhet/${slug}/`);
				// Let out since the list page was read.
				if (response.status === 404 || response.status === 410) continue;
				if (!response.ok) throw new Error(`HKM answered HTTP ${response.status}`);
				const record = parseHkmPage(slug, await response.text());
				if (!record) throw new Error(`HKM: no facts found on ${slug} (layout changed?)`);
				listings.push(mapHkmRecord(record));
			}
			return listings;
		}
	};
}

export const hkm = createHkm({ pauseMs: 1000 });
