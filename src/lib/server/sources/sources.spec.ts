import { describe, expect, it, vi } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import { boioTownSlug, createBoio, mapBoioPage } from './boio.ts';
import { runSources, sourcesInUse } from './index.ts';
import { mapQasaNode, qasa, type QasaNode } from './qasa.ts';
import {
	mapSimrishamnsBostaderObject,
	simrishamnsBostader,
	type SimrishamnsBostaderObject
} from './simrishamns-bostader.ts';
import { SourceBusy, type SourceAdapter } from './types.ts';
import type { Json } from '#lib/supabase/database.types.ts';

// Made-up records in the shape each source returns.

const qasaNode: QasaNode = {
	id: '1000001',
	title: null,
	description: 'Nyrenoverad lägenhet med balkong. Byggnaden uppförd 1972.',
	homeType: 'apartment',
	shared: false,
	firstHand: false,
	furnished: true,
	roomCount: 3,
	squareMeters: 72,
	rent: 9000,
	monthlyCost: 9540,
	currency: 'SEK',
	startDate: '2027-02-01T00:00:00+00:00',
	endDate: null,
	publishedAt: '2026-12-18T09:00:00Z',
	displayStreetNumber: false,
	location: {
		locality: 'Simrishamn',
		streetNumber: '12',
		route: 'Exempelgatan',
		point: { lat: 55.55, lon: 14.35 }
	},
	uploads: [
		{ order: 2, type: 'home_picture', url: 'https://images.example.com/2.png' },
		{ order: 1, type: 'home_picture', url: 'https://images.example.com/1.png' },
		{ order: 3, type: 'home_layout_picture', url: 'https://images.example.com/plan.pdf' }
	]
};

const sbObject: SimrishamnsBostaderObject = {
	Id: '9999-0001',
	Adress1: 'Påhittade vägen 3 B',
	Adress3: 'Simrishamn',
	AreaName: 'Simrishamn - Exempel',
	AvailableDate: '2027-03-01T00:00:00',
	TotalCost: 8100,
	Cost: 8100,
	NoOfRooms: 3,
	Size: 74,
	YearBuilt: 1968,
	YearRebuilt: 0,
	ObjectGroupName: 'Lägenhet',
	ObjectTypeName: '3 rum och kök',
	ObjectProperties: [{ TextWeb: 'Varmhyra' }, { TextWeb: 'Hushållsel Ingår ej i hyran' }],
	DetailsUrl: '/ledigt/detalj/id/9999-0001',
	ShowDateStart: '2026-12-18T00:00:00',
	ShowDateEnd: '2026-12-28T00:00:00',
	Latitude: 55.55,
	Longitude: 14.34,
	FirstImage: { Guid: 'abc-123', Extension: '.jpg' }
};

describe('Qasa adapter', () => {
	it('maps a search result into the common model', () => {
		expect(mapQasaNode(qasaNode)).toMatchObject({
			external_id: '1000001',
			url: 'https://qasa.com/se/sv/home/1000001',
			posted_at: '2026-12-18T09:00:00Z',
			// The street number is hidden by the landlord.
			address: 'Exempelgatan',
			area: 'Simrishamn',
			lat: 55.55,
			lng: 14.35,
			type: 'apartment',
			rooms: 3,
			size_m2: 72,
			// What the tenant pays, service fee included.
			rent_sek: 9540,
			balcony: true,
			build_year: 1972,
			available_from: '2027-02-01',
			available_to: null,
			contract_type: 'second_hand',
			furnished: true,
			images: ['https://images.example.com/1.png', 'https://images.example.com/2.png'],
			raw: { floorPlans: ['https://images.example.com/plan.pdf'] }
		});
	});

	it('treats shared homes as rooms and cottages as houses', () => {
		expect(mapQasaNode({ ...qasaNode, shared: true }).type).toBe('room');
		expect(mapQasaNode({ ...qasaNode, homeType: 'cottage' }).type).toBe('house');
		expect(mapQasaNode({ ...qasaNode, homeType: 'something_new' }).type).toBe('other');
	});

	it('pages through the search and identifies itself', async () => {
		const fetcher = vi.fn((_url: string, init?: RequestInit) => {
			const body = JSON.parse(init!.body as string) as { variables: { offset: number } };
			const offset = body.variables.offset;
			return Promise.resolve(
				Response.json({
					data: {
						homeIndexSearch: {
							documents: {
								hasNextPage: offset === 0,
								totalCount: 2,
								nodes: [{ ...qasaNode, id: String(offset + 1) }]
							}
						}
					}
				})
			);
		});
		const listings = await qasa.fetchListings('se/simrishamn', fetcher as unknown as typeof fetch);
		expect(listings.map((l) => l.external_id)).toEqual(['1', '51']);
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toBe('https://api.qasa.com/graphql');
		expect((init!.headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp\//);
		const sent = JSON.parse(init!.body as string) as {
			variables: { params: { areaIdentifier: string[] } };
		};
		expect(sent.variables.params.areaIdentifier).toEqual(['se/simrishamn']);
	});

	it('fails on GraphQL errors', async () => {
		const fetcher = () => Promise.resolve(Response.json({ errors: [{ message: 'Boom' }] }));
		await expect(qasa.fetchListings('se/simrishamn', fetcher)).rejects.toThrow('Boom');
	});
});

describe('Simrishamns Bostäder adapter', () => {
	it('maps a vacancy into the common model', () => {
		expect(mapSimrishamnsBostaderObject(sbObject)).toMatchObject({
			external_id: '9999-0001',
			url: 'https://www.simrishamnsbostader.se/ledigt/detalj/id/9999-0001',
			address: 'Påhittade vägen 3 B',
			area: 'Simrishamn',
			type: 'apartment',
			rooms: 3,
			size_m2: 74,
			rent_sek: 8100,
			build_year: 1968,
			renovation_year: null,
			available_from: '2027-03-01',
			closes_at: '2026-12-28',
			contract_type: 'first_hand',
			images: [
				'https://www.simrishamnsbostader.se/Content/ImageUrl?guid=abc-123&width=1024&height=768&crop=False&extension=.jpg'
			]
		});
		expect(mapSimrishamnsBostaderObject(sbObject).description).toContain('Varmhyra');
	});

	it('reads the JSON list that comes as a string', async () => {
		const fetcher = () =>
			Promise.resolve(
				Response.json({ status: 'success', data: JSON.stringify([sbObject, { nope: true }]) })
			);
		const listings = await simrishamnsBostader.fetchListings('simrishamns_bostader', fetcher);
		expect(listings).toHaveLength(1);
	});

	it('fails on an error status', async () => {
		const fetcher = () => Promise.resolve(new Response('Down', { status: 503 }));
		await expect(
			simrishamnsBostader.fetchListings('simrishamns_bostader', fetcher)
		).rejects.toThrow('503');
	});
});

// A made-up Boio listing page with the schema.org data Boio publishes.
function boioPage(blocks: unknown[], text = ''): string {
	const scripts = blocks
		.map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
		.join('');
	// The page's own script mentions the JSON-LD type in a string, which must not confuse parsing.
	return `<html><head>${scripts}<script>self.x=["application/ld+json","<x>"]</script></head><body>${text}</body></html>`;
}

const boioListing = {
	'@context': 'https://schema.org',
	'@type': 'RealEstateListing',
	name: '3 rum och kök',
	url: 'https://boio.se/objekt/pahittade-vagen-3-b-exempelby-9999-0001',
	datePosted: '2026-12-01',
	offers: { '@type': 'Offer', price: 8100, priceCurrency: 'SEK', validThrough: '2026-12-28' },
	about: {
		'@type': ['Apartment', 'Residence'],
		address: { streetAddress: 'Påhittade vägen 3 B', addressLocality: 'Exempelby' },
		floorSize: { value: 74, unitCode: 'MTK' },
		numberOfRooms: 3
	}
};

function townPage(urls: string[]): string {
	return boioPage([
		{ '@type': 'BreadcrumbList', itemListElement: [] },
		{
			'@type': 'ItemList',
			numberOfItems: urls.length,
			itemListElement: urls.map((url, i) => ({ '@type': 'ListItem', position: i + 1, url }))
		}
	]);
}

describe('Boio adapter', () => {
	const boio = createBoio({ pauseMs: 0 });

	it('names towns the way Boio does', () => {
		expect(boioTownSlug('Gärsnäs')).toBe('garsnas');
		expect(boioTownSlug('Simrishamn')).toBe('simrishamn');
		expect(boioTownSlug(' Övre Ullerud ')).toBe('ovre-ullerud');
		expect(boio.keyFor(SIMRISHAMN)).toBe('simrishamn');
	});

	it('maps a listing page into the common model', () => {
		const listing = mapBoioPage(
			boioListing.url,
			boioPage([boioListing], '<p>Ett förstahandskontrakt direkt med hyresvärden.</p>')
		);
		expect(listing).toMatchObject({
			external_id: 'pahittade-vagen-3-b-exempelby-9999-0001',
			url: boioListing.url,
			posted_at: '2026-12-01',
			title: '3 rum och kök',
			address: 'Påhittade vägen 3 B',
			area: 'Exempelby',
			type: 'apartment',
			rooms: 3,
			size_m2: 74,
			rent_sek: 8100,
			closes_at: '2026-12-28',
			contract_type: 'first_hand',
			images: []
		});
		expect(mapBoioPage(boioListing.url, boioPage([]))).toBeNull();
	});

	it('reads the town page, then each listing, and skips listings let out meanwhile', async () => {
		const gone = 'https://boio.se/objekt/borttagen-1-exempelby-1';
		const fetcher = vi.fn((url: string) => {
			if (url === 'https://boio.se/hyra/exempelby')
				return Promise.resolve(
					new Response(townPage([boioListing.url, gone, 'https://evil.example/x']))
				);
			if (url === boioListing.url) return Promise.resolve(new Response(boioPage([boioListing])));
			return Promise.resolve(new Response('Not found', { status: 404 }));
		});
		const listings = await boio.fetchListings('exempelby', fetcher as unknown as typeof fetch);
		expect(listings.map((l) => l.external_id)).toEqual(['pahittade-vagen-3-b-exempelby-9999-0001']);
		// One town page (under a full page, so no second page) and two listing pages.
		expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
			'https://boio.se/hyra/exempelby',
			boioListing.url,
			gone
		]);
		const init = fetcher.mock.calls[0] as unknown as [string, RequestInit];
		expect((init[1].headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp\//);
	});

	it('treats a town Boio has no page for as empty', async () => {
		const fetcher = () => Promise.resolve(new Response('Not found', { status: 404 }));
		await expect(boio.fetchListings('exempelby-centrum', fetcher)).resolves.toEqual([]);
	});

	// A big made-up town: `pages` full town pages, then no more.
	function bigTown(pages: number) {
		const urlsOn = (page: number) =>
			Array.from({ length: 48 }, (_, i) => `https://boio.se/objekt/storgatan-${page}-${i}`);
		const fetcher = vi.fn((url: string) => {
			const page = url.endsWith('/hyra/storstad') ? 1 : Number(/\/sida\/(\d+)$/.exec(url)?.[1]);
			if (page) {
				return Promise.resolve(
					page <= pages ? new Response(townPage(urlsOn(page))) : new Response('', { status: 404 })
				);
			}
			return Promise.resolve(new Response(boioPage([{ ...boioListing, url }])));
		});
		return { fetcher, urlsOn };
	}

	it('fills in a big town over several runs instead of failing', async () => {
		const { fetcher } = bigTown(2);
		const listings = await boio.fetchListings('storstad', fetcher as unknown as typeof fetch);
		// Two town pages, a third that is missing, and ten new listing pages.
		expect(fetcher).toHaveBeenCalledTimes(3 + 10);
		expect(listings).toHaveLength(10);
		expect(listings[0].raw).toMatchObject({ town: 'storstad' });

		// The next run reuses those ten and reads ten more.
		const saved = new Map(listings.map((listing) => [listing.external_id, listing.raw]));
		fetcher.mockClear();
		const next = await boio.fetchListings('storstad', fetcher as unknown as typeof fetch, saved);
		expect(fetcher).toHaveBeenCalledTimes(3 + 10);
		expect(next).toHaveLength(20);
	});

	it('keeps saved listings from pages past the last one it reads', async () => {
		const { fetcher } = bigTown(6);
		const record = (url: string, town: string) => ({
			listing: { ...boioListing, url },
			contract: 'first_hand',
			town
		});
		const saved = new Map<string, Json>([
			['far-away-1', record('https://boio.se/objekt/far-away-1', 'storstad')],
			['other-town-1', record('https://boio.se/objekt/other-town-1', 'annanstad')]
		]);
		const listings = await boio.fetchListings(
			'storstad',
			fetcher as unknown as typeof fetch,
			saved
		);
		const ids = listings.map((listing) => listing.external_id);
		expect(ids).toContain('far-away-1');
		expect(ids).not.toContain('other-town-1');
		// Five town pages and ten listing pages, never the sixth town page.
		expect(fetcher).toHaveBeenCalledTimes(5 + 10);
	});

	it('fails on an error status', async () => {
		const fetcher = () => Promise.resolve(new Response('Down', { status: 503 }));
		await expect(boio.fetchListings('exempelby', fetcher)).rejects.toThrow('503');
	});

	it('reads only new listings, reusing what was saved for known ones', async () => {
		const pages = (url: string) =>
			Promise.resolve(
				new Response(url.includes('/hyra/') ? townPage([boioListing.url]) : boioPage([boioListing]))
			);
		const first = await boio.fetchListings('exempelby', pages as unknown as typeof fetch);
		const saved = new Map([[first[0].external_id, first[0].raw]]);
		const fetcher = vi.fn(() => Promise.resolve(new Response(townPage([boioListing.url]))));
		const again = await boio.fetchListings('exempelby', fetcher, saved);
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(again).toEqual(first);
	});

	it('stops for the hour when Boio asks to slow down', async () => {
		const fetcher = vi.fn((url: string) =>
			Promise.resolve(
				url.includes('/hyra/')
					? new Response(townPage([boioListing.url, `${boioListing.url}-2`]))
					: new Response('Slow down', { status: 429 })
			)
		);
		await expect(
			boio.fetchListings('exempelby', fetcher as unknown as typeof fetch)
		).rejects.toBeInstanceOf(SourceBusy);
		expect(fetcher).toHaveBeenCalledTimes(2);
	});
});

describe('source keys', () => {
	it('searches Qasa per area id and landlords only where they are turned on', () => {
		expect(qasa.keyFor(SIMRISHAMN)).toBe('se/simrishamn');
		expect(qasa.keyFor({ name: 'Testby', qasaArea: null, landlords: [] })).toBeNull();
		expect(simrishamnsBostader.keyFor(SIMRISHAMN)).toBe('simrishamns_bostader');
		expect(
			simrishamnsBostader.keyFor({ name: 'Ystad', qasaArea: 'se/ystad', landlords: [] })
		).toBeNull();
	});
});

describe('runSources', () => {
	function fakeAdmin(paused: { source: string; reason: string | null }[] = []) {
		const rpc = vi.fn(
			(_fn: string, args: { p_listings: { external_id: string }[]; p_household: string }) =>
				Promise.resolve({ data: { found: args.p_listings.length, new: 1 }, error: null })
		);
		const insert = vi.fn<(row: unknown) => Promise<{ error: null }>>(() =>
			Promise.resolve({ error: null })
		);
		const admin = {
			rpc,
			from: (table: string) =>
				table === 'source_pause'
					? { select: () => Promise.resolve({ data: paused, error: null }) }
					: { insert }
		};
		return { admin, rpc, insert };
	}

	const listing = (id: string) => ({ ...mapQasaNode(qasaNode), external_id: id });

	it('fetches each area once and gives each household only its own areas', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const fetchListings = vi.fn((key: string) =>
			Promise.resolve(key === 'se/simrishamn' ? [listing('s1'), listing('s2')] : [listing('y1')])
		);
		const adapter: SourceAdapter = { name: 'qasa', keyFor: qasa.keyFor, fetchListings };

		const results = await runSources(
			admin as never,
			fetch,
			[adapter],
			[
				{
					id: 'house-a',
					areas: [SIMRISHAMN, { name: 'Ystad', qasaArea: 'se/ystad', landlords: [] }]
				},
				{
					id: 'house-b',
					areas: [{ name: 'Simrishamn', qasaArea: 'se/simrishamn', landlords: [] }]
				},
				{ id: 'house-c', areas: [] }
			]
		);

		expect(fetchListings).toHaveBeenCalledTimes(2);
		const sent = Object.fromEntries(
			rpc.mock.calls.map(([, args]) => [
				args.p_household,
				args.p_listings.map((l) => l.external_id).sort()
			])
		);
		expect(sent).toEqual({ 'house-a': ['s1', 's2', 'y1'], 'house-b': ['s1', 's2'], 'house-c': [] });
		expect(results).toEqual([{ source: 'qasa', found: 3, new: 1, error: null }]);
		expect(insert).toHaveBeenCalledTimes(1);
	});

	it('logs a failing source and keeps going', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const working: SourceAdapter = {
			name: 'qasa',
			keyFor: qasa.keyFor,
			fetchListings: () => Promise.resolve([listing('s1'), listing('s1')])
		};
		const broken: SourceAdapter = {
			name: 'simrishamns_bostader',
			keyFor: simrishamnsBostader.keyFor,
			fetchListings: () => Promise.reject(new Error('Site down'))
		};

		const results = await runSources(
			admin as never,
			fetch,
			[working, broken],
			[{ id: 'house-a', areas: [SIMRISHAMN] }]
		);

		expect(results).toEqual([
			{ source: 'qasa', found: 1, new: 1, error: null },
			{
				source: 'simrishamns_bostader',
				found: 0,
				new: 0,
				error: 'Site down',
				failedKeys: ['simrishamns_bostader']
			}
		]);
		// Duplicates are sent once, and nothing is saved from the failing source.
		expect(rpc).toHaveBeenCalledTimes(1);
		expect(rpc.mock.calls[0][1].p_listings).toHaveLength(1);
		expect(insert).toHaveBeenCalledTimes(2);
		expect(insert).toHaveBeenLastCalledWith(
			expect.objectContaining({
				source: 'simrishamns_bostader',
				errors: 'Site down',
				keys: ['simrishamns_bostader'],
				failed_keys: ['simrishamns_bostader']
			})
		);
	});

	it('saves the households a failing key does not concern', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const adapter: SourceAdapter = {
			name: 'qasa',
			keyFor: qasa.keyFor,
			fetchListings: (key) =>
				key === 'se/ystad'
					? Promise.reject(new Error('HTTP 500'))
					: Promise.resolve([listing('s1')])
		};

		const results = await runSources(
			admin as never,
			fetch,
			[adapter],
			[
				{ id: 'house-a', areas: [SIMRISHAMN] },
				{ id: 'house-b', areas: [{ name: 'Ystad', qasaArea: 'se/ystad', landlords: [] }] }
			]
		);

		// Only the household whose areas all came through is saved, so nothing
		// of the other one's is marked removed.
		expect(rpc.mock.calls.map(([, args]) => args.p_household)).toEqual(['house-a']);
		expect(results).toEqual([
			{ source: 'qasa', found: 1, new: 1, error: 'se/ystad: HTTP 500', failedKeys: ['se/ystad'] }
		]);
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				keys: ['se/simrishamn', 'se/ystad'],
				failed_keys: ['se/ystad']
			})
		);
	});

	it('skips a busy source without saving or reporting a failure', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const busy: SourceAdapter = {
			name: 'boio',
			keyFor: () => 'exempelby',
			fetchListings: () => Promise.reject(new SourceBusy('Boio asked to slow down'))
		};
		const results = await runSources(
			admin as never,
			fetch,
			[busy],
			[{ id: 'house-a', areas: [SIMRISHAMN] }]
		);
		expect(results).toEqual([
			{ source: 'boio', found: 0, new: 0, error: null, skipped: 'Boio asked to slow down' }
		]);
		expect(rpc).not.toHaveBeenCalled();
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ source: 'boio', errors: null, found: null, skipped: 'busy' })
		);
	});

	it('does not ask a paused source and logs the run as paused', async () => {
		const { admin, rpc, insert } = fakeAdmin([{ source: 'boio', reason: 'Asked us to stop' }]);
		const fetchListings = vi.fn(() => Promise.resolve([listing('b1')]));
		const paused: SourceAdapter = { name: 'boio', keyFor: () => 'exempelby', fetchListings };
		const working: SourceAdapter = {
			name: 'qasa',
			keyFor: qasa.keyFor,
			fetchListings: () => Promise.resolve([listing('s1')])
		};

		const results = await runSources(
			admin as never,
			fetch,
			[paused, working],
			[{ id: 'house-a', areas: [SIMRISHAMN] }]
		);

		expect(fetchListings).not.toHaveBeenCalled();
		expect(results).toEqual([
			{
				source: 'boio',
				found: 0,
				new: 0,
				error: null,
				skipped: 'Asked us to stop',
				paused: true
			},
			{ source: 'qasa', found: 1, new: 1, error: null }
		]);
		// Only the working source is saved, so nothing from the paused one is marked removed.
		expect(rpc.mock.calls.map(([, args]) => args.p_listings.length)).toEqual([1]);
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({ source: 'boio', errors: null, found: null, skipped: 'paused' })
		);
		expect(insert).toHaveBeenLastCalledWith(
			expect.objectContaining({ source: 'qasa', found: 1, skipped: null })
		);
	});

	it('skips a paused source for an area refresh too', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const fetchListings = vi.fn(() => Promise.resolve([listing('b1')]));
		const results = await runSources(
			admin as never,
			fetch,
			[{ name: 'boio', keyFor: () => 'exempelby', fetchListings }],
			[{ id: 'house-a', areas: [SIMRISHAMN] }],
			{ log: false, paused: new Map([['boio', null]]) }
		);
		expect(fetchListings).not.toHaveBeenCalled();
		expect(rpc).not.toHaveBeenCalled();
		expect(insert).not.toHaveBeenCalled();
		expect(results).toEqual([
			{ source: 'boio', found: 0, new: 0, error: null, skipped: '', paused: true }
		]);
	});

	it('skips the log for a source no household uses, but clears it for every household', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const fetchListings = vi.fn(() => Promise.resolve([listing('b1')]));
		const adapter: SourceAdapter = {
			name: 'simrishamns_bostader',
			keyFor: simrishamnsBostader.keyFor,
			fetchListings
		};

		const results = await runSources(
			admin as never,
			fetch,
			[adapter],
			[{ id: 'house-a', areas: [{ name: 'Ystad', qasaArea: 'se/ystad', landlords: [] }] }]
		);

		expect(fetchListings).not.toHaveBeenCalled();
		expect(rpc).toHaveBeenCalledWith('ingest_listings', {
			p_source: 'simrishamns_bostader',
			p_listings: [],
			p_household: 'house-a'
		});
		expect(results).toEqual([]);
		expect(insert).not.toHaveBeenCalled();
	});

	it('does not log a run for one household', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const adapter: SourceAdapter = {
			name: 'qasa',
			keyFor: qasa.keyFor,
			fetchListings: () => Promise.resolve([listing('s1')])
		};
		const results = await runSources(
			admin as never,
			fetch,
			[adapter],
			[{ id: 'house-a', areas: [SIMRISHAMN] }],
			{ log: false }
		);
		expect(results).toEqual([{ source: 'qasa', found: 1, new: 1, error: null }]);
		expect(rpc).toHaveBeenCalledTimes(1);
		expect(insert).not.toHaveBeenCalled();
	});

	it('reuses keys fetched recently and fetches and keeps only the new ones', async () => {
		const { admin: base, rpc } = fakeAdmin();
		const query = {
			select: () => query,
			eq: vi.fn(() => query),
			in: vi.fn(() => query),
			gte: vi.fn(() =>
				Promise.resolve({
					data: [{ key: 'se/simrishamn', listings: [listing('s1')] }],
					error: null
				})
			)
		};
		const upsert = vi.fn(() => Promise.resolve({ error: null }));
		const from = vi.fn(() => ({ ...query, upsert }));
		const fetchListings = vi.fn(() => Promise.resolve([listing('y1')]));
		const adapter: SourceAdapter = { name: 'qasa', keyFor: qasa.keyFor, fetchListings };

		const results = await runSources(
			{ ...base, from } as never,
			fetch,
			[adapter],
			[
				{
					id: 'house-a',
					areas: [SIMRISHAMN, { name: 'Ystad', qasaArea: 'se/ystad', landlords: [] }]
				}
			],
			{ log: false, store: true, reuseMinutes: 75, paused: new Map() }
		);

		expect(query.in).toHaveBeenCalledWith('key', ['se/simrishamn', 'se/ystad']);
		expect(fetchListings).toHaveBeenCalledTimes(1);
		expect(fetchListings).toHaveBeenCalledWith('se/ystad', fetch, undefined);
		expect(upsert).toHaveBeenCalledTimes(1);
		expect(upsert).toHaveBeenCalledWith(
			expect.objectContaining({ source: 'qasa', key: 'se/ystad', listings: [listing('y1')] })
		);
		// The household still receives both areas, so nothing is marked removed by mistake.
		expect(rpc.mock.calls[0][1].p_listings.map((l) => l.external_id).sort()).toEqual(['s1', 'y1']);
		expect(results).toEqual([{ source: 'qasa', found: 2, new: 1, error: null }]);
	});
});

describe('sourcesInUse', () => {
	it('names the sources some household area asks', () => {
		const withLandlord = { ...SIMRISHAMN, landlords: ['simrishamns_bostader'] };
		const households = [
			{ id: 'h1', areas: [{ ...SIMRISHAMN, landlords: [] }] },
			{ id: 'h2', areas: [withLandlord] }
		];
		expect(sourcesInUse([qasa, simrishamnsBostader], households)).toEqual([
			'qasa',
			'simrishamns_bostader'
		]);
		expect(sourcesInUse([simrishamnsBostader], [households[0]])).toEqual([]);
	});
});
