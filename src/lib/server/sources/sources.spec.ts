import { describe, expect, it, vi } from 'vitest';
import { SIMRISHAMN } from '#lib/area.ts';
import { runSources } from './index.ts';
import { mapQasaNode, qasa, type QasaNode } from './qasa.ts';
import {
	mapSimrishamnsBostaderObject,
	simrishamnsBostader,
	type SimrishamnsBostaderObject
} from './simrishamns-bostader.ts';
import type { SourceAdapter } from './types.ts';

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
		{ order: 3, type: 'floor_plan', url: 'https://images.example.com/plan.png' }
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
			images: ['https://images.example.com/1.png', 'https://images.example.com/2.png']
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
		const listings = await qasa.fetchListings(SIMRISHAMN, fetcher as unknown as typeof fetch);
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
		await expect(qasa.fetchListings(SIMRISHAMN, fetcher)).rejects.toThrow('Boom');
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
		const listings = await simrishamnsBostader.fetchListings(SIMRISHAMN, fetcher);
		expect(listings).toHaveLength(1);
	});

	it('fails on an error status', async () => {
		const fetcher = () => Promise.resolve(new Response('Down', { status: 503 }));
		await expect(simrishamnsBostader.fetchListings(SIMRISHAMN, fetcher)).rejects.toThrow('503');
	});
});

describe('runSources', () => {
	function fakeAdmin() {
		const rpc = vi.fn((_fn: string, args: { p_listings: unknown[] }) =>
			Promise.resolve({ data: { found: args.p_listings.length, new: 1 }, error: null })
		);
		const insert = vi.fn<(row: unknown) => Promise<{ error: null }>>(() =>
			Promise.resolve({ error: null })
		);
		const admin = { rpc, from: () => ({ insert }) };
		return { admin, rpc, insert };
	}

	it('saves each source and logs a run, even when one source fails', async () => {
		const { admin, rpc, insert } = fakeAdmin();
		const working: SourceAdapter = {
			name: 'qasa',
			fetchListings: () => Promise.resolve([mapQasaNode(qasaNode), mapQasaNode(qasaNode)])
		};
		const broken: SourceAdapter = {
			name: 'simrishamns_bostader',
			fetchListings: () => Promise.reject(new Error('Site down'))
		};

		const results = await runSources(
			admin as never,
			fetch,
			[working, broken],
			[SIMRISHAMN, SIMRISHAMN]
		);

		expect(results).toEqual([
			{ source: 'qasa', found: 1, new: 1, error: null },
			{ source: 'simrishamns_bostader', found: 0, new: 0, error: 'Site down' }
		]);
		// Duplicates across areas are sent once.
		expect(rpc).toHaveBeenCalledTimes(1);
		expect(rpc.mock.calls[0][1].p_listings).toHaveLength(1);
		expect(insert).toHaveBeenCalledTimes(2);
		expect(insert).toHaveBeenLastCalledWith(
			expect.objectContaining({ source: 'simrishamns_bostader', errors: 'Site down' })
		);
	});
});
