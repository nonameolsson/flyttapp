import {
	USER_AGENT,
	isoDate,
	landlordKey,
	num,
	str,
	type NormalizedListing,
	type SourceAdapter
} from './types.ts';

/**
 * Simrishamns Bostäder (spec 5), the municipal housing company: first-hand
 * rentals. Its own site lists vacancies (it does not use Boio, which has no
 * Simrishamn listings). Reads the JSON list that the site's "Lediga
 * lägenheter" page loads: one request an hour. The site has no robots.txt.
 */

const BASE_URL = 'https://www.simrishamnsbostader.se';
const LIST_URL = `${BASE_URL}/rentalobject/Listapartment/published?sortOrder=NEWEST`;

export type SimrishamnsBostaderObject = {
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
	Latitude?: number | null;
	Longitude?: number | null;
	FirstImage?: { Guid?: string | null; Extension?: string | null } | null;
};

function year(value: number | null | undefined): number | null {
	return typeof value === 'number' && value >= 1000 && value < 2200 ? value : null;
}

/** Maps one vacancy into the common listing model. */
export function mapSimrishamnsBostaderObject(item: SimrishamnsBostaderObject): NormalizedListing {
	const properties = (item.ObjectProperties ?? [])
		.map((property) => str(property.TextWeb))
		.filter((text): text is string => text !== null);
	const area = str(item.AreaName);
	const description =
		[str(item.Description), area ? `Område: ${area}` : null, ...properties]
			.filter(Boolean)
			.join('\n') || null;

	const guid = str(item.FirstImage?.Guid);
	const extension = str(item.FirstImage?.Extension) ?? '.jpg';
	const images = guid
		? [
				`${BASE_URL}/Content/ImageUrl?guid=${encodeURIComponent(guid)}&width=1024&height=768&crop=False&extension=${encodeURIComponent(extension)}`
			]
		: [];

	const detailsPath = str(item.DetailsUrl) ?? `/ledigt/detalj/id/${encodeURIComponent(item.Id)}`;
	const isApartment = (str(item.ObjectGroupName) ?? 'Lägenhet').toLowerCase() === 'lägenhet';

	return {
		external_id: item.Id,
		url: new URL(detailsPath, BASE_URL).toString(),
		posted_at: str(item.ShowDateStart),
		title: str(item.Title) ?? str(item.ObjectTypeName),
		description,
		address: str(item.Adress1),
		area: str(item.Adress3),
		lat: num(item.Latitude),
		lng: num(item.Longitude),
		type: isApartment ? 'apartment' : 'other',
		rooms: num(item.NoOfRooms),
		size_m2: num(item.Size),
		rent_sek: num(item.TotalCost ?? item.Cost),
		utilities_sek: null,
		// Not in the data; the area texts sometimes say "uteplats eller balkong", which is not per flat.
		balcony: null,
		garden: null,
		build_year: year(item.YearBuilt),
		renovation_year: year(item.YearRebuilt),
		available_from: isoDate(item.AvailableDate ?? item.MoveInDate),
		available_to: null,
		// Applications close when the vacancy stops being published.
		closes_at: isoDate(item.ShowDateEnd),
		contract_type: 'first_hand',
		furnished: false,
		images,
		raw: item
	};
}

export const simrishamnsBostader: SourceAdapter = {
	name: 'simrishamns_bostader',
	// Runs for areas that turned it on. The company covers Simrishamn
	// municipality only; the radius filter in scoring decides what is shown.
	keyFor: landlordKey('simrishamns_bostader'),
	async fetchListings(_key, fetcher) {
		const response = await fetcher(LIST_URL, {
			headers: { accept: 'application/json', 'user-agent': USER_AGENT }
		});
		if (!response.ok) throw new Error(`Simrishamns Bostäder answered HTTP ${response.status}`);

		const body = (await response.json()) as { status?: string; data?: unknown };
		if (body.status !== 'success') throw new Error('Simrishamns Bostäder: unexpected response');
		// The list comes as a JSON string inside the JSON answer.
		const items: unknown = typeof body.data === 'string' ? JSON.parse(body.data) : body.data;
		if (!Array.isArray(items)) throw new Error('Simrishamns Bostäder: unexpected response');

		return (items as SimrishamnsBostaderObject[])
			.filter((item) => typeof item?.Id === 'string')
			.map(mapSimrishamnsBostaderObject);
	}
};
