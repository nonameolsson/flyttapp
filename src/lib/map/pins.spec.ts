import { describe, expect, it } from 'vitest';
import type { FeedItem, FeedListing } from '#lib/listings/feed.ts';
import { distanceKm } from '#lib/scoring.ts';
import {
	areaFeatures,
	circleRing,
	countWithoutPosition,
	DEFAULT_BOUNDS,
	externalMapUrl,
	fitBounds,
	hasPosition,
	placeFeatures,
	placesNearPins,
	shortName,
	streetViewUrl,
	walkingDirectionsUrl,
	listingPin,
	pinBand,
	pinMark,
	pinFeatures
} from './pins.ts';

function item(
	id: string,
	options: {
		lat?: number | null;
		lng?: number | null;
		score?: number;
		verdict?: FeedItem['verdict'];
		hidden?: FeedItem['hidden'];
		notInterested?: boolean;
		isNew?: boolean;
		status?: FeedListing['status'];
	} = {}
): FeedItem {
	return {
		listing: {
			id,
			title: null,
			address: 'Storgatan 1',
			area: 'Simrishamn',
			lat: options.lat === undefined ? 55.5565 : options.lat,
			lng: options.lng === undefined ? 14.3532 : options.lng,
			position_looked_up: false,
			type: 'apartment',
			rooms: 2,
			size_m2: 50,
			rent_sek: 9000,
			available_from: null,
			available_to: null,
			closes_at: null,
			first_seen_at: '2026-12-01T10:00:00Z',
			balcony: null,
			garden: null,
			furnished: null,
			contract_type: 'unknown',
			sources: [],
			image: null,
			status: options.status ?? 'new',
			viewingAt: null,
			answerBy: null,
			notInterested: options.notInterested ?? false
		},
		result: {
			score: options.score ?? 60,
			factors: [],
			missing: [],
			overBudget: false,
			hidden: options.hidden ?? null,
			effectiveRent: 9000,
			distanceKm: 1
		},
		hidden: options.hidden ?? null,
		verdict: options.verdict ?? null,
		cost: null,
		isNew: options.isNew ?? false
	};
}

describe('pin bands', () => {
	it('lights strong matches, dashes set-aside listings and leaves the rest plain', () => {
		expect(pinBand(item('a', { verdict: 'strong_match' }))).toBe('strong');
		expect(pinBand(item('a'))).toBe('normal');
		expect(pinBand(item('a', { verdict: 'over_budget' }))).toBe('normal');
		expect(pinBand(item('a', { hidden: 'too_far', verdict: 'too_far' }))).toBe('set_aside');
		expect(pinBand(item('a', { notInterested: true }))).toBe('set_aside');
	});

	it('lets a set-aside listing win over a strong match', () => {
		expect(pinBand(item('a', { verdict: 'strong_match', notInterested: true }))).toBe('set_aside');
	});
});

describe('pin marks', () => {
	it('marks acted-on listings, and a signed home on its own', () => {
		expect(pinMark('new')).toBe('none');
		expect(pinMark('saved')).toBe('acted');
		expect(pinMark('rejected')).toBe('acted');
		expect(pinMark('signed')).toBe('signed');
	});
});

describe('pins', () => {
	it('turns listings with a position into points with their score, band and marks', () => {
		const pins = pinFeatures([
			item('a', { score: 91, verdict: 'strong_match', isNew: true, lat: 55.5, lng: 14.3 }),
			item('b', { score: 40, status: 'saved' })
		]);
		expect(pins.type).toBe('FeatureCollection');
		expect(pins.features).toHaveLength(2);
		expect(pins.features[0]).toEqual({
			type: 'Feature',
			properties: {
				id: 'a',
				score: 91,
				band: 'strong',
				isNew: true,
				status: 'new',
				mark: 'none'
			},
			// GeoJSON puts longitude first.
			geometry: { type: 'Point', coordinates: [14.3, 55.5] }
		});
		expect(pins.features[1].properties).toMatchObject({
			id: 'b',
			band: 'normal',
			status: 'saved',
			mark: 'acted'
		});
	});

	it('skips listings without a position, and counts them', () => {
		const items = [
			item('a'),
			item('manual', { lat: null, lng: null }),
			item('half', { lat: 55.5, lng: null }),
			item('nan', { lat: Number.NaN, lng: 14 }),
			item('far', { lat: 123, lng: 14 })
		];
		expect(pinFeatures(items).features.map((f) => f.properties.id)).toEqual(['a']);
		expect(countWithoutPosition(items)).toBe(4);
		expect(hasPosition(items[0])).toBe(true);
		expect(hasPosition(items[1])).toBe(false);
	});

	it('is empty without listings', () => {
		expect(pinFeatures([]).features).toEqual([]);
		expect(countWithoutPosition([])).toBe(0);
	});
});

describe('where the map starts', () => {
	const areas = [{ center: { lat: 55.5565, lng: 14.3532 } }];

	it('fits all pins', () => {
		const pins = pinFeatures([
			item('a', { lat: 55.4, lng: 14.1 }),
			item('b', { lat: 55.7, lng: 14.6 }),
			item('c', { lat: 55.5, lng: 14.3 })
		]);
		expect(fitBounds(pins, areas)).toEqual([
			[14.1, 55.4],
			[14.6, 55.7]
		]);
	});

	it('pads a single pin, so the map does not zoom all the way in', () => {
		const [[west, south], [east, north]] = fitBounds(pinFeatures([item('a')]), []);
		expect(east - west).toBeGreaterThan(0.02);
		expect(north - south).toBeGreaterThan(0.02);
		expect((west + east) / 2).toBeCloseTo(14.3532);
		expect((south + north) / 2).toBeCloseTo(55.5565);
	});

	it('falls back to the search areas, then to southern Sweden', () => {
		const none = pinFeatures([item('manual', { lat: null, lng: null })]);
		const [[west], [east]] = fitBounds(none, areas);
		expect(west).toBeLessThan(14.3532);
		expect(east).toBeGreaterThan(14.3532);
		expect(fitBounds(none, [])).toEqual(DEFAULT_BOUNDS);
	});
});

describe('search radius', () => {
	const center = { lat: 55.5565, lng: 14.3532 };

	it('draws a closed ring whose points are the radius from the center', () => {
		const ring = circleRing(center, 10);
		expect(ring[0]).toEqual(ring[ring.length - 1]);
		expect(ring).toHaveLength(65);
		for (const [lng, lat] of ring) {
			expect(distanceKm(center, { lat, lng })).toBeCloseTo(10, 1);
		}
	});

	it('gives each area a center mark and a ring, and no ring without a radius', () => {
		const areas = [
			{ id: 'a', name: 'Simrishamn', center },
			{ id: 'b', name: 'Ystad', center: { lat: 55.43, lng: 13.82 } }
		];
		const { centers, rings } = areaFeatures(areas, 15);
		expect(centers.map((c) => c.properties.name)).toEqual(['Simrishamn', 'Ystad']);
		expect(centers[0].geometry).toEqual({ type: 'Point', coordinates: [14.3532, 55.5565] });
		expect(rings).toHaveLength(2);
		expect(rings[0].geometry.type).toBe('LineString');
		expect(areaFeatures(areas, 0).rings).toEqual([]);
	});
});

describe('a listing page pin', () => {
	const base = {
		listing: { id: 'a', lat: 55.56, lng: 14.35, notInterested: false },
		status: 'new' as const,
		score: 82,
		hidden: null,
		verdict: 'strong_match' as const
	};

	it('is one pin where the listing is, never marked new', () => {
		const { features } = listingPin(base);
		expect(features).toHaveLength(1);
		expect(features[0].geometry.coordinates).toEqual([14.35, 55.56]);
		expect(features[0].properties).toMatchObject({
			id: 'a',
			score: 82,
			band: 'strong',
			isNew: false,
			mark: 'none'
		});
	});

	it('is set aside when not interested, and flagged once acted on', () => {
		const [pin] = listingPin({
			...base,
			status: 'applied',
			listing: { ...base.listing, notInterested: true }
		}).features;
		expect(pin.properties).toMatchObject({ band: 'set_aside', mark: 'acted' });
	});

	it('is missing without a position', () => {
		expect(listingPin({ ...base, listing: { ...base.listing, lat: null } }).features).toEqual([]);
	});
});

describe('the link to a maps app', () => {
	it('goes by position first', () => {
		expect(
			externalMapUrl({ lat: 55.56, lng: 14.35, address: 'Storgatan 1', area: 'Simrishamn' })
		).toBe('https://www.google.com/maps/search/?api=1&query=55.56%2C14.35');
	});

	it('names a home whose position was looked up by its address', () => {
		const home = {
			lat: 55.56,
			lng: 14.35,
			address: 'Storgatan 1',
			area: 'Simrishamn',
			position_looked_up: true
		};
		const search = new URL(externalMapUrl(home)!);
		expect(search.searchParams.get('query')).toBe('Storgatan 1, Simrishamn');
		const walk = new URL(walkingDirectionsUrl(home));
		expect(walk.searchParams.get('destination')).toBe('Storgatan 1, Simrishamn');
	});

	it('searches for the street, number and town of a looked-up home', () => {
		const query = (address: string, area: string) =>
			new URL(
				externalMapUrl({ lat: 58.4, lng: 15.6, address, area, position_looked_up: true })!
			).searchParams.get('query');
		expect(query('Storgatan 1 A lgh 1102, 582 24 Linköping', 'Linköping')).toBe(
			'Storgatan 1A, Linköping'
		);
		expect(query('Ryds Allé 1.111', 'Linköping')).toBe('Ryds Allé 1, Linköping');
	});

	it('falls back to the address and area', () => {
		const url = new URL(
			externalMapUrl({ lat: null, lng: null, address: 'Storgatan 1', area: 'Simrishamn' })!
		);
		expect(url.searchParams.get('query')).toBe('Storgatan 1, Simrishamn');
	});

	it('is missing with neither', () => {
		expect(externalMapUrl({ lat: null, lng: null, address: ' ', area: 'Simrishamn' })).toBeNull();
	});
});

describe('streetViewUrl', () => {
	it('opens the panorama nearest the position', () => {
		expect(streetViewUrl({ lat: 55.56, lng: 14.35 })).toBe(
			'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=55.56%2C14.35'
		);
	});

	it('is missing without a position', () => {
		expect(streetViewUrl({ lat: null, lng: null })).toBeNull();
	});
});

describe('placeFeatures', () => {
	it('draws own and default places but not the town centre', () => {
		const features = placeFeatures([
			{ id: 'a', name: 'Jobbet', category: 'work', lat: 55.5, lng: 14.3, is_default: false },
			{
				id: 'b',
				name: 'Exempelbutiken',
				category: 'grocery',
				lat: 55.6,
				lng: 14.2,
				is_default: true
			},
			{ id: 'c', name: 'Exempelby', category: 'centre', lat: 55.55, lng: 14.35, is_default: true }
		]);
		expect(features.map((f) => [f.properties.id, f.properties.own])).toEqual([
			['a', true],
			['b', false]
		]);
		expect(features[0].geometry.coordinates).toEqual([14.3, 55.5]);
	});
});

describe('a place name on the map', () => {
	it('keeps a short name and cuts a long one at a word', () => {
		expect(shortName('Jobbet')).toBe('Jobbet');
		expect(shortName('Förskolan Solrosen avdelning Blåklockan')).toBe('Förskolan Solrosen…');
	});

	it('is shorter where the map is zoomed out', () => {
		expect(shortName('Förskolan Solrosen', 14)).toBe('Förskolan…');
	});

	it('cuts inside a word that is too long on its own', () => {
		expect(shortName('Verksamhetsutvecklingskontoret')).toBe('Verksamhetsutvecklingsko…');
	});
});

describe('own places in the view', () => {
	const place = (id: string, lat: number, lng: number, is_default = false) => ({
		id,
		name: id,
		category: is_default ? ('grocery' as const) : ('work' as const),
		lat,
		lng,
		is_default
	});
	const pins = pinFeatures([item('home')]);
	const places = placeFeatures([
		place('near', 55.5565, 14.45),
		place('far', 55.6, 13.0),
		place('shop', 55.56, 14.36, true)
	]);

	it('makes room at first for own places near a home, not for one in another town', () => {
		expect(placesNearPins(places, pins).map((p) => p.properties.id)).toEqual(['near']);
		expect(placesNearPins(places, pinFeatures([]))).toEqual([]);
		expect(placesNearPins(places, pins, 1)).toEqual([]);
	});

	it('widens the bounds to the places it is given', () => {
		const [[west], [east]] = fitBounds(pins, [], places);
		expect(west).toBe(13);
		expect(east).toBe(14.45);
	});

	it('shows places alone when there are no homes or areas', () => {
		const [[west], [east]] = fitBounds(pinFeatures([]), [], [places[0]]);
		expect((west + east) / 2).toBeCloseTo(14.45);
	});
});
