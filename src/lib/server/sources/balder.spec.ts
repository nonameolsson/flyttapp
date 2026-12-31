import { describe, expect, it, vi } from 'vitest';
import {
	createBalder,
	parseBalderHome,
	parseBalderList,
	type BalderHit,
	type BalderRecord
} from './balder.ts';

// Made-up homes in the shape Balder's pages have.
const hit = (fields: Partial<BalderHit> = {}): BalderHit => ({
	collection: 'market_object',
	slug: 'home-1',
	title: '2:a på 55 m²',
	heading: '',
	street: 'Påhittade gatan 1',
	city: 'EXEMPELBY-STRAND',
	territory: 'Norra } "Berget"',
	location: { municipality: 'stockholm > botkyrka' },
	geolocation: [59.2, 17.8],
	numberOfRooms: [2],
	size: [55],
	rentOrFee: [9100],
	floor: 0,
	elevator: true,
	access: '2027-04-01',
	publishedAt: 1797379200,
	images: [{ url: 'https://photos.example/1.jpg' }, { url: 'no-address.jpg' }],
	...fields
});

const listPage = (homes: BalderHit[], pages = 1) =>
	`<html><script>window[Symbol.for("InstantSearchInitialResults")] = ${JSON.stringify({
		'homes/sort': { state: {}, results: [{ hits: homes, nbPages: pages }, { hits: [] }] }
	})}</script><p>{</p></html>`;

const homePage = (fields: object = {}, texts: object = {}, before = '') => {
	const data = `${before}7:["$","div",null,{"data":${JSON.stringify({
		balcony: true,
		fullname: 'Påhittad Person',
		email: 'person@example.com',
		floor_plan: [{ order: 1 }],
		patio: false,
		heat: true,
		water: true,
		tv: false,
		target_audience: 'Standard',
		translations: [
			{ languages_code: 'en', description: 'A home' },
			{ languages_code: 'sv', description: 'Ljus tvåa.<br><br>Nära &amp; bra.', ...texts }
		],
		...fields
	})}}]\n`;
	const middle = Math.floor(data.length / 2);
	return [data.slice(0, middle), data.slice(middle)]
		.map((piece) => `<script>self.__next_f.push([1,${JSON.stringify(piece)}])</script>`)
		.join('');
};

/** Answers list pages by their number and every other address with a home's page. */
const site = (lists: string[], home: () => Response = () => new Response(homePage())) =>
	vi.fn((input: RequestInfo | URL) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (url.pathname !== '/lediga-lagenheter') return Promise.resolve(home());
		return Promise.resolve(new Response(lists[Number(url.searchParams.get('page')) - 1]));
	});

const balder = createBalder({ pauseMs: 0 });
const area = (name: string, landlords: string[], municipality?: string) => ({
	name,
	qasaArea: null,
	landlords,
	municipality
});

describe('Balder’s pages', () => {
	it('give the homes and the number of pages', () => {
		expect(parseBalderList(listPage([hit()], 3))).toEqual({ homes: [hit()], pages: 3 });
		expect(parseBalderList('<html></html>')).toBeNull();
	});

	it('give what a home’s own page adds, without the contact person', () => {
		const details = parseBalderHome(homePage());
		expect(details).toEqual({
			audience: 'Standard',
			balcony: true,
			patio: false,
			included: ['värme', 'vatten'],
			description: 'Ljus tvåa.\n\nNära & bra.',
			surroundings: null
		});
		expect(parseBalderHome('<html></html>')).toBeNull();
	});

	it('give a long text that is sent on its own, measured in bytes', () => {
		const text = 'Åtta små rum på ön';
		const length = new TextEncoder().encode(text).length.toString(16);
		const page = homePage({}, { description: '$74' }, `174:T5,wrong74:T${length},${text}`);
		expect(parseBalderHome(page)?.description).toBe(text);
	});
});

describe('Balder', () => {
	it('runs once per municipality it lets homes in', () => {
		expect(balder.keyFor(area('Tumba', ['balder'], 'Botkyrka'))).toBe('botkyrka');
		expect(balder.keyFor(area('Tumba', [], 'Botkyrka'))).toBeNull();
		expect(balder.keyFor(area('Simrishamn', ['balder'], 'Simrishamn'))).toBeNull();
	});

	it('maps a home', async () => {
		const [home] = await balder.fetchListings('botkyrka', site([listPage([hit()])]));
		expect(home).toMatchObject({
			external_id: 'home-1',
			url: 'https://www.balder.se/bostader/home-1',
			posted_at: '2026-12-16T00:00:00.000Z',
			title: '2:a på 55 m²',
			address: 'Påhittade gatan 1',
			area: 'Exempelby-Strand',
			lat: 59.2,
			lng: 17.8,
			rooms: 2,
			size_m2: 55,
			rent_sek: 9100,
			balcony: true,
			garden: false,
			available_from: '2027-04-01',
			images: [
				'https://www.balder.se/_next/image?url=https%3A%2F%2Fphotos.example%2F1.jpg&w=1280&q=75'
			]
		});
		expect(home.description).toContain('Våning: 0\nHiss: Ja\nIngår i hyran: värme, vatten');
		expect(JSON.stringify(home)).not.toContain('Person');
	});

	it('asks for the municipality only and reads every page', async () => {
		const fetcher = site([listPage([hit()], 2), listPage([hit(), hit({ slug: 'home-2' })], 2)]);
		const found = await balder.fetchListings('botkyrka', fetcher);
		expect(found.map((l) => l.external_id)).toEqual(['home-1', 'home-2']);
		const first = new URL(fetcher.mock.calls[0][0] as string);
		expect([...first.searchParams.values()]).toEqual([
			'1',
			'stockholm > botkyrka',
			'stockholms län > botkyrka'
		]);
	});

	it('takes the rent from the list and the rest as first saved', async () => {
		const [saved] = await balder.fetchListings('botkyrka', site([listPage([hit()])]));
		const fetcher = site([listPage([hit({ rentOrFee: [9500] })])]);
		const [home] = await balder.fetchListings(
			'botkyrka',
			fetcher,
			new Map([['home-1', saved.raw]])
		);
		expect(home.rent_sek).toBe(9500);
		expect((home.raw as BalderRecord).details.description).toContain('Ljus tvåa');
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('sends at most ten requests and leaves the other new homes for later', async () => {
		const homes = Array.from({ length: 12 }, (_, i) => hit({ slug: `home-${i}` }));
		const fetcher = site([listPage(homes)]);
		expect(await balder.fetchListings('botkyrka', fetcher)).toHaveLength(9);
		expect(fetcher).toHaveBeenCalledTimes(10);
	});

	it('leaves out student and senior homes, and buildings without homes yet', async () => {
		const student = () => new Response(homePage({ target_audience: 'Studentboende' }));
		expect(await balder.fetchListings('botkyrka', site([listPage([hit()])], student))).toEqual([]);
		const building = hit({ collection: 'projects', slug: 'building' });
		expect(await balder.fetchListings('botkyrka', site([listPage([building])]))).toEqual([]);
	});

	it('skips a home let since the list was read', async () => {
		const gone = () => new Response('', { status: 404 });
		expect(await balder.fetchListings('botkyrka', site([listPage([hit()])], gone))).toEqual([]);
	});

	it('returns nothing when the municipality has no vacancies', async () => {
		expect(await balder.fetchListings('växjö', site([listPage([], 0)]))).toEqual([]);
	});

	it('fails when the filter no longer works, instead of reading the whole country', async () => {
		const fetcher = site([listPage([hit({ location: { municipality: 'skåne > lund' } })], 37)]);
		await expect(balder.fetchListings('botkyrka', fetcher)).rejects.toThrow('filter');
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('fails when a page has changed or the site answers with an error', async () => {
		await expect(balder.fetchListings('botkyrka', site(['<html>']))).rejects.toThrow('layout');
		const empty = () => new Response('<html>');
		await expect(
			balder.fetchListings('botkyrka', site([listPage([hit()])], empty))
		).rejects.toThrow('layout');
		const down = () => Promise.resolve(new Response('', { status: 500 }));
		await expect(balder.fetchListings('botkyrka', down)).rejects.toThrow('500');
		const busy = () => Promise.resolve(new Response('', { status: 429 }));
		await expect(balder.fetchListings('botkyrka', busy)).rejects.toThrow('slow down');
	});
});
