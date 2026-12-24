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
 * Bostadsförmedlingen i Stockholm (spec 5), the city's housing agency: homes
 * from municipal and private landlords in and around Stockholm county, let by
 * time in its queue. Not a landlord, but it is turned on per area like one, so
 * it has a row in the landlord catalog.
 *
 * Reads the JSON that the page "Lediga bostäder" loads: every ad in one
 * request. An area gets the homes in its own municipality only; areas in
 * several municipalities share the answer for a few minutes, so an hourly run
 * is one request.
 *
 * Homes only some people may rent (student, youth and senior homes) are left
 * out. The list has no landlord name, photos, free text or move-in date; those
 * are on each home's page, which is not read.
 *
 * Checked 2026-12-24: the site has no robots.txt (404) and publishes no terms
 * for using it; its queue rules and its page on personal data say nothing
 * about automated reading. The list needs no login; applying needs a place in
 * the queue (200 kr a year).
 */

export const BOSTADSFORMEDLINGEN = 'bostadsformedlingen_stockholm';

const BASE_URL = 'https://bostad.stockholm.se';
const LIST_URL = `${BASE_URL}/AllaAnnonser/`;
/** How long an answer serves the other municipalities of the same run. */
const SHARED_MS = 5 * 60_000;

/** One ad as the list describes it (the fields the adapter reads). */
export type BostadsformedlingenAd = {
	LagenhetId: number;
	Url?: string | null;
	Kommun?: string | null;
	Stadsdel?: string | null;
	Gatuadress?: string | null;
	Vaning?: number | null;
	/** How many homes the ad covers; a new building's ad can hold several. */
	Antal?: number | null;
	AntalRum?: number | null;
	LagstaAntalRum?: number | null;
	HogstaAntalRum?: number | null;
	Yta?: number | null;
	LagstaYtan?: number | null;
	HogstaYtan?: number | null;
	Hyra?: number | null;
	LagstaHyran?: number | null;
	HogstaHyran?: number | null;
	AnnonseradFran?: string | null;
	AnnonseradTill?: string | null;
	Inflyttningsdatum?: string | null;
	KoordinatLatitud?: number | null;
	KoordinatLongitud?: number | null;
	Balkong?: boolean | null;
	Hiss?: boolean | null;
	Nyproduktion?: boolean | null;
	BostadSnabbt?: boolean | null;
	BehallerKotid?: boolean | null;
	Student?: boolean | null;
	Ungdom?: boolean | null;
	Senior?: boolean | null;
	Korttid?: boolean | null;
	Hyresradhus?: boolean | null;
	/** Queue years for similar homes let in the last twelve months. */
	LiknadeLagenhetStatistik?: { KotidFordelningQ1?: number | null } | null;
};

function isAd(value: unknown): value is BostadsformedlingenAd {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as BostadsformedlingenAd).LagenhetId === 'number'
	);
}

/** Whether anyone in the queue may rent it: not a student, youth or senior home. */
export function forEveryone(ad: BostadsformedlingenAd): boolean {
	return !ad.Student && !ad.Ungdom && !ad.Senior;
}

const kronor = (value: number) =>
	String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** "24–30 m²", or null when the ad gives no range. */
function range(
	low: number | null,
	high: number | null,
	unit: string,
	format: (value: number) => string = (value) => String(value).replace('.', ',')
): string | null {
	if (low === null || high === null || low === high) return null;
	return `${format(low)}–${format(high)} ${unit}`;
}

/** The facts the list holds that have no field of their own, one per line. */
function describe(ad: BostadsformedlingenAd): string | null {
	const count = num(ad.Antal) ?? 1;
	const ranges = [
		range(num(ad.LagstaAntalRum), num(ad.HogstaAntalRum), 'rum'),
		range(num(ad.LagstaYtan), num(ad.HogstaYtan), 'm²'),
		range(num(ad.LagstaHyran), num(ad.HogstaHyran), 'kr/mån', kronor)
	].filter((text): text is string => text !== null);
	const years = num(ad.LiknadeLagenhetStatistik?.KotidFordelningQ1);
	const lines = [
		count > 1
			? `Annonsen gäller ${count} lägenheter${ranges.length > 0 ? `: ${ranges.join(', ')}` : ''}.`
			: null,
		str(ad.Stadsdel) ? `Område: ${str(ad.Stadsdel)}` : null,
		num(ad.Vaning) !== null ? `Våning: ${ad.Vaning}` : null,
		ad.Hiss ? 'Hiss' : null,
		ad.Balkong ? 'Balkong' : null,
		ad.Nyproduktion ? 'Nyproduktion' : null,
		ad.Korttid ? 'Korttidskontrakt: hyrestiden är begränsad.' : null,
		ad.BostadSnabbt ? 'Bostad snabbt' : null,
		ad.BehallerKotid ? 'Du behåller din kötid om du får bostaden.' : null,
		years !== null && years > 0
			? `Kötid: 25 procent av liknande bostäder det senaste året gick till någon med kortare kötid än ${years} år.`
			: null
	].filter((line): line is string => line !== null);
	return lines.join('\n') || null;
}

/** Maps one ad into the common listing model. An ad for several homes gets the lowest of each figure. */
export function mapBostadsformedlingenAd(ad: BostadsformedlingenAd): NormalizedListing {
	const street = str(ad.Gatuadress)?.replace(/\s+/g, ' ') ?? null;
	const rooms = num(ad.AntalRum) ?? num(ad.LagstaAntalRum);
	const rent = num(ad.Hyra) ?? num(ad.LagstaHyran);
	const path = str(ad.Url);
	const lat = num(ad.KoordinatLatitud);
	const lng = num(ad.KoordinatLongitud);
	// Zeroes stand for a position that was never filled in.
	const placed = Boolean(lat && lng);
	return {
		external_id: String(ad.LagenhetId),
		url: path?.startsWith('/') ? `${BASE_URL}${path}` : `${BASE_URL}/bostad/${ad.LagenhetId}/`,
		posted_at: isoDate(ad.AnnonseradFran),
		title:
			[rooms === null ? null : `${String(rooms).replace('.', ',')} rum`, street]
				.filter(Boolean)
				.join(', ') || null,
		description: describe(ad),
		address: street,
		area: str(ad.Kommun),
		lat: placed ? lat : null,
		lng: placed ? lng : null,
		type: ad.Hyresradhus ? 'house' : 'apartment',
		rooms,
		size_m2: num(ad.Yta) ?? num(ad.LagstaYtan),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		// "false" may only mean that the landlord did not say.
		balcony: ad.Balkong ? true : null,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: isoDate(ad.Inflyttningsdatum),
		available_to: null,
		closes_at: isoDate(ad.AnnonseradTill),
		contract_type: 'first_hand',
		furnished: null,
		images: [],
		raw: ad
	};
}

const sameName = (name: string | null | undefined) => name?.trim().toLowerCase() ?? '';

export function createBostadsformedlingen(now: () => number = Date.now): SourceAdapter {
	let last: { at: number; fetcher: typeof fetch; ads: BostadsformedlingenAd[] } | null = null;

	async function readAll(fetcher: typeof fetch): Promise<BostadsformedlingenAd[]> {
		if (last && last.fetcher === fetcher && now() - last.at < SHARED_MS) return last.ads;
		const response = await fetcher(LIST_URL, {
			headers: { accept: 'application/json', 'user-agent': USER_AGENT }
		});
		if (response.status === 429) {
			throw new SourceBusy('Bostadsförmedlingen asked to slow down (HTTP 429)');
		}
		if (!response.ok) throw new Error(`Bostadsförmedlingen answered HTTP ${response.status}`);
		const body: unknown = await response.json();
		const ads = Array.isArray(body) ? body.filter(isAd) : [];
		// The whole county is never without an ad: nothing readable means a new layout.
		if (!ads.some((ad) => str(ad.Kommun))) {
			throw new Error('Bostadsförmedlingen: no ads in the answer (layout changed?)');
		}
		last = { at: now(), fetcher, ads };
		return ads;
	}

	return {
		name: BOSTADSFORMEDLINGEN,
		// An area typed by hand has no town; its name may still be a municipality's.
		keyFor: (area) =>
			area.landlords.includes(BOSTADSFORMEDLINGEN)
				? sameName(area.municipality ?? area.name) || null
				: null,
		async fetchListings(key, fetcher) {
			const ads = await readAll(fetcher);
			return ads
				.filter((ad) => sameName(ad.Kommun) === key && forEveryone(ad))
				.map(mapBostadsformedlingenAd);
		}
	};
}

export const bostadsformedlingen = createBostadsformedlingen();
