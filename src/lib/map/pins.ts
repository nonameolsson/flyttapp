// The map view of the feed (spec 7.8), the parts that need no map: which
// listings become pins, what a pin looks like, and where the map starts.
import type { AreaCenter } from '#lib/area.ts';
import { parseAddress, townOfArea } from '#lib/geocode.ts';
import type { FeedItem } from '#lib/listings/feed.ts';
import { distanceKm } from '#lib/scoring.ts';
import type { ListingStatusName, PlaceCategory } from '#lib/supabase/database.types.ts';

/**
 * How a pin is filled. Strong matches (at the member's alert threshold, the
 * feed's own `verdict`) are lit like the logo's window; listings set aside
 * (outside a hard filter, or marked not interested) are dashed like their
 * coupon; the rest are plain stock.
 */
export type PinBand = 'strong' | 'normal' | 'set_aside';

/** Where the household's own application stands, as far as a pin shows it. */
export type PinMark = 'none' | 'acted' | 'signed';

export type PinProperties = {
	id: string;
	score: number;
	band: PinBand;
	/** The "Ny" dot, as on the key tag. */
	isNew: boolean;
	status: ListingStatusName;
	/** Acted on (saved or further along) gets the status flag; a signed home is filled with the key. */
	mark: PinMark;
};

export type PinFeature = {
	type: 'Feature';
	properties: PinProperties;
	geometry: { type: 'Point'; coordinates: [lng: number, lat: number] };
};

export type PinCollection = { type: 'FeatureCollection'; features: PinFeature[] };

type Positioned<T extends FeedItem> = T & {
	listing: T['listing'] & { lat: number; lng: number };
};

/** Listings entered by hand have no coordinates, and some fetched ones lack them. */
export function listingHasPosition(listing: { lat: number | null; lng: number | null }): boolean {
	const { lat, lng } = listing;
	return (
		lat !== null &&
		lng !== null &&
		Number.isFinite(lat) &&
		Number.isFinite(lng) &&
		Math.abs(lat) <= 90 &&
		Math.abs(lng) <= 180
	);
}

export function hasPosition<T extends FeedItem>(item: T): item is Positioned<T> {
	return listingHasPosition(item.listing);
}

export function pinBand(
	item: Pick<FeedItem, 'hidden' | 'verdict'> & {
		listing: Pick<FeedItem['listing'], 'notInterested'>;
	}
): PinBand {
	if (item.hidden || item.listing.notInterested) return 'set_aside';
	return item.verdict === 'strong_match' ? 'strong' : 'normal';
}

export function pinMark(status: ListingStatusName): PinMark {
	if (status === 'new') return 'none';
	return status === 'signed' ? 'signed' : 'acted';
}

/** The pins for the listings that have a position, as GeoJSON for the map's source. */
export function pinFeatures(items: readonly FeedItem[]): PinCollection {
	const features: PinFeature[] = [];
	for (const item of items) {
		if (!hasPosition(item)) continue;
		features.push({
			type: 'Feature',
			properties: {
				id: item.listing.id,
				score: item.result.score,
				band: pinBand(item),
				isNew: item.isNew,
				status: item.listing.status,
				mark: pinMark(item.listing.status)
			},
			geometry: { type: 'Point', coordinates: [item.listing.lng, item.listing.lat] }
		});
	}
	return { type: 'FeatureCollection', features };
}

/** How many listings can't be shown on the map for lack of a position. */
export function countWithoutPosition(items: readonly FeedItem[]): number {
	return items.filter((item) => !hasPosition(item)).length;
}

export type Bounds = [[west: number, south: number], [east: number, north: number]];

/** Southern Sweden, for a household that has neither pins nor search areas. */
export const DEFAULT_BOUNDS: Bounds = [
	[11, 55.3],
	[16, 58]
];

/** How far a single point is padded, in degrees, so the map does not zoom into it. */
const MIN_SPAN = 0.04;

/** The box around some points, at least `minSpan` degrees wide; null without any. */
export function boundsOf(points: readonly [number, number][], minSpan = MIN_SPAN): Bounds | null {
	if (points.length === 0) return null;
	let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const [lng, lat] of points) {
		west = Math.min(west, lng);
		east = Math.max(east, lng);
		south = Math.min(south, lat);
		north = Math.max(north, lat);
	}
	// A lone point, or points on top of each other, get a small area around them.
	const pad = (low: number, high: number): [number, number] =>
		high - low < minSpan
			? [(low + high) / 2 - minSpan / 2, (low + high) / 2 + minSpan / 2]
			: [low, high];
	[west, east] = pad(west, east);
	[south, north] = pad(south, north);
	return [
		[west, south],
		[east, north]
	];
}

/**
 * What the map shows: all the pins and the given places; without pins the
 * household's search areas and those places; without any southern Sweden.
 */
export function fitBounds(
	pins: PinCollection,
	areas: readonly { center: AreaCenter }[],
	places: readonly PlaceFeature[] = [],
	minSpan = MIN_SPAN
): Bounds {
	const homes: [number, number][] =
		pins.features.length > 0
			? pins.features.map((f) => f.geometry.coordinates)
			: areas.map(({ center }) => [center.lng, center.lat]);
	return (
		boundsOf([...homes, ...places.map((place) => place.geometry.coordinates)], minSpan) ??
		DEFAULT_BOUNDS
	);
}

const EARTH_RADIUS_KM = 6371;

/**
 * A closed ring of points `km` from a center, for drawing the search radius.
 * Uses the same great-circle distance as the score's `distanceKm`, so the
 * ring sits where "too far" begins.
 */
export function circleRing(
	center: AreaCenter,
	km: number,
	steps = 64
): [lng: number, lat: number][] {
	const rad = Math.PI / 180;
	const lat1 = center.lat * rad;
	const lng1 = center.lng * rad;
	const angular = km / EARTH_RADIUS_KM;
	const ring: [number, number][] = [];
	for (let i = 0; i < steps; i++) {
		const bearing = (i / steps) * 2 * Math.PI;
		const lat2 = Math.asin(
			Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing)
		);
		const lng2 =
			lng1 +
			Math.atan2(
				Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
				Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2)
			);
		ring.push([((lng2 / rad + 540) % 360) - 180, lat2 / rad]);
	}
	ring.push(ring[0]);
	return ring;
}

export type AreaMarkProperties = { id: string; name: string };

export type AreaFeature =
	| {
			type: 'Feature';
			properties: AreaMarkProperties;
			geometry: { type: 'Point'; coordinates: [number, number] };
	  }
	| {
			type: 'Feature';
			properties: AreaMarkProperties;
			geometry: { type: 'LineString'; coordinates: [number, number][] };
	  };

/**
 * Each search area as a mark at its center and a ring at the search radius.
 * The ring is a line, since only its outline is drawn.
 */
export function areaFeatures(
	areas: readonly { id: string; name: string; center: AreaCenter }[],
	radiusKm: number
): { centers: AreaFeature[]; rings: AreaFeature[] } {
	const centers: AreaFeature[] = [];
	const rings: AreaFeature[] = [];
	for (const area of areas) {
		const properties = { id: area.id, name: area.name };
		centers.push({
			type: 'Feature',
			properties,
			geometry: { type: 'Point', coordinates: [area.center.lng, area.center.lat] }
		});
		if (radiusKm > 0) {
			rings.push({
				type: 'Feature',
				properties,
				geometry: { type: 'LineString', coordinates: circleRing(area.center, radiusKm) }
			});
		}
	}
	return { centers, rings };
}

/**
 * The one pin on a listing's own page. It looks as it does on the feed's map,
 * except that it is never "new": the household is looking at it.
 */
export function listingPin(item: {
	listing: { id: string; lat: number | null; lng: number | null; notInterested: boolean };
	status: ListingStatusName;
	score: number;
	hidden: FeedItem['hidden'];
	verdict: FeedItem['verdict'];
}): PinCollection {
	const { listing } = item;
	if (!listingHasPosition(listing)) return { type: 'FeatureCollection', features: [] };
	return {
		type: 'FeatureCollection',
		features: [
			{
				type: 'Feature',
				properties: {
					id: listing.id,
					score: item.score,
					band: pinBand(item),
					isNew: false,
					status: item.status,
					mark: pinMark(item.status)
				},
				geometry: { type: 'Point', coordinates: [listing.lng!, listing.lat!] }
			}
		]
	};
}

/** What a link to the phone's or computer's maps needs to know about a home. */
type MapHome = {
	lat: number | null;
	lng: number | null;
	address: string | null;
	area: string | null;
	position_looked_up?: boolean;
};

/**
 * Where the maps app is asked to go: the home's position, else its address. A
 * position looked up from the address (spec 7.8) may be wrong, so such a home
 * is named by the address and the maps app searches for it itself.
 */
function mapQuery(home: MapHome): string | null {
	const address = home.address?.trim()
		? [home.address.trim(), home.area?.trim()].filter(Boolean).join(', ')
		: null;
	if (address && home.position_looked_up) return streetAndTown(home) ?? address;
	return listingHasPosition(home) ? `${home.lat},${home.lng}` : address;
}

/**
 * The street, number and town of a home's address, without the flat's number,
 * the postal code or a town said twice. Null when no street can be read.
 */
function streetAndTown({ address, area }: MapHome): string | null {
	const parsed = address ? parseAddress(address) : null;
	if (!parsed) return null;
	const street = `${parsed.street} ${parsed.number}${(parsed.letter ?? '').toUpperCase()}`;
	return [street, parsed.town ?? townOfArea(area)].filter(Boolean).join(', ');
}

/**
 * A link that opens the home in the phone's or computer's own maps (for
 * directions). Null when there is neither position nor address.
 */
export function externalMapUrl(home: MapHome): string | null {
	const query = mapQuery(home);
	if (!query) return null;
	const url = new URL('https://www.google.com/maps/search/');
	url.searchParams.set('api', '1');
	url.searchParams.set('query', query);
	return url.href;
}

/**
 * A link to Google's Street View at the picture taken nearest the home. It takes
 * only a position, never an address, so a home without one has no link; a
 * looked-up position is used too, and may show the wrong house.
 */
export function streetViewUrl(home: { lat: number | null; lng: number | null }): string | null {
	if (!listingHasPosition(home)) return null;
	const url = new URL('https://www.google.com/maps/@');
	url.searchParams.set('api', '1');
	url.searchParams.set('map_action', 'pano');
	url.searchParams.set('viewpoint', `${home.lat},${home.lng}`);
	return url.href;
}

/** A link that asks the phone's or computer's maps for the walk to a home from where one stands. */
export function walkingDirectionsUrl(home: MapHome & { lat: number; lng: number }): string {
	const url = new URL('https://www.google.com/maps/dir/');
	url.searchParams.set('api', '1');
	url.searchParams.set('destination', mapQuery(home) ?? `${home.lat},${home.lng}`);
	url.searchParams.set('travelmode', 'walking');
	return url.href;
}

export type PlaceFeature = {
	type: 'Feature';
	properties: {
		id: string;
		name: string;
		/** The name as the map writes it, shortened when it is long. */
		label: string;
		/** Shorter still, for a map zoomed out to a whole town. */
		short: string;
		category: PlaceCategory;
		own: boolean;
	};
	geometry: { type: 'Point'; coordinates: [number, number] };
};

/**
 * The household's visible places (spec 7.8) on the map: own places as discs
 * with a symbol and their name, the defaults as small rings. A town centre is
 * left out, since its area's key mark is already there.
 */
export function placeFeatures(
	places: readonly {
		id: string;
		name: string;
		category: PlaceCategory;
		lat: number;
		lng: number;
		is_default: boolean;
	}[]
): PlaceFeature[] {
	return places
		.filter((place) => place.category !== 'centre' && listingHasPosition(place))
		.map((place) => ({
			type: 'Feature',
			properties: {
				id: place.id,
				name: place.name,
				label: shortName(place.name),
				short: shortName(place.name, 14),
				category: place.category,
				own: !place.is_default
			},
			geometry: { type: 'Point', coordinates: [place.lng, place.lat] }
		}));
}

/** A name may be 100 characters; on the map it must not cover the homes around it. */
const MAX_LABEL = 24;

/** The name cut at a word where there is one to cut at, else inside the word. */
export function shortName(name: string, max = MAX_LABEL): string {
	const letters = [...name.trim()];
	if (letters.length <= max) return letters.join('');
	const cut = letters.slice(0, max).join('');
	const space = cut.lastIndexOf(' ');
	return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** An own place farther than this from every home does not widen the map's first view. */
export const NEAR_PLACE_KM = 15;
/** The same for a listing's own map, which is there to show the streets around it. */
export const NEAR_HOME_KM = 3;

/**
 * The own places the map's first view makes room for. A workplace in another
 * town would zoom the homes together, so it waits for "Zoom to all".
 */
export function placesNearPins(
	places: readonly PlaceFeature[],
	pins: PinCollection,
	km = NEAR_PLACE_KM
): PlaceFeature[] {
	const at = ([lng, lat]: [number, number]) => ({ lat, lng });
	return places.filter(
		(place) =>
			place.properties.own &&
			pins.features.some(
				(pin) => distanceKm(at(pin.geometry.coordinates), at(place.geometry.coordinates)) <= km
			)
	);
}
