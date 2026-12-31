import { describe, expect, it } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import {
	createStangastaden,
	imageUrls,
	mapStangastadenRecord,
	parseJsonp,
	parseStangastadenDetail,
	parseStangastadenList,
	type StangastadenObject
} from './stangastaden.ts';

// Made-up answers in the shape marknad.stangastaden.se has.

function flat(nr: string, overrides: Partial<StangastadenObject> = {}): StangastadenObject {
	return {
		objektNr: nr,
		adress: 'Påhittegatan 4',
		omrade: 'Exempelstaden',
		typ: '3 RUM KÖK',
		typOvergripande: '3 rum',
		yta: 74.5,
		vaning: '2',
		antalVaningar: '4',
		hiss: 'Nej',
		hyra: '9 120',
		byggAr: '1962',
		ombyggAr: null,
		inflyttningDatum: '2027-03-01',
		inflyttningTidigareDatum: null,
		publiceratDatum: '2026-12-18',
		detaljUrl: `/sokledigt/ledigbostad/?refid=ab${nr.slice(-2)}cd`,
		fritext: '<h3>Ljus trea</h3><p>Nära parken &amp; bussen.</p>',
		bild: { url: 'https://marknad.stangastaden.se/bilder/?fid=bild1..' },
		bilder: [
			{ url: 'https://marknad.stangastaden.se/bilder/?fid=bild2..' },
			{ url: 'https://marknad.stangastaden.se/bilder/?fid=bild3..' },
			{ url: 'https://marknad.stangastaden.se/bilder/?fid=bild4..' }
		],
		egenskaper: [{ beskrivning: 'Balkong' }, { beskrivning: 'Inkomstkrav' }],
		...overrides
	};
}

function listAnswer(objects: StangastadenObject[] | null): string {
	const data = objects === null ? {} : { 'objektlistabilder@lagenheter': objects };
	return `flyttapp(${JSON.stringify({ html: { alert: '' }, data, CSRFtoken: 'x' })});`;
}

function detailAnswer(closes: string | null, map: string | null): string {
	const html = {
		objektintresse: closes
			? `<p><a href="/loggain/">Logga in</a></p><div class="IntresseMeddelande">Kan intresseanmälas till ${closes} klockan 24:00.</div>`
			: '<p>Logga in</p>'
	};
	return `flyttapp(${JSON.stringify({ html, data: map === null ? {} : { objektkarta: map } })});`;
}

const MAP = 'P%C3%A5hittegatan+4%2C+58999%2C+Link%C3%B6ping';

function fetcherFor(
	answers: { list: Response | string; details?: Record<string, Response | string> },
	calls: string[] = []
): typeof fetch {
	return ((url: string, init?: RequestInit) => {
		calls.push(url);
		expect((init?.headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp\//);
		const params = new URL(url).searchParams;
		const refid = params.get('refid');
		const answer = refid ? answers.details?.[refid] : answers.list;
		if (answer === undefined) return Promise.resolve(new Response('Not found', { status: 404 }));
		return Promise.resolve(typeof answer === 'string' ? new Response(answer) : answer.clone());
	}) as unknown as typeof fetch;
}

const adapter = createStangastaden({ pauseMs: 0 });

describe('Stångåstaden adapter', () => {
	it('reads JSONP and the flat list', () => {
		const answer = parseJsonp(listAnswer([flat('01A01000001'), { objektNr: '' }]))!;
		expect(parseStangastadenList(answer)!.map((o) => o.objektNr)).toEqual(['01A01000001']);
		expect(parseStangastadenList(parseJsonp(listAnswer(null))!)).toBeNull();
		expect(parseJsonp('<html>Bad Request</html>')).toBeNull();
	});

	it('reads the last day to apply and the town from the detail', () => {
		expect(parseStangastadenDetail(parseJsonp(detailAnswer('2027-01-07', MAP))!)).toEqual({
			closesAt: '2027-01-07',
			postalCode: '58999',
			town: 'Linköping'
		});
		expect(parseStangastadenDetail(parseJsonp(detailAnswer(null, null))!)).toEqual({
			closesAt: null,
			postalCode: null,
			town: null
		});
	});

	it('keeps every photo once, sized', () => {
		expect(imageUrls(flat('01A01000001'))).toEqual([
			'https://marknad.stangastaden.se/bilder/?fid=bild2..&width=750&height=435',
			'https://marknad.stangastaden.se/bilder/?fid=bild3..&width=750&height=435',
			'https://marknad.stangastaden.se/bilder/?fid=bild4..&width=750&height=435'
		]);
		expect(imageUrls(flat('01A01000001', { bilder: [] }))).toEqual([
			'https://marknad.stangastaden.se/bilder/?fid=bild1..&width=750&height=435'
		]);
	});

	it('maps a flat into the common model', () => {
		const object = flat('01A01000001');
		const listing = mapStangastadenRecord({
			object,
			closesAt: '2027-01-07',
			postalCode: '58999',
			town: 'Linköping',
			images: imageUrls(object)
		});
		expect(listing).toMatchObject({
			external_id: '01A01000001',
			url: 'https://www.stangastaden.se/sokledigt/ledigbostad/?refid=ab01cd',
			posted_at: '2026-12-18',
			title: '3 rum kök, Påhittegatan 4',
			address: 'Påhittegatan 4, 58999 Linköping',
			area: 'Linköping',
			type: 'apartment',
			rooms: 3,
			size_m2: 74.5,
			rent_sek: 9120,
			balcony: true,
			build_year: 1962,
			available_from: '2027-03-01',
			closes_at: '2027-01-07',
			contract_type: 'first_hand'
		});
		expect(listing.images).toHaveLength(3);
		expect(listing.description).toContain('Ljus trea\nNära parken & bussen.');
		expect(listing.description).toContain('Våning: 2 av 4');
		expect(listing.description).toContain('Balkong, Inkomstkrav');

		const bare = mapStangastadenRecord({
			object: flat('01A01000002', { egenskaper: null, typOvergripande: null, typ: '1 RUM KOKVRÅ' }),
			closesAt: null,
			postalCode: null,
			town: null,
			images: []
		});
		expect(bare).toMatchObject({ rooms: 1, balcony: null, area: 'Linköping' });
		expect(bare.address).toBe('Påhittegatan 4');

		const house = mapStangastadenRecord({
			object: flat('01A01000003', {
				vaning: 'Radhus',
				egenskaper: [{ beskrivning: 'Trädgård/Uteplats' }],
				fritext: '<h3>Radhus</h3></BR>\n<BR>Med uteplats.'
			}),
			closesAt: null,
			postalCode: null,
			town: null,
			images: []
		});
		expect(house).toMatchObject({ type: 'house', garden: true });
		expect(house.description).toContain('Radhus\n\nMed uteplats.');
		expect(house.description).not.toContain('Våning');
		const ground = mapStangastadenRecord({
			object: flat('x', { vaning: 'MA' }),
			closesAt: null,
			postalCode: null,
			town: null,
			images: []
		});
		expect(ground.description).toContain('Våning: markplan av 4');
	});

	it('reads the list, then each new flat once', async () => {
		const calls: string[] = [];
		const objects = [flat('01A01000001'), flat('01A01000002')];
		const first = await adapter.fetchListings(
			'stangastaden',
			fetcherFor(
				{
					list: listAnswer(objects),
					details: { ab01cd: detailAnswer('2027-01-07', MAP), ab02cd: detailAnswer(null, MAP) }
				},
				calls
			)
		);
		expect(first.map((l) => [l.external_id, l.closes_at])).toEqual([
			['01A01000001', '2027-01-07'],
			['01A01000002', null]
		]);
		expect(calls).toHaveLength(3);
		expect(new URL(calls[0]).searchParams.getAll('widgets[]')).toEqual([
			'objektlistabilder@lagenheter'
		]);

		// Saved flats are reused: only the list is read, with its fresh rent.
		const saved = new Map(first.map((l) => [l.external_id, l.raw]));
		const again: string[] = [];
		const changed = [flat('01A01000001', { hyra: '9 500' }), flat('01A01000002')];
		const second = await adapter.fetchListings(
			'stangastaden',
			fetcherFor({ list: listAnswer(changed) }, again),
			saved
		);
		expect(again).toHaveLength(1);
		expect(second[0]).toMatchObject({ rent_sek: 9500, closes_at: '2027-01-07' });
		expect(second[0].address).toBe('Påhittegatan 4, 58999 Linköping');

		// The photos' addresses are new each time: only another number of them replaces the saved ones.
		const bild = (n: number) => ({ url: `https://marknad.stangastaden.se/bilder/?fid=ny${n}..` });
		const withPhotos = (count: number) =>
			adapter.fetchListings(
				'stangastaden',
				fetcherFor({
					list: listAnswer([
						flat('01A01000001', {
							bilder: Array.from({ length: count }, (_, i) => bild(i))
						})
					])
				}),
				saved
			);
		expect((await withPhotos(3))[0].images).toEqual(first[0].images);
		expect((await withPhotos(6))[0].images).toHaveLength(6);
	});

	it('reads at most ten new flats a run', async () => {
		const objects = Array.from({ length: 12 }, (_, i) =>
			flat(`01A010000${String(i).padStart(2, '0')}`)
		);
		const details = Object.fromEntries(
			objects.map((o) => [`ab${o.objektNr.slice(-2)}cd`, detailAnswer(null, MAP)])
		);
		const calls: string[] = [];
		const listings = await adapter.fetchListings(
			'stangastaden',
			fetcherFor({ list: listAnswer(objects), details }, calls)
		);
		expect(listings).toHaveLength(10);
		expect(calls).toHaveLength(11);
	});

	it('skips a flat that was let since the list was read', async () => {
		const fetcher = fetcherFor({ list: listAnswer([flat('01A01000001')]) });
		await expect(adapter.fetchListings('stangastaden', fetcher)).resolves.toEqual([]);
	});

	it('accepts an empty list', async () => {
		const fetcher = fetcherFor({ list: listAnswer([]) });
		await expect(adapter.fetchListings('stangastaden', fetcher)).resolves.toEqual([]);
	});

	it('fails when the layout changed or the site is down or busy', async () => {
		const changed = fetcherFor({ list: listAnswer(null) });
		await expect(adapter.fetchListings('stangastaden', changed)).rejects.toThrow('layout changed');
		const html = fetcherFor({ list: '<html>Bad Request</html>' });
		await expect(adapter.fetchListings('stangastaden', html)).rejects.toThrow('layout changed');
		const down = fetcherFor({ list: new Response('x', { status: 503 }) });
		await expect(adapter.fetchListings('stangastaden', down)).rejects.toThrow('503');
		const busy = fetcherFor({ list: new Response('x', { status: 429 }) });
		await expect(adapter.fetchListings('stangastaden', busy)).rejects.toMatchObject({
			name: 'SourceBusy'
		});
	});

	it('runs only for areas that turned Stångåstaden on', () => {
		expect(adapter.keyFor(SIMRISHAMN)).toBeNull();
		expect(adapter.keyFor({ ...SIMRISHAMN, landlords: ['stangastaden'] })).toBe('stangastaden');
	});
});
