import {
	SourceBusy,
	MAX_PHOTOS,
	USER_AGENT,
	isoDate,
	municipalityKey,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Fastighets AB Balder (spec 5), a private landlord in about 40
 * municipalities: first-hand rentals, let by days in its own queue.
 *
 * "Lediga lägenheter" on balder.se takes a municipality in its address and
 * holds the homes it shows, 12 a page, as JSON in the page. The adapter reads
 * an area's municipality only, never the whole country, and then each new
 * home's own page once, for its text, balcony and who it is for. A saved home
 * keeps what its page said, while rent and dates come fresh from the list. A
 * run sends at most MAX_REQUESTS requests per municipality; new homes beyond
 * that are read in later runs.
 *
 * Checked 2026-12-24: robots.txt allows everything and says that all crawlers
 * are let in on purpose. The site's terms (/om-oss/allmanna-villkor) are for
 * people with an account in the queue and say nothing about automated reading;
 * they forbid overloading the service. The homes need no login.
 */

const BASE_URL = 'https://www.balder.se';
const MAX_REQUESTS = 10;
/** Leaves room for some new homes in every run. */
const MAX_PAGES = 8;

/**
 * The municipalities Balder lets homes in, by county as its site writes it: the
 * site's filter needs both. The municipalities with a page of their own under
 * /lediga-lagenheter on 2026-12-24. A new one goes both here and in the
 * landlord's `municipalities` in the catalog.
 */
const MUNICIPALITIES: Record<string, string[]> = {
	stockholm: [
		'botkyrka',
		'haninge',
		'huddinge',
		'järfälla',
		'nacka',
		'nykvarn',
		'nynäshamn',
		'sollentuna',
		'stockholm',
		'sundbyberg',
		'södertälje',
		'täby',
		'upplands-bro'
	],
	'västra götaland': [
		'ale',
		'alingsås',
		'borås',
		'göteborg',
		'kungälv',
		'lerum',
		'mariestad',
		'mölndal',
		'skövde',
		'trollhättan',
		'uddevalla',
		'vänersborg'
	],
	skåne: ['helsingborg', 'kävlinge', 'lund', 'malmö', 'åstorp', 'ängelholm'],
	dalarna: ['borlänge', 'falun'],
	gävleborg: ['gävle'],
	halland: ['kungsbacka'],
	kronoberg: ['växjö'],
	uppsala: ['uppsala'],
	värmland: ['karlstad'],
	västernorrland: ['sundsvall'],
	västmanland: ['västerås'],
	östergötland: ['linköping', 'norrköping']
};

const COUNTY_OF = new Map(
	Object.entries(MUNICIPALITIES).flatMap(([county, names]) => names.map((name) => [name, county]))
);

/** One home in the list, as far as the adapter uses it. */
export type BalderHit = {
	/** "market_object" for a home; a new building's own page is "projects". */
	collection?: string;
	slug?: string;
	title?: string;
	heading?: string | null;
	street?: string;
	city?: string;
	territory?: string;
	/** The municipality as "stockholm > botkyrka". */
	location?: { municipality?: string };
	geolocation?: [number, number];
	numberOfRooms?: number[];
	size?: number[];
	rentOrFee?: number[];
	floor?: number;
	elevator?: boolean;
	/** The move-in date, or words such as "Sommaren 2027". */
	access?: string;
	/** Seconds since 1970. */
	publishedAt?: number;
	images?: { url?: string }[];
};

/** What a home's own page adds to the list. The contact person there is never kept. */
export type BalderDetails = {
	/** "Standard" or null for anyone; "Studentboende" or "Seniorboende". */
	audience: string | null;
	balcony: boolean | null;
	patio: boolean | null;
	/** What the rent includes, in Swedish. */
	included: string[];
	description: string | null;
	surroundings: string | null;
};

/** A listing's raw record. */
export type BalderRecord = { home: BalderHit; details: BalderDetails };

/** The end of the JSON object or array that starts at `start`, or -1 when it never closes. */
function jsonEnd(text: string, start: number): number {
	let depth = 0;
	let quoted = false;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '\\') i++;
			else if (char === '"') quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === '{' || char === '[') depth++;
		else if ((char === '}' || char === ']') && --depth === 0) return i + 1;
	}
	return -1;
}

export type BalderPage = { homes: BalderHit[]; pages: number };

/** The homes a list page shows and how many pages there are; null when the page has changed. */
export function parseBalderList(html: string): BalderPage | null {
	const marker = html.indexOf('InstantSearchInitialResults');
	const start = marker === -1 ? -1 : html.indexOf('{', marker);
	const end = start === -1 ? -1 : jsonEnd(html, start);
	if (end === -1) return null;
	try {
		const indexes = JSON.parse(html.slice(start, end)) as Record<
			string,
			{ results?: { hits?: BalderHit[]; nbPages?: number }[] }
		>;
		const result = Object.values(indexes)[0]?.results?.[0];
		if (!Array.isArray(result?.hits) || typeof result.nbPages !== 'number') return null;
		return { homes: result.hits, pages: result.nbPages };
	} catch {
		return null;
	}
}

/** The data a page sends to its scripts, which comes in pieces, each a quoted string. */
function pageData(html: string): string {
	let data = '';
	for (const match of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
		try {
			data += JSON.parse(match[1]) as string;
		} catch {
			// A piece that is not text is not needed.
		}
	}
	return data;
}

/** A long text is sent on its own as "74:T<length in bytes, hex>,<text>" and named "$74" where it belongs. */
function resolveText(data: string, value: unknown): string | null {
	const text = str(value);
	const id = /^\$([0-9a-f]+)$/.exec(text ?? '')?.[1];
	if (!id) return text;
	const row = new RegExp(`(?<![0-9a-f])${id}:T([0-9a-f]+),`).exec(data);
	if (!row) return null;
	const length = parseInt(row[1], 16);
	const start = row.index + row[0].length;
	// A character is at least one byte, so this slice holds the whole text.
	const bytes = new TextEncoder().encode(data.slice(start, start + length)).slice(0, length);
	return new TextDecoder().decode(bytes);
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	'#39': "'",
	nbsp: ' '
};

/** Text with its line breaks kept and other markup removed. */
function plainText(html: string | null): string | null {
	if (!html) return null;
	return str(
		html
			.replace(/\s+/g, ' ')
			.replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n')
			.replace(/<[^>]*>/g, '')
			.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_match, name: string) => ENTITIES[name])
			.replace(/ *\n */g, '\n')
			.replace(/\n{3,}/g, '\n\n')
	);
}

const INCLUDED: [key: string, label: string][] = [
	['heat', 'värme'],
	['water', 'vatten'],
	['electricity', 'el'],
	['broadband', 'bredband'],
	['tv', 'tv']
];

/** Reads a home's own page; null when its data is not there. */
export function parseBalderHome(html: string): BalderDetails | null {
	const data = pageData(html);
	const marker = data.indexOf('"target_audience":');
	// The object around the marker: the nearest one before it that closes after it.
	for (let start = marker; start > 0;) {
		start = data.lastIndexOf('{', start - 1);
		if (start === -1) return null;
		const end = jsonEnd(data, start);
		if (end <= marker) continue;
		let home: Record<string, unknown>;
		try {
			home = JSON.parse(data.slice(start, end)) as Record<string, unknown>;
		} catch {
			continue;
		}
		const yes = (key: string) => (typeof home[key] === 'boolean' ? home[key] : null);
		const texts = Array.isArray(home.translations)
			? (home.translations as Record<string, unknown>[]).find((t) => t?.languages_code === 'sv')
			: undefined;
		return {
			audience: str(home.target_audience),
			balcony: yes('balcony'),
			patio: yes('patio'),
			included: INCLUDED.filter(([key]) => home[key] === true).map(([, label]) => label),
			description: plainText(resolveText(data, texts?.description)),
			surroundings: plainText(resolveText(data, texts?.surroundings))
		};
	}
	return null;
}

/** "TUMBA" gives "Tumba"; a name already in lower case is left alone. */
function townName(value: string | undefined): string | null {
	const name = str(value);
	if (!name || name !== name.toUpperCase()) return name;
	return name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (match) => match.toUpperCase());
}

/** The photo as Balder's own pages show it; the original can be several MB. */
function photo(address: string): string {
	return `${BASE_URL}/_next/image?url=${encodeURIComponent(address)}&w=1280&q=75`;
}

/** Maps one home into the common listing model. */
export function mapBalderHome({ home, details }: BalderRecord): NormalizedListing {
	const area = townName(home.city);
	const territory = str(home.territory);
	const description =
		[
			details.description,
			details.surroundings,
			[
				typeof home.floor === 'number' ? `Våning: ${home.floor}` : null,
				typeof home.elevator === 'boolean' ? `Hiss: ${home.elevator ? 'Ja' : 'Nej'}` : null,
				details.included.length > 0 ? `Ingår i hyran: ${details.included.join(', ')}` : null,
				territory && territory.toLowerCase() !== area?.toLowerCase() ? `Område: ${territory}` : null
			]
				.filter(Boolean)
				.join('\n')
		]
			.filter(Boolean)
			.join('\n\n') || null;
	const lat = num(home.geolocation?.[0]);
	const lng = num(home.geolocation?.[1]);
	// Zeroes stand for a position that was never filled in.
	const placed = Boolean(lat && lng);
	const published = num(home.publishedAt);

	return {
		external_id: home.slug ?? '',
		url: `${BASE_URL}/bostader/${home.slug}`,
		posted_at: published ? new Date(published * 1000).toISOString() : null,
		title: str(home.heading) ?? str(home.title),
		description,
		address: str(home.street),
		area,
		lat: placed ? lat : null,
		lng: placed ? lng : null,
		type: 'apartment',
		rooms: num(home.numberOfRooms?.[0]),
		size_m2: num(home.size?.[0]),
		rent_sek: num(home.rentOrFee?.[0]),
		utilities_sek: null,
		balcony: details.balcony,
		garden: details.patio,
		build_year: null,
		renovation_year: null,
		available_from: isoDate(home.access),
		available_to: null,
		closes_at: null,
		contract_type: 'first_hand',
		furnished: false,
		images: (home.images ?? [])
			.map((image) => image.url)
			.filter((url): url is string => typeof url === 'string' && url.startsWith('https://'))
			.slice(0, MAX_PHOTOS)
			.map(photo),
		raw: { home, details }
	};
}

/** Only what `BalderHit` names: the site's record also repeats every field for its search. */
function pick(hit: BalderHit): BalderHit {
	return {
		slug: hit.slug,
		title: hit.title,
		heading: hit.heading,
		street: hit.street,
		city: hit.city,
		territory: hit.territory,
		location: { municipality: hit.location?.municipality },
		geolocation: hit.geolocation,
		numberOfRooms: hit.numberOfRooms,
		size: hit.size,
		rentOrFee: hit.rentOrFee,
		floor: hit.floor,
		elevator: hit.elevator,
		access: hit.access,
		publishedAt: hit.publishedAt,
		images: hit.images?.slice(0, MAX_PHOTOS).map(({ url }) => ({ url }))
	};
}

function municipalityOf(home: BalderHit): string | undefined {
	return home.location?.municipality?.split(' > ').at(-1);
}

function listPath(municipality: string, page: number): string {
	const county = COUNTY_OF.get(municipality);
	// Balder writes Stockholm's county in two ways.
	const counties = county === 'stockholm' ? [county, 'stockholms län'] : [county];
	const query = new URLSearchParams({ page: String(page) });
	counties.forEach((name, i) =>
		query.set(
			`locationRefinements[location][location.municipality][${i}]`,
			`${name} > ${municipality}`
		)
	);
	return `/lediga-lagenheter?${query}`;
}

function savedDetails(value: unknown): BalderDetails | null {
	const details = (value as Partial<BalderRecord> | null | undefined)?.details;
	return details && Array.isArray(details.included) ? details : null;
}

export function createBalder({ pauseMs }: { pauseMs: number }): SourceAdapter {
	const byMunicipality = municipalityKey('balder');

	return {
		name: 'balder',
		keyFor: (area) => {
			const key = byMunicipality(area);
			return key && COUNTY_OF.has(key) ? key : null;
		},
		reusesSaved: true,
		async fetchListings(key, fetcher, saved) {
			let requests = 0;
			const get = async (path: string) => {
				if (requests++ > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
				const response = await fetcher(`${BASE_URL}${path}`, {
					headers: { accept: 'text/html', 'user-agent': USER_AGENT }
				});
				if (response.status === 429) throw new SourceBusy('Balder asked to slow down (HTTP 429)');
				return response;
			};

			// By id, as a home can move to the next page between two requests.
			const homes = new Map<string, BalderHit>();
			for (let page = 1, pages = 1; page <= pages; page++) {
				const response = await get(listPath(key, page));
				if (!response.ok) throw new Error(`Balder answered HTTP ${response.status}`);
				const list = parseBalderList(await response.text());
				if (!list) throw new Error('Balder: no list of homes on the page (layout changed?)');
				// Without its filter the page lists the whole country.
				if (list.homes.some((home) => municipalityOf(home) !== key)) {
					throw new Error('Balder: the list is not only of this municipality (filter changed?)');
				}
				// Reading only some pages would mark the homes on the others as removed.
				if (list.pages > MAX_PAGES) throw new Error(`Balder: ${list.pages} pages is too many`);
				pages = list.pages;
				for (const home of list.homes) {
					if (home.collection === 'market_object' && home.slug) homes.set(home.slug, pick(home));
				}
			}

			const listings: NormalizedListing[] = [];
			for (const [id, home] of homes) {
				let details = savedDetails(saved?.get(id));
				if (!details) {
					// Leaving a new home out is harmless: only saved ones can be marked removed.
					if (requests >= MAX_REQUESTS) continue;
					const response = await get(`/bostader/${encodeURIComponent(id)}`);
					// Let out since the list was read.
					if (response.status === 404 || response.status === 410) continue;
					if (!response.ok) throw new Error(`Balder answered HTTP ${response.status}`);
					details = parseBalderHome(await response.text());
					if (!details) throw new Error(`Balder: no data on the page of ${id} (layout changed?)`);
				}
				// These are not saved, so their pages are read again; Balder has very few.
				if (/student|senior/i.test(details.audience ?? '')) continue;
				listings.push(mapBalderHome({ home, details }));
			}
			return listings;
		}
	};
}

export const balder = createBalder({ pauseMs: 500 });
