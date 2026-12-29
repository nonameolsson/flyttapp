import type { FetchedSourceName } from '#lib/supabase/database.types.ts';
import { readHomePages, type HomePage } from './home-pages.ts';
import { sharedAnswer } from './shared-answer.ts';
import {
	SourceBusy,
	USER_AGENT,
	isoDate,
	landlordKey,
	municipalityKey,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Several landlords' "Mina sidor" run on the same system, whose "Lediga
 * lägenheter" page loads every vacancy as one JSON list from
 * /rentalobject/Listapartment/published. `rentalObjectSource()` makes an
 * adapter for one of them: one request a run, and for a site with `floorPlans`
 * one more per new home (`home-pages.ts`).
 *
 * The landlords read this way, with what their sites allow, are in
 * `simrishamns-bostader.ts` and `rental-object-landlords.ts`. Read a site's
 * robots.txt and terms before adding one.
 */

export type RentalObject = {
	Id: string;
	Title?: string | null;
	Adress1?: string | null;
	Adress3?: string | null;
	AreaName?: string | null;
	AvailableDate?: string | null;
	MoveInDate?: string | null;
	Cost?: number | null;
	TotalCost?: number | null;
	NoOfRooms?: number | null;
	Size?: number | null;
	YearBuilt?: number | null;
	YearRebuilt?: number | null;
	Description?: string | null;
	ObjectGroupName?: string | null;
	ObjectTypeName?: string | null;
	ObjectProperties?: { TextWeb?: string | null }[] | null;
	DetailsUrl?: string | null;
	ShowDateStart?: string | null;
	ShowDateEnd?: string | null;
	/** Let by drawing lots among those who applied. */
	ShowRandomSort?: boolean | null;
	/** Only for the landlord's own tenants. */
	ShowResidentOnly?: boolean | null;
	Latitude?: number | null;
	Longitude?: number | null;
	FirstImage?: { Guid?: string | null; Extension?: string | null } | null;
};

export type RentalObjectSite = {
	/** The landlord's id in the catalog. */
	name: FetchedSourceName;
	/** Its name in error messages. */
	label: string;
	baseUrl: string;
	/** Whether the balcony and garden are read from a home's properties, which are per home. */
	outdoorFromProperties?: boolean;
	/** Leaves out homes only some may rent: for the young, students, seniors or its own tenants. */
	onlyForEveryone?: boolean;
	/** For a landlord in many towns, whose list gives the municipality as the area's name. */
	byMunicipality?: boolean;
	/** The floor plan is read from each home's own page. */
	floorPlans?: boolean;
	/** A line for every listing's text. */
	note?: string;
	/** The line for a home let by drawing lots. */
	lotteryNote?: string;
};

function year(value: number | null | undefined): number | null {
	return typeof value === 'number' && value >= 1000 && value < 2200 ? value : null;
}

function propertiesOf(item: RentalObject): string[] {
	return (item.ObjectProperties ?? [])
		.map((property) => str(property.TextWeb))
		.filter((text): text is string => text !== null);
}

const RESTRICTED = /\bung(dom|\b)|student|senior|trygghetsboende|\b\d{2} ?\+/i;

/** Whether anyone may rent it, by its type and properties. */
export function isForEveryone(item: RentalObject): boolean {
	return (
		!item.ShowResidentOnly &&
		![item.ObjectTypeName ?? '', ...propertiesOf(item)].some((text) => RESTRICTED.test(text))
	);
}

/** Whether a property says the home has it: "Inglasad balkong", but not "Balkong finns ej" or "Fransk balkong", which is a railing. */
function has(properties: string[], what: RegExp): true | null {
	return properties.some((text) => what.test(text) && !/\b(ej|ingen|saknas|fransk)\b/i.test(text))
		? true
		: null;
}

/**
 * What a home's own page adds: the floor plan (the picture that opens its
 * description) and the main photo, which the page names for link previews and
 * the list often lacks. The page's other photos are not in its HTML.
 */
export function parseRentalObjectPage(
	baseUrl: string,
	html: string
): Pick<HomePage, 'images' | 'floorPlans'> {
	const description = /<h4>\s*Beskrivning\s*<\/h4>([\s\S]*?)(?:<h4|$)/.exec(html)?.[1] ?? '';
	const image = /<img[^>]*\ssrc="\/Content\/ImageUrl\?guid=([\w-]+)[^"]*?extension=(\.\w+)/.exec(
		description
	);
	const photo = /<meta[^>]*\bog:image"[^>]*\/Content\/ImageUrl\?guid=([\w-]+)/.exec(html)?.[1];
	return {
		images: photo ? [photoUrl(baseUrl, photo)] : [],
		// Zeroes ask for the drawing as it is: any other size cuts its edges off.
		floorPlans: image
			? [
					`${baseUrl}/Content/ImageUrl?guid=${image[1]}&width=0&height=0&crop=False&extension=${image[2]}`
				]
			: []
	};
}

/** The address of a photo in the one size asked for, so the same photo always has the same one. */
function photoUrl(baseUrl: string, guid: string, extension = '.jpg'): string {
	return `${baseUrl}/Content/ImageUrl?guid=${encodeURIComponent(guid)}&width=1024&height=768&crop=False&extension=${encodeURIComponent(extension)}`;
}

function pageUrl(site: RentalObjectSite, item: RentalObject): string {
	const path = str(item.DetailsUrl) ?? `/ledigt/detalj/id/${encodeURIComponent(item.Id)}`;
	return new URL(path, site.baseUrl).toString();
}

/** Maps one vacancy into the common listing model. */
export function mapRentalObject(
	site: RentalObjectSite,
	item: RentalObject,
	page?: HomePage
): NormalizedListing {
	const properties = propertiesOf(item);
	const area = str(item.AreaName);
	const description =
		[
			str(item.Description),
			site.note ?? null,
			item.ShowRandomSort ? (site.lotteryNote ?? null) : null,
			area ? `Område: ${area}` : null,
			...properties
		]
			.filter(Boolean)
			.join('\n') || null;

	const guid = str(item.FirstImage?.Guid);
	const images = guid
		? [photoUrl(site.baseUrl, guid, str(item.FirstImage?.Extension) ?? undefined)]
		: (page?.images ?? []);

	const isApartment = (str(item.ObjectGroupName) ?? 'Lägenhet').toLowerCase() === 'lägenhet';
	const lat = num(item.Latitude);
	const lng = num(item.Longitude);
	// Zeroes stand for a position that was never filled in.
	const placed = Boolean(lat && lng);

	return {
		external_id: item.Id,
		url: pageUrl(site, item),
		posted_at: str(item.ShowDateStart),
		title: str(item.Title) ?? str(item.ObjectTypeName),
		description,
		address: str(item.Adress1),
		area: str(item.Adress3),
		lat: placed ? lat : null,
		lng: placed ? lng : null,
		type: isApartment ? 'apartment' : 'other',
		rooms: num(item.NoOfRooms),
		size_m2: num(item.Size),
		rent_sek: num(item.TotalCost ?? item.Cost),
		utilities_sek: null,
		balcony: site.outdoorFromProperties ? has(properties, /balkong/i) : null,
		garden: site.outdoorFromProperties ? has(properties, /uteplats|trädgård/i) : null,
		build_year: year(item.YearBuilt),
		renovation_year: year(item.YearRebuilt),
		available_from: isoDate(item.AvailableDate ?? item.MoveInDate),
		available_to: null,
		// Applications close when the vacancy stops being published.
		closes_at: isoDate(item.ShowDateEnd),
		contract_type: 'first_hand',
		furnished: false,
		images,
		raw: page ? { ...item, page, floorPlans: page.floorPlans } : item
	};
}

export function rentalObjectSource(
	site: RentalObjectSite,
	now?: () => number,
	pauseMs?: number
): SourceAdapter {
	const readAll = async (fetcher: typeof fetch): Promise<RentalObject[]> => {
		const response = await fetcher(
			`${site.baseUrl}/rentalobject/Listapartment/published?sortOrder=NEWEST`,
			{ headers: { accept: 'application/json', 'user-agent': USER_AGENT } }
		);
		if (response.status === 429) {
			throw new SourceBusy(`${site.label} asked to slow down (HTTP 429)`);
		}
		if (!response.ok) throw new Error(`${site.label} answered HTTP ${response.status}`);

		const body = (await response.json()) as { status?: string; data?: unknown };
		if (body.status !== 'success') throw new Error(`${site.label}: unexpected response`);
		// The list comes as a JSON string inside the JSON answer.
		const items: unknown = typeof body.data === 'string' ? JSON.parse(body.data) : body.data;
		if (!Array.isArray(items)) throw new Error(`${site.label}: unexpected response`);
		return (items as RentalObject[]).filter((item) => typeof item?.Id === 'string');
	};
	// Only a list that serves several municipalities is worth keeping.
	const read = site.byMunicipality ? sharedAnswer(readAll, now) : readAll;

	return {
		name: site.name,
		keyFor: site.byMunicipality ? municipalityKey(site.name) : landlordKey(site.name),
		reusesSaved: site.floorPlans,
		async fetchListings(key, fetcher, saved) {
			const items = (await read(fetcher))
				.filter((item) => !site.byMunicipality || str(item.AreaName)?.toLowerCase() === key)
				.filter((item) => !site.onlyForEveryone || isForEveryone(item));
			const pages = site.floorPlans
				? await readHomePages({
						homes: items.map((item) => ({ id: item.Id, url: pageUrl(site, item) })),
						saved,
						fetcher,
						parse: (html) => parseRentalObjectPage(site.baseUrl, html),
						// 2: the main photo too.
						version: 2,
						pauseMs
					})
				: null;
			return items.map((item) => mapRentalObject(site, item, pages?.get(item.Id)));
		}
	};
}
