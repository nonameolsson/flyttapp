import {
	SourceBusy,
	MAX_PHOTOS,
	USER_AGENT,
	isoDate,
	landlordKey,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Stångåstaden (spec 5), Linköping's municipal housing company: first-hand
 * rentals let by queue points. The "Lediga bostäder" page on stangastaden.se
 * loads its vacancies from a widget service on marknad.stangastaden.se, which
 * answers JSONP with both HTML and a structured record per flat. The adapter
 * asks for the list widget only (one request, every vacancy), then, the first
 * time a flat is seen, for its detail widgets: the last day to apply ("Kan
 * intresseanmälas till ...") and the postal address with the town. Later runs
 * reuse what the detail said, so a quiet hour is one request. At most
 * MAX_NEW_PER_RUN detail requests a run, with a pause between them.
 *
 * Checked 2026-12-20: robots.txt on www.stangastaden.se disallows only site
 * search (/?s=, /search/); marknad.stangastaden.se has no robots.txt. The site
 * publishes no terms of use ("Om webbplatsen" covers cookies, personal data
 * and accessibility only). Vacancies need no login; applying needs an account
 * in their queue. Boio does not carry Stångåstaden's homes.
 *
 * A flat's detail link (`?refid=`) and image ids change on every request, so
 * listings are keyed on the object number, and images keep the address they
 * were first saved with.
 */

const SITE_URL = 'https://www.stangastaden.se';
const WIDGET_URL = 'https://marknad.stangastaden.se/widgets/';
const LIST_WIDGET = 'objektlistabilder@lagenheter';
const DETAIL_WIDGETS = ['objektintresse', 'objektkarta'];
/** The size the site itself asks for; the image service answers 404 without one. */
const IMAGE_SIZE = '&width=750&height=435';
const MAX_NEW_PER_RUN = 10;

/** One flat as the list widget describes it (the fields the adapter reads). */
export type StangastadenObject = {
	objektNr: string;
	adress?: string | null;
	omrade?: string | null;
	typ?: string | null;
	typOvergripande?: string | null;
	yta?: number | null;
	vaning?: string | null;
	antalVaningar?: string | null;
	hiss?: string | null;
	hyra?: string | null;
	byggAr?: string | null;
	ombyggAr?: string | null;
	inflyttningDatum?: string | null;
	inflyttningTidigareDatum?: string | null;
	publiceratDatum?: string | null;
	detaljUrl?: string | null;
	fritext?: string | null;
	bild?: { url?: string | null } | null;
	bilder?: { url?: string | null }[] | null;
	egenskaper?: { beskrivning?: string | null }[] | null;
};

/** What the adapter keeps as a listing's raw record. */
export type StangastadenRecord = {
	object: StangastadenObject;
	/** The last day to apply (YYYY-MM-DD), from the detail widget. */
	closesAt: string | null;
	postalCode: string | null;
	town: string | null;
	images: string[];
	/** How many photos the list had when they were saved; missing before 2026-12-30. */
	photos?: number;
};

type WidgetAnswer = {
	html?: Record<string, unknown>;
	data?: Record<string, unknown>;
};

/** The JSON inside a JSONP answer (`callback({...});`). Null when it is not one. */
export function parseJsonp(body: string): WidgetAnswer | null {
	const match = /^[\s;]*[\w$.]+\(([\s\S]*)\)[\s;]*$/.exec(body);
	if (!match) return null;
	try {
		const value: unknown = JSON.parse(match[1]);
		return typeof value === 'object' && value !== null ? value : null;
	} catch {
		return null;
	}
}

function isObject(value: unknown): value is StangastadenObject {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as StangastadenObject).objektNr === 'string' &&
		(value as StangastadenObject).objektNr.trim() !== ''
	);
}

/** The flats in a list widget answer, or null when the answer has no list (a new layout). */
export function parseStangastadenList(answer: WidgetAnswer): StangastadenObject[] | null {
	const list = answer.data?.[LIST_WIDGET];
	if (!Array.isArray(list)) return null;
	return list.filter(isObject);
}

/** What the detail widgets add: the last day to apply and the postal address. */
export function parseStangastadenDetail(
	answer: WidgetAnswer
): Pick<StangastadenRecord, 'closesAt' | 'postalCode' | 'town'> {
	const interest = answer.html?.['objektintresse'];
	const closes =
		typeof interest === 'string'
			? /intresseanm[äa]las till (\d{4}-\d{2}-\d{2})/i.exec(interest)?.[1]
			: undefined;

	// "Barnhemsgatan+1%2C+58230%2C+Link%C3%B6ping": street, postal code, town.
	let postalCode: string | null = null;
	let town: string | null = null;
	const map = answer.data?.['objektkarta'];
	if (typeof map === 'string') {
		try {
			const parts = decodeURIComponent(map.replace(/\+/g, ' '))
				.split(',')
				.map((part) => part.trim());
			if (parts.length >= 3) {
				postalCode = /^\d{3} ?\d{2}$/.test(parts[1]) ? parts[1] : null;
				town = parts[2] || null;
			}
		} catch {
			// A malformed address; the listing is still useful.
		}
	}
	return { closesAt: closes ?? null, postalCode, town };
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

/** Plain text from the free text's HTML, keeping paragraph breaks. */
export function plainText(html: string): string {
	return html
		.replace(/<\/?br\s*\/?>/gi, '\n')
		.replace(/<\/(p|h\d|li|div)>/gi, '\n')
		.replace(/<[^>]*>/g, '')
		.replace(/&(#\d+|[a-z]+);/gi, (match, code: string) =>
			code[0] === '#' ? String.fromCodePoint(Number(code.slice(1))) : (ENTITIES[code] ?? match)
		)
		.split('\n')
		.map((line) => line.replace(/\s+/g, ' ').trim())
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** "8 897" gives 8897; "3 rum" gives 3. */
function leadingNumber(value: string | null | undefined): number | null {
	const match = /(\d[\d\s]*(?:[.,]\d+)?)/.exec(value ?? '');
	if (!match) return null;
	const n = Number(match[1].replace(/\s/g, '').replace(',', '.'));
	return Number.isFinite(n) ? n : null;
}

function year(value: string | null | undefined): number | null {
	const n = leadingNumber(value);
	return n !== null && n >= 1000 && n < 2200 ? n : null;
}

/** "3 RUM KÖK" gives "3 rum kök". */
function typeText(value: string | null | undefined): string | null {
	const text = str(value);
	return text ? text.toLowerCase() : null;
}

/** The image addresses of a flat as the list answers them, sized so the service serves them. */
export function imageUrls(object: StangastadenObject): string[] {
	// `bild` is the first of `bilder` again, under an address of its own.
	const all = object.bilder?.length ? object.bilder : [object.bild];
	const urls = all
		.map((image) => image?.url)
		.map((url) => str(url))
		.filter((url): url is string => url !== null && url.startsWith('https://'));
	return [...new Set(urls)]
		.slice(0, MAX_PHOTOS)
		.map((url) => (url.includes('width=') ? url : `${url}${IMAGE_SIZE}`));
}

/** Maps one flat into the common listing model. */
export function mapStangastadenRecord(record: StangastadenRecord): NormalizedListing {
	const o = record.object;
	const features = (o.egenskaper ?? [])
		.map((feature) => str(feature.beskrivning))
		// "Hiss" has its own line below.
		.filter((text): text is string => text !== null && !/^hiss$/i.test(text));
	// The floor is a number, "MA" (markplan, the ground floor) or "Radhus" (a terraced house).
	const terraced = /^radhus$/i.test(o.vaning?.trim() ?? '');
	const floor = terraced ? null : /^ma$/i.test(o.vaning?.trim() ?? '') ? 'markplan' : str(o.vaning);
	const floors = str(o.antalVaningar);
	const description =
		[
			o.fritext ? plainText(o.fritext) || null : null,
			str(o.omrade) ? `Område: ${str(o.omrade)}` : null,
			floor ? `Våning: ${floors ? `${floor} av ${floors}` : floor}` : null,
			str(o.hiss) ? `Hiss: ${str(o.hiss)}` : null,
			features.length > 0 ? features.join(', ') : null
		]
			.filter(Boolean)
			.join('\n\n') || null;
	const rent = leadingNumber(o.hyra);
	const street = str(o.adress);
	const type = typeText(o.typ);
	const detail = str(o.detaljUrl);

	return {
		external_id: o.objektNr.trim(),
		url: detail?.startsWith('/') ? `${SITE_URL}${detail}` : `${SITE_URL}/sokledigt/ledigabostader/`,
		posted_at: isoDate(o.publiceratDatum),
		title: [type, street].filter(Boolean).join(', ') || null,
		description,
		address: street
			? [street, [record.postalCode, record.town].filter(Boolean).join(' ')]
					.filter(Boolean)
					.join(', ')
			: null,
		area: record.town ?? 'Linköping',
		lat: null,
		lng: null,
		type: terraced ? 'house' : 'apartment',
		rooms: leadingNumber(o.typOvergripande ?? o.typ),
		size_m2: num(o.yta),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		balcony: features.some((feature) => /balkong/i.test(feature)) ? true : null,
		garden: features.some((feature) => /uteplats|trädgård/i.test(feature)) ? true : null,
		build_year: year(o.byggAr),
		renovation_year: year(o.ombyggAr),
		available_from: isoDate(o.inflyttningDatum ?? o.inflyttningTidigareDatum),
		available_to: null,
		closes_at: record.closesAt,
		contract_type: 'first_hand',
		furnished: false,
		images: record.images,
		raw: record
	};
}

function isRecord(value: unknown): value is StangastadenRecord {
	return (
		typeof value === 'object' &&
		value !== null &&
		isObject((value as StangastadenRecord).object) &&
		Array.isArray((value as StangastadenRecord).images)
	);
}

function widgetUrl(widgets: string[], refid?: string): string {
	const params = new URLSearchParams();
	if (refid) params.set('refid', refid);
	params.set('callback', 'flyttapp');
	for (const widget of widgets) params.append('widgets[]', widget);
	return `${WIDGET_URL}?${params}`;
}

export function createStangastaden({ pauseMs }: { pauseMs: number }): SourceAdapter {
	const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));

	return {
		name: 'stangastaden',
		keyFor: landlordKey('stangastaden'),
		reusesSaved: true,
		async fetchListings(_key, fetcher, saved) {
			const get = async (url: string): Promise<Response> => {
				const response = await fetcher(url, {
					headers: { accept: 'text/javascript, */*', 'user-agent': USER_AGENT }
				});
				if (response.status === 429) {
					throw new SourceBusy('Stångåstaden asked to slow down (HTTP 429)');
				}
				return response;
			};

			const listResponse = await get(widgetUrl([LIST_WIDGET]));
			if (!listResponse.ok) throw new Error(`Stångåstaden answered HTTP ${listResponse.status}`);
			const answer = parseJsonp(await listResponse.text());
			const objects = answer ? parseStangastadenList(answer) : null;
			// An empty list is fine (nothing vacant); a missing one means a new layout.
			if (!objects)
				throw new Error('Stångåstaden: no vacancy list in the answer (layout changed?)');

			const listings: NormalizedListing[] = [];
			let read = 0;
			for (const object of objects) {
				const known = saved?.get(object.objektNr.trim());
				if (isRecord(known)) {
					// Fresh rent, dates and link from the list; the rest as first saved. The
					// photos' addresses change every time, so new ones are taken only when
					// their number has changed.
					const images = imageUrls(object);
					const changed = images.length > 0 && images.length !== known.photos;
					listings.push(
						mapStangastadenRecord({
							...known,
							object,
							...(changed ? { images, photos: images.length } : {})
						})
					);
					continue;
				}
				// New flats beyond this are read in later runs; leaving them out is
				// harmless, since only saved listings can be marked removed.
				if (read >= MAX_NEW_PER_RUN) continue;
				const refid = /[?&]refid=([0-9a-f]+)/i.exec(object.detaljUrl ?? '')?.[1];
				let detail: Pick<StangastadenRecord, 'closesAt' | 'postalCode' | 'town'> = {
					closesAt: null,
					postalCode: null,
					town: null
				};
				if (refid) {
					if (read > 0) await pause();
					read++;
					const response = await get(widgetUrl(DETAIL_WIDGETS, refid));
					// Let out since the list was read.
					if (response.status === 404 || response.status === 410) continue;
					if (!response.ok) throw new Error(`Stångåstaden answered HTTP ${response.status}`);
					const detailAnswer = parseJsonp(await response.text());
					if (detailAnswer) detail = parseStangastadenDetail(detailAnswer);
				}
				const images = imageUrls(object);
				listings.push(mapStangastadenRecord({ object, ...detail, images, photos: images.length }));
			}
			return listings;
		}
	};
}

export const stangastaden = createStangastaden({ pauseMs: 1000 });
