import type { Json } from '#lib/supabase/database.types.ts';
import { sharedAnswer } from './shared-answer.ts';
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
 * Thule Fastigheter (ThuleHus, spec 5), a private landlord: first-hand rentals.
 *
 * bostad.thulehus.se runs on Hogia's platform for landlords and loads its homes
 * from Hogia's JSON API, without a login: one list of every vacant home, and
 * one record per home with its text, photos and what the rent includes. The
 * adapter reads the list once a run, shared by all the areas, and a home's own
 * record when the home is new or its rent or move-in date has changed: at most
 * MAX_DETAILS records per municipality and run, with a pause between them. A
 * text changed on its own is not picked up.
 *
 * The API serves many landlords and tells them apart by the `Origin` header, as
 * a browser sends it, so it goes with every request beside the app's own name.
 *
 * Checked 2026-12-29: robots.txt on bostad.thulehus.se allows everything, the
 * API's host has none, and neither thulehus.se nor bostad.thulehus.se publishes
 * terms for using the site. There are no positions in the data.
 */

const NAME = 'thule_fastigheter';
const SITE_URL = 'https://bostad.thulehus.se';
const API_URL = 'https://applicant-app-api-fwema7gph3h0g7g0.swedencentral-01.azurewebsites.net';
/** Far more than Thule has had (10 on 2026-12-29); a longer list is an error, not cut off. */
const PAGE_SIZE = 50;
const MAX_DETAILS = 9;

type Translation = { languageCode?: string | null; text?: string | null };
type DateParts = { year?: number; month?: number; day?: number };

/** One home as the list describes it (the fields the adapter reads). */
export type ThuleHome = {
	id: string;
	/** The street address, often with the flat's number: "Storgatan 1A lgh 1201". */
	header?: string | null;
	numberOfRooms?: number | null;
	floorIndex?: number | null;
	squareMeters?: number | null;
	monthlyRent?: { currencyCode?: string | null; amount?: number | null } | null;
	vacantFrom?: DateParts | null;
	/** The town. */
	searchTags?: string[] | null;
	requirementsProfile?: { tag?: Translation[] | null } | null;
};

/** What a home's own record adds. */
export type ThuleDetails = {
	areaCaption?: string | null;
	descriptionTranslations?: Translation[] | null;
	featureTranslations?: Translation[][] | null;
	notIncludedFeatureTranslations?: Translation[][] | null;
	applicationEnded?: boolean | null;
	/** The last day the home is shown; no home had one on 2026-12-29. */
	publishTo?: unknown;
	images?: { url?: string | null }[] | null;
	/** A picture or a PDF. Missing in records saved before 2026-12-30, which also had at most three photos. */
	floorPlan?: { url?: string | null } | null;
	requirementsProfile?: {
		tag?: Translation[] | null;
		minApplicationAge?: number | null;
		maxApplicationAge?: number | null;
	} | null;
};

/** A listing's raw record. */
export type ThuleRecord = { home: ThuleHome; details: ThuleDetails };

/** The municipality of each town Thule's own site says it lets homes in. */
const MUNICIPALITY_OF: Record<string, string> = {
	alvesta: 'alvesta',
	göta: 'lilla edet',
	göteborg: 'göteborg',
	'lilla edet': 'lilla edet',
	simrishamn: 'simrishamn',
	skövde: 'skövde',
	växjö: 'växjö'
};

/** The home's municipality in lower case; null when its town is not known. */
export function thuleMunicipality(home: ThuleHome): string | null {
	for (const tag of home.searchTags ?? []) {
		const municipality = MUNICIPALITY_OF[str(tag)?.toLowerCase() ?? ''];
		if (municipality) return municipality;
	}
	return null;
}

function swedish(texts: Translation[] | null | undefined): string | null {
	return str((texts?.find((t) => t.languageCode === 'sv') ?? texts?.[0])?.text);
}

function allSwedish(lists: Translation[][] | null | undefined): string[] {
	return (lists ?? []).map(swedish).filter((text) => text !== null);
}

/** The API writes a date as its parts, or as text. */
function date(value: unknown): string | null {
	if (typeof value === 'string') return isoDate(value);
	const { year, month, day } = (value ?? {}) as DateParts;
	if (!year || !month || !day) return null;
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Whether anyone may apply: not only students, the young or the old. */
function forEveryone({ requirementsProfile: profile }: ThuleHome | ThuleDetails): boolean {
	const { minApplicationAge: min = null, maxApplicationAge: max = null } = (profile ??
		{}) as NonNullable<ThuleDetails['requirementsProfile']>;
	return (
		!/student|ungdom|senior|trygghet/i.test(swedish(profile?.tag) ?? '') &&
		(min ?? 0) <= 18 &&
		max === null
	);
}

/** What a rent can include; Thule lists it together with what the flat has. */
const IN_RENT = /värme|vatten|bredband|kabel-?tv|(?:^|\s|hushålls)el(?:$|\s)/i;

/** Maps one home into the common listing model. */
export function mapThuleHome({ home, details }: ThuleRecord): NormalizedListing {
	const header = str(home.header);
	const [, street, flat] = /^(.*?)(?:,?\s+lgh\.?\s*(\d+))?$/i.exec(header ?? '') ?? [];
	const town = str(home.searchTags?.[0]);
	const caption = str(details.areaCaption);
	const features = allSwedish(details.featureTranslations);
	const included = features.filter((name) => IN_RENT.test(name));
	const equipment = features.filter((name) => !IN_RENT.test(name));
	const extra = allSwedish(details.notIncludedFeatureTranslations);
	// "Kallhyra" is a rent without heating, which the lists do not repeat.
	const text = swedish(details.descriptionTranslations);
	if (/kallhyra/i.test(text ?? '') && !included.some((name) => /värme/i.test(name))) {
		extra.unshift('Värme');
	}
	// In words that the monthly cost reads (`detectIncluded()`): the names come first.
	const list = (names: string[]) => {
		const words = names.join(', ').toLowerCase();
		return words.charAt(0).toUpperCase() + words.slice(1);
	};
	const rooms = num(home.numberOfRooms);
	const rent = num(home.monthlyRent?.amount);
	const has = (name: RegExp) => features.some((feature) => name.test(feature)) || null;

	const plan = str(details.floorPlan?.url);

	const facts = [
		caption && caption !== town ? `Område: ${caption}` : null,
		flat ? `Lägenhetsnummer: ${flat}` : null,
		home.floorIndex ? `Våning: ${home.floorIndex}` : null,
		equipment.length > 0 ? `Utrustning: ${equipment.join(', ').toLowerCase()}` : null,
		included.length > 0 ? `${list(included)} ingår i hyran.` : null,
		extra.length > 0 ? `${list(extra)} ingår inte i hyran.` : null
	];

	return {
		external_id: home.id,
		url: `${SITE_URL}/apartments/p/${home.id}`,
		posted_at: null,
		title: [rooms === null ? null : `${rooms} rum`, street].filter(Boolean).join(', ') || null,
		description: [text, facts.filter(Boolean).join('\n')].filter(Boolean).join('\n\n') || null,
		address: str(street),
		area: town,
		lat: null,
		lng: null,
		type: 'apartment',
		rooms,
		size_m2: num(home.squareMeters),
		rent_sek: rent === null ? null : Math.round(rent),
		utilities_sek: null,
		balcony: has(/balkong/i),
		garden: has(/uteplats/i),
		build_year: null,
		renovation_year: null,
		available_from: date(home.vacantFrom),
		available_to: null,
		closes_at: date(details.publishTo),
		contract_type: 'first_hand',
		furnished: null,
		images: (details.images ?? [])
			.map((image) => str(image.url))
			.filter((url) => url !== null)
			.slice(0, MAX_PHOTOS),
		raw: { home, details, floorPlans: plan ? [plan] : [] } as unknown as Json
	};
}

/** Only what the adapter reads: the rest is the application form's settings. */
function pickHome(home: ThuleHome): ThuleHome {
	return {
		id: home.id,
		header: home.header,
		numberOfRooms: home.numberOfRooms,
		floorIndex: home.floorIndex,
		squareMeters: home.squareMeters,
		monthlyRent: home.monthlyRent,
		vacantFrom: home.vacantFrom,
		searchTags: home.searchTags,
		requirementsProfile: { tag: home.requirementsProfile?.tag }
	};
}

function pickDetails(details: ThuleDetails): ThuleDetails {
	return {
		areaCaption: details.areaCaption,
		descriptionTranslations: details.descriptionTranslations?.filter(
			(text, _i, all) => text.languageCode === 'sv' || all.length === 1
		),
		featureTranslations: details.featureTranslations,
		notIncludedFeatureTranslations: details.notIncludedFeatureTranslations,
		applicationEnded: details.applicationEnded,
		publishTo: details.publishTo,
		images: details.images?.slice(0, MAX_PHOTOS).map(({ url }) => ({ url })),
		floorPlan: details.floorPlan?.url ? { url: details.floorPlan.url } : null,
		requirementsProfile: {
			tag: details.requirementsProfile?.tag,
			minApplicationAge: details.requirementsProfile?.minApplicationAge,
			maxApplicationAge: details.requirementsProfile?.maxApplicationAge
		}
	};
}

function savedRecord(value: unknown): ThuleRecord | null {
	const record = value as Partial<ThuleRecord> | null | undefined;
	return record?.home && record.details ? (record as ThuleRecord) : null;
}

/** The text often names the rent, so a home with a new one is read again. */
function sameOffer(a: ThuleHome, b: ThuleHome): boolean {
	return (
		a.monthlyRent?.amount === b.monthlyRent?.amount && date(a.vacantFrom) === date(b.vacantFrom)
	);
}

/** Sends one request and gives the answer's `data`; null when the home is gone. */
async function ask(fetcher: typeof fetch, path: string, body?: unknown): Promise<unknown> {
	const response = await fetcher(`${API_URL}${path}`, {
		method: body ? 'POST' : 'GET',
		headers: {
			accept: 'application/json',
			origin: SITE_URL,
			'user-agent': USER_AGENT,
			...(body ? { 'content-type': 'application/json' } : {})
		},
		body: body ? JSON.stringify(body) : undefined
	});
	if (response.status === 429) {
		throw new SourceBusy('Thule Fastigheter asked to slow down (HTTP 429)');
	}
	if (!body && (response.status === 404 || response.status === 410)) return null;
	if (!response.ok) throw new Error(`Thule Fastigheter answered HTTP ${response.status}`);
	const { data } = ((await response.json()) ?? {}) as { data?: unknown };
	if (!data || typeof data !== 'object') {
		throw new Error('Thule Fastigheter: unexpected response');
	}
	return data;
}

export function createThuleFastigheter({
	pauseMs,
	now
}: {
	pauseMs: number;
	now?: () => number;
}): SourceAdapter {
	const readList = sharedAnswer(async (fetcher): Promise<ThuleHome[]> => {
		// What the site's own page for apartments asks for.
		const list = (await ask(fetcher, '/homeinfo/filter', {
			filter: { category: 0 },
			pageSize: PAGE_SIZE,
			pageNumber: 1,
			orderBy: []
		})) as { items?: unknown; totalResults?: unknown };
		const total = num(list.totalResults);
		if (!Array.isArray(list.items) || total === null) {
			throw new Error('Thule Fastigheter: unexpected response');
		}
		const homes = (list.items as ThuleHome[]).filter((home) => str(home?.id)).map(pickHome);
		// A home missing from the list is marked as gone, so an incomplete one is not used.
		if (homes.length < total) {
			throw new Error(`Thule Fastigheter: read ${homes.length} of ${total} homes`);
		}
		const unplaced = homes.filter((home) => thuleMunicipality(home) === null);
		if (unplaced.length > 0) {
			const names = new Set(unplaced.map((home) => home.searchTags?.join('/') || 'no town'));
			console.error('Thule Fastigheter: homes in unknown places left out', [...names].join(', '));
		}
		return homes;
	}, now);

	return {
		name: NAME,
		keyFor: municipalityKey(NAME),
		reusesSaved: true,
		async fetchListings(key, fetcher, saved) {
			const homes = (await readList(fetcher)).filter(
				(home) => thuleMunicipality(home) === key && forEveryone(home)
			);
			const listings: NormalizedListing[] = [];
			let read = 0;
			for (const home of homes) {
				const known = savedRecord(saved?.get(home.id));
				let details = known?.details;
				if (!known || !sameOffer(known.home, home) || known.details.floorPlan === undefined) {
					if (read < MAX_DETAILS) {
						if (read++ > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
						const answer = await ask(fetcher, `/homeinfo/${encodeURIComponent(home.id)}`);
						// Let out since the list was read.
						if (!answer) continue;
						details = pickDetails(answer);
					} else if (known) {
						// Leaving a saved home out would mark it as removed. Its old record
						// is kept, so that the next run still sees the change.
						listings.push(mapThuleHome(known));
						continue;
					}
				}
				// A new home beyond the limit is read in a later run.
				if (!details || details.applicationEnded || !forEveryone(details)) continue;
				listings.push(mapThuleHome({ home, details }));
			}
			return listings;
		}
	};
}

export const thuleFastigheter = createThuleFastigheter({ pauseMs: 500 });
