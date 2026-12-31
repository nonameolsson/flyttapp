import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectIncluded } from '#lib/costs.ts';
import {
	createThuleFastigheter,
	mapThuleHome,
	thuleMunicipality,
	type ThuleDetails,
	type ThuleHome
} from './thule-fastigheter.ts';
import { SourceBusy } from './types.ts';

// Made-up homes in the shape the API has.
const both = (text: string) => [
	{ languageCode: 'en', text: `${text} (en)` },
	{ languageCode: 'sv', text }
];

const home = (fields: Partial<ThuleHome> = {}): ThuleHome => ({
	id: 'home-1',
	header: 'Påhittade gatan 4A lgh 1201',
	numberOfRooms: 3,
	floorIndex: 2,
	squareMeters: 81,
	monthlyRent: { currencyCode: 'SEK', amount: 8500.4 },
	vacantFrom: { year: 2027, month: 2, day: 1 },
	searchTags: ['Simrishamn'],
	requirementsProfile: { tag: [{ languageCode: 'sv', text: 'Hyresrätt' }] },
	...fields
});

const details = (fields: Partial<ThuleDetails> = {}): ThuleDetails => ({
	areaCaption: 'Centrala Simrishamn',
	descriptionTranslations: both('Ljus trea.\nNära havet.'),
	featureTranslations: ['Vatten', 'Diskmaskin', 'Balkong', 'Värme'].map(both),
	notIncludedFeatureTranslations: ['Hushållsel', 'Bredband'].map(both),
	applicationEnded: false,
	publishTo: null,
	images: ['a', 'b', 'c', 'd'].map((name) => ({ url: `https://example.com/${name}.jpg` })),
	floorPlan: { url: 'https://example.com/plan.pdf' },
	requirementsProfile: { minApplicationAge: null, maxApplicationAge: null },
	...fields
});

/** Answers the list with these homes, and each home's own address with its details. */
const answering = (
	homes: ThuleHome[],
	of: (id: string) => ThuleDetails | null = () => details(),
	total = homes.length
) =>
	vi.fn((input: string | URL | Request, init?: RequestInit) => {
		if (init?.method === 'POST') {
			return Promise.resolve(Response.json({ data: { totalResults: total, items: homes } }));
		}
		const found = of((input instanceof Request ? input.url : input.toString()).split('/').at(-1)!);
		return Promise.resolve(
			found ? Response.json({ data: found }) : new Response('', { status: 404 })
		);
	});

const create = () => createThuleFastigheter({ pauseMs: 0 });
const many = (count: number) => Array.from({ length: count }, (_, i) => home({ id: `h${i}` }));

afterEach(() => vi.restoreAllMocks());

describe('mapThuleHome', () => {
	it('maps a home into the common model', () => {
		expect(mapThuleHome({ home: home(), details: details() })).toMatchObject({
			external_id: 'home-1',
			url: 'https://bostad.thulehus.se/apartments/p/home-1',
			title: '3 rum, Påhittade gatan 4A',
			address: 'Påhittade gatan 4A',
			area: 'Simrishamn',
			type: 'apartment',
			rooms: 3,
			size_m2: 81,
			rent_sek: 8500,
			balcony: true,
			garden: null,
			available_from: '2027-02-01',
			closes_at: null,
			contract_type: 'first_hand',
			images: ['a', 'b', 'c', 'd'].map((name) => `https://example.com/${name}.jpg`),
			raw: { floorPlans: ['https://example.com/plan.pdf'] }
		});
	});

	it('gives the Swedish text, then the facts', () => {
		expect(mapThuleHome({ home: home(), details: details() }).description).toBe(
			[
				'Ljus trea.',
				'Nära havet.',
				'',
				'Område: Centrala Simrishamn',
				'Lägenhetsnummer: 1201',
				'Våning: 2',
				'Utrustning: diskmaskin, balkong',
				'Vatten, värme ingår i hyran.',
				'Hushållsel, bredband ingår inte i hyran.'
			].join('\n')
		);
	});

	it('words what the rent includes so that the monthly cost can read it', () => {
		const { description } = mapThuleHome({ home: home(), details: details() });
		expect(detectIncluded(description)).toEqual({
			electricity: false,
			heating: true,
			water: true,
			internet: false
		});
		const cold = details({
			descriptionTranslations: both('Kallhyra.'),
			featureTranslations: [both('Balkong')]
		});
		const found = mapThuleHome({ home: home(), details: cold });
		expect(detectIncluded(found.description).heating).toBe(false);
	});

	it('keeps an address without a flat number', () => {
		const found = mapThuleHome({
			home: home({ header: 'Påhittade gatan 19 B' }),
			details: details()
		});
		expect(found.address).toBe('Påhittade gatan 19 B');
		expect(found.description).not.toContain('Lägenhetsnummer');
	});

	it('reads a last day to apply in either form', () => {
		const closes = (publishTo: unknown) =>
			mapThuleHome({ home: home(), details: details({ publishTo }) }).closes_at;
		expect(closes({ year: 2027, month: 1, day: 9 })).toBe('2027-01-09');
		expect(closes('2027-01-09T00:00:00')).toBe('2027-01-09');
	});

	it('survives a home with nothing but an id', () => {
		expect(mapThuleHome({ home: { id: 'x' }, details: {} })).toMatchObject({
			title: null,
			description: null,
			address: null,
			area: null,
			rent_sek: null,
			available_from: null,
			balcony: null,
			images: []
		});
	});
});

describe('a home saved before floor plans were read', () => {
	it('is read once more, for its plan and all its photos', async () => {
		const old = details({ images: [], floorPlan: undefined });
		const fetcher = answering([home()]);
		const [first] = await create().fetchListings(
			'simrishamn',
			fetcher,
			new Map([['home-1', { home: home(), details: old } as never]])
		);
		expect(first.images).toHaveLength(4);
		expect(fetcher).toHaveBeenCalledTimes(2);

		const none = answering([home()], () => details({ floorPlan: null }));
		const [second] = await create().fetchListings('simrishamn', none);
		expect(second.raw).toMatchObject({ floorPlans: [] });
		await create().fetchListings('simrishamn', none, new Map([['home-1', second.raw]]));
		// Two lists and one home: a home without a plan is not asked about again.
		expect(none).toHaveBeenCalledTimes(3);
	});
});

describe('thuleMunicipality', () => {
	it.each([
		[['Simrishamn'], 'simrishamn'],
		[['Göta'], 'lilla edet'],
		[['Centrum', 'Växjö'], 'växjö'],
		[['Exempelby'], null],
		[null, null]
	])('of %j is %s', (searchTags, municipality) => {
		expect(thuleMunicipality(home({ searchTags }))).toBe(municipality);
	});
});

describe('the adapter', () => {
	it('runs once per municipality that turned it on', () => {
		const { keyFor } = create();
		const area = { name: 'Göta', qasaArea: null, municipality: 'Lilla Edet' };
		expect(keyFor({ ...area, landlords: ['thule_fastigheter'] })).toBe('lilla edet');
		expect(keyFor({ ...area, landlords: [] })).toBeNull();
	});

	it('reads the list once and gives each municipality its own homes', async () => {
		const fetcher = answering([home({ id: 'a' }), home({ id: 'b', searchTags: ['Göta'] })]);
		const source = create();
		const ids = async (key: string) =>
			(await source.fetchListings(key, fetcher)).map((l) => l.external_id);
		expect(await ids('simrishamn')).toEqual(['a']);
		expect(await ids('lilla edet')).toEqual(['b']);
		expect(await ids('växjö')).toEqual([]);
		// The list and one record for each of the two homes.
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it('names the landlord it asks about and itself', async () => {
		const fetcher = answering([home()]);
		await create().fetchListings('simrishamn', fetcher);
		for (const [, init] of fetcher.mock.calls) {
			const headers = new Headers(init?.headers);
			expect(headers.get('origin')).toBe('https://bostad.thulehus.se');
			expect(headers.get('user-agent')).toContain('Flyttapp');
		}
	});

	it('reads a saved home again only when its rent or date has changed', async () => {
		const saved = new Map(
			['a', 'b', 'c'].map((id) => [
				id,
				mapThuleHome({ home: home({ id }), details: details({ areaCaption: 'Sparat' }) }).raw
			])
		);
		const fetcher = answering([
			home({ id: 'a' }),
			home({ id: 'b', monthlyRent: { amount: 9000 } }),
			home({ id: 'c', vacantFrom: { year: 2027, month: 3, day: 1 } })
		]);
		const found = await create().fetchListings('simrishamn', fetcher, saved);
		expect(found.map((l) => l.description?.includes('Sparat'))).toEqual([true, false, false]);
		expect(found[1].rent_sek).toBe(9000);
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it('reads a few new homes a run and never drops a saved one', async () => {
		const homes = many(12);
		const old = home({ id: 'h11', monthlyRent: { amount: 1 } });
		const saved = new Map([['h11', mapThuleHome({ home: old, details: details() }).raw]]);
		const fetcher = answering(homes);
		const found = await create().fetchListings('simrishamn', fetcher, saved);
		expect(fetcher).toHaveBeenCalledTimes(10);
		expect(found).toHaveLength(10);
		// Still with its old rent, so that the next run reads it again.
		expect(found.at(-1)).toMatchObject({ external_id: 'h11', rent_sek: 1 });
	});

	it('leaves out homes that are gone, closed or not for everyone', async () => {
		const fetcher = answering(
			[
				...['gone', 'closed', 'young', 'old', 'open'].map((id) => home({ id })),
				home({
					id: 'student',
					requirementsProfile: { tag: [{ languageCode: 'sv', text: 'Studentbostad' }] }
				})
			],
			(id) =>
				({
					gone: null,
					closed: details({ applicationEnded: true }),
					young: details({ requirementsProfile: { maxApplicationAge: 25 } }),
					old: details({ requirementsProfile: { minApplicationAge: 65 } })
				})[id] ?? (id === 'gone' ? null : details())
		);
		const found = await create().fetchListings('simrishamn', fetcher);
		expect(found.map((l) => l.external_id)).toEqual(['open']);
	});

	it('logs a town it does not know', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const fetcher = answering([home({ searchTags: ['Exempelby'] })]);
		expect(await create().fetchListings('simrishamn', fetcher)).toEqual([]);
		expect(log).toHaveBeenCalledWith(expect.any(String), 'Exempelby');
	});

	it('gives nothing when Thule has no homes', async () => {
		expect(await create().fetchListings('simrishamn', answering([]))).toEqual([]);
	});

	it.each([
		['an incomplete list', answering([home()], undefined, 2), 'read 1 of 2'],
		['another shape', () => Promise.resolve(Response.json({ data: {} })), 'unexpected response'],
		['no data', () => Promise.resolve(Response.json({ data: null })), 'unexpected response'],
		['an error', () => Promise.resolve(new Response('', { status: 500 })), 'HTTP 500']
	])('throws on %s', async (_, fetcher, message) => {
		await expect(create().fetchListings('simrishamn', fetcher)).rejects.toThrow(message);
	});

	it('asks to be left alone on HTTP 429', async () => {
		const fetcher = () => Promise.resolve(new Response('', { status: 429 }));
		await expect(create().fetchListings('simrishamn', fetcher)).rejects.toBeInstanceOf(SourceBusy);
	});
});
