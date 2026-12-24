import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createStenaFastigheter,
	mapStenaHome,
	stenaMunicipality,
	type StenaHome
} from './stena-fastigheter.ts';
import { SourceBusy } from './types.ts';

// Made-up homes in the shape Stena's list has.
type Apartment = NonNullable<StenaHome['marketApartment']>;
const home = (fields: Partial<StenaHome> = {}, apartment: Partial<Apartment> = {}): StenaHome => ({
	id: 'home-1',
	moveInDate: '2027-03-01T00:00:00',
	monthlyRent: 9100.4,
	queueType: 'FIRST_COME_FIRST_SERVED',
	isEarlierMoveInDatePossible: true,
	moveOutDate: null,
	requirementProfile: { audience: 'EVERYONE' },
	region: { name: 'Nacka' },
	community: { name: 'Fisksätra' },
	apartmentListingQueuePublication: [{ publishAt: '2026-12-16T12:39:31.47' }],
	responsibleOrganizationUser: { firstName: 'Påhittad' },
	marketApartment: {
		listingDescription:
			'<h3 id="x">Ljus tvåa</h3>\n<p>Nära <strong>havet</strong> &amp; skogen.</p>',
		balcony: 'GLASS',
		balconyOrientation: 'WEST',
		hasPrivatePatio: null,
		hasElevator: true,
		marketApartmentMedia: [{ mediaFileUrl: 'https://example.com/a.jpg?X-Amz-Expires=3600' }],
		space: {
			landlordCustomId: '10000-20000',
			apartmentId: '1201',
			usableArea: 55.5,
			roomCount: 2,
			firstFloor: 2,
			categoryDisplay: '2 RoK',
			building: { realEstate: { landlord: { logo: 'https://example.com/logo' } } },
			address: {
				street: 'Påhittade gatan',
				streetNumber: '1A',
				postalCode: '13300',
				city: 'Saltsjöbaden'
			}
		},
		...apartment
	},
	...fields
});

const inTown = (id: string, region: string, city = region) =>
	home({ id, region: { name: region }, community: null }, { space: { address: { city } } });

/** Answers with these pages of homes. */
const answering = (pages: unknown[][], total = pages.flat().length) =>
	vi.fn((input: string | URL | Request) => {
		const page = Number(
			new URL(input instanceof Request ? input.url : input).searchParams.get('page')
		);
		return Promise.resolve(
			Response.json({
				meta: { page, pageAmount: pages.length, totalAmount: total },
				data: pages[page] ?? []
			})
		);
	});

afterEach(() => vi.restoreAllMocks());

describe('mapStenaHome', () => {
	it('maps a home into the common model', () => {
		expect(mapStenaHome(home())).toMatchObject({
			external_id: 'home-1',
			url: 'https://minasidor.stenafastigheter.se/privat/ledigt-att-hyra?url=/objekt/home-1/10000-20000',
			posted_at: '2026-12-16',
			title: '2 RoK, Påhittade gatan 1A',
			address: 'Påhittade gatan 1A, 13300 Saltsjöbaden',
			area: 'Saltsjöbaden',
			type: 'apartment',
			rooms: 2,
			size_m2: 55.5,
			rent_sek: 9100,
			balcony: true,
			garden: null,
			available_from: '2027-03-01',
			closes_at: null,
			contract_type: 'first_hand',
			images: []
		});
	});

	it('gives the text without markup, then the facts', () => {
		expect(mapStenaHome(home()).description).toBe(
			[
				'Först till kvarn: ansök på Stena Fastigheters Mina sidor.',
				'',
				'Ljus tvåa',
				'',
				'Nära havet & skogen.',
				'',
				'Område: Fisksätra',
				'Lägenhetsnummer: 1201',
				'Våning: 2',
				'Hiss: ja',
				'Inglasad balkong',
				'Balkong mot väster',
				'Tidigare inflyttning är möjlig.'
			].join('\n')
		);
	});

	it('says first come only when the list does', () => {
		expect(mapStenaHome(home({ queueType: 'QUEUE_POINTS' })).description).not.toContain('kvarn');
		expect(mapStenaHome(home({ queueType: null })).description).not.toContain('kvarn');
	});

	it('does not count a French balcony, and counts a patio', () => {
		const found = mapStenaHome(home({}, { balcony: 'FRENCH', hasPrivatePatio: true }));
		expect([found.balcony, found.garden]).toEqual([null, true]);
		expect(found.description).not.toContain('Balkong mot');
	});

	it('keeps no signed addresses and no staff in the saved record', () => {
		const raw = JSON.stringify(mapStenaHome(home()).raw);
		expect(raw).toContain('10000-20000');
		expect(raw).not.toContain('example.com');
		expect(raw).not.toContain('Påhittad"');
	});

	it('survives a home with nothing but an id', () => {
		expect(mapStenaHome({ id: 'x' })).toMatchObject({
			url: 'https://minasidor.stenafastigheter.se/privat/ledigt-att-hyra?url=/objekt/x',
			title: null,
			description: null,
			address: null,
			rent_sek: null
		});
	});
});

describe('stenaMunicipality', () => {
	it.each([
		['Nacka', 'Saltsjöbaden', 'Nacka'],
		['Landskrona', 'Landskrona', 'Landskrona'],
		// A district of Malmö that only the postal town places.
		['Fosie', 'Malmö', 'Malmö'],
		['Vårberg', 'Skärholmen', 'Stockholm'],
		// The region is nearer than the postal town.
		['Nacka', 'Stockholm', 'Nacka'],
		['Exempelby', 'Exempelstad', null]
	])('of %s, %s is %s', (region, city, municipality) => {
		expect(stenaMunicipality(inTown('a', region, city))).toBe(municipality);
	});
});

describe('the adapter', () => {
	const area = (name: string, landlords: string[], municipality?: string) => ({
		name,
		qasaArea: null,
		landlords,
		municipality
	});

	it('runs once per municipality that turned it on', () => {
		const { keyFor } = createStenaFastigheter();
		expect(keyFor(area('Fisksätra', ['stena_fastigheter'], 'Nacka'))).toBe('nacka');
		expect(keyFor(area('Landskrona', ['stena_fastigheter']))).toBe('landskrona');
		expect(keyFor(area('Nacka', []))).toBeNull();
	});

	it('reads every page once and gives each municipality its own homes', async () => {
		const fetcher = answering([
			[inTown('a', 'Nacka'), inTown('b', 'Landskrona')],
			[inTown('c', 'Fosie', 'Malmö'), inTown('d', 'Landskrona')]
		]);
		const source = createStenaFastigheter();
		const ids = async (key: string) =>
			(await source.fetchListings(key, fetcher)).map((l) => l.external_id);
		expect(await ids('landskrona')).toEqual(['b', 'd']);
		expect(await ids('nacka')).toEqual(['a']);
		expect(await ids('malmö')).toEqual(['c']);
		expect(await ids('stockholm')).toEqual([]);
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('leaves out homes that only some may rent', async () => {
		const fetcher = answering([
			[home({ id: 'a' }), home({ id: 'b', requirementProfile: { audience: 'STUDENT' } })]
		]);
		const found = await createStenaFastigheter().fetchListings('nacka', fetcher);
		expect(found.map((l) => l.external_id)).toEqual(['a']);
	});

	it('logs a place it does not know', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const fetcher = answering([[inTown('a', 'Exempelby')]]);
		expect(await createStenaFastigheter().fetchListings('nacka', fetcher)).toEqual([]);
		expect(log).toHaveBeenCalledWith(expect.any(String), 'Exempelby');
	});

	it('gives nothing when Stena has no homes', async () => {
		const fetcher = vi.fn(() =>
			Promise.resolve(Response.json({ meta: { pageAmount: 0, totalAmount: 0 }, data: [] }))
		);
		expect(await createStenaFastigheter().fetchListings('nacka', fetcher)).toEqual([]);
	});

	it.each([
		['an incomplete list', answering([[inTown('a', 'Nacka')]], 2), 'read 1 of 2'],
		[
			'too many pages',
			answering(
				Array.from({ length: 11 }, () => []),
				0
			),
			'11 pages'
		],
		['another shape', () => Promise.resolve(Response.json({ items: [] })), 'unexpected response'],
		['an error', () => Promise.resolve(new Response('', { status: 500 })), 'HTTP 500']
	])('throws on %s', async (_, fetcher, message) => {
		await expect(createStenaFastigheter().fetchListings('nacka', fetcher)).rejects.toThrow(message);
	});

	it('asks to be left alone on HTTP 429', async () => {
		const fetcher = () => Promise.resolve(new Response('', { status: 429 }));
		await expect(createStenaFastigheter().fetchListings('nacka', fetcher)).rejects.toBeInstanceOf(
			SourceBusy
		);
	});
});
