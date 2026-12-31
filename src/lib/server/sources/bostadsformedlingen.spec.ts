import { describe, expect, it, vi } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import {
	BOSTADSFORMEDLINGEN,
	createBostadsformedlingen,
	mapBostadsformedlingenAd,
	type BostadsformedlingenAd
} from './bostadsformedlingen.ts';
import { sourceKeys } from './health.ts';
import { withMunicipalities } from './index.ts';
import { SourceBusy } from './types.ts';

// Made-up homes in the shape of the site's list.
const ad: BostadsformedlingenAd = {
	LagenhetId: 100000001,
	Url: '/bostad/100000001/',
	Kommun: 'Huddinge',
	Stadsdel: 'Exempelberg',
	Gatuadress: 'Påhittade vägen 4',
	Vaning: 0,
	Antal: 1,
	AntalRum: 1.5,
	Yta: 38.5,
	Hyra: 9168,
	AnnonseradFran: '2026-12-23',
	AnnonseradTill: '2027-01-03',
	Inflyttningsdatum: null,
	KoordinatLatitud: 59.22,
	KoordinatLongitud: 17.94,
	Balkong: false,
	Hiss: true,
	Nyproduktion: true,
	BostadSnabbt: true,
	BehallerKotid: true,
	LiknadeLagenhetStatistik: { KotidFordelningQ1: 7 }
};
const other = (id: number, changes: Partial<BostadsformedlingenAd>): BostadsformedlingenAd => ({
	...ad,
	LagenhetId: id,
	Url: `/bostad/${id}/`,
	...changes
});

const answering = (body: unknown, status = 200) =>
	vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
const asFetch = (mock: unknown) => mock as typeof fetch;

describe('mapBostadsformedlingenAd', () => {
	it('maps an ad into the common model', () => {
		const listing = mapBostadsformedlingenAd(ad);
		expect(listing).toMatchObject({
			external_id: '100000001',
			url: 'https://bostad.stockholm.se/bostad/100000001/',
			posted_at: '2026-12-23',
			title: '1,5 rum, Påhittade vägen 4',
			address: 'Påhittade vägen 4',
			area: 'Huddinge',
			lat: 59.22,
			lng: 17.94,
			type: 'apartment',
			rooms: 1.5,
			size_m2: 38.5,
			rent_sek: 9168,
			balcony: null,
			available_from: null,
			closes_at: '2027-01-03',
			contract_type: 'first_hand',
			images: []
		});
		expect(listing.description?.split('\n')).toEqual([
			'Område: Exempelberg',
			'Våning: 0',
			'Hiss',
			'Nyproduktion',
			'Bostad snabbt',
			'Du behåller din kötid om du får bostaden.',
			'Kötid: 25 procent av liknande bostäder det senaste året gick till någon med kortare kötid än 7 år.'
		]);
	});

	it('gives an ad for several homes the lowest figures and says the ranges', () => {
		const listing = mapBostadsformedlingenAd(
			other(2, {
				Antal: 15,
				AntalRum: null,
				LagstaAntalRum: 1,
				HogstaAntalRum: 1,
				Yta: null,
				LagstaYtan: 24,
				HogstaYtan: 30.5,
				Hyra: null,
				LagstaHyran: 9998,
				HogstaHyran: 11498
			})
		);
		expect(listing).toMatchObject({ rooms: 1, size_m2: 24, rent_sek: 9998 });
		expect(listing.description).toContain(
			'Annonsen gäller 15 lägenheter: 24–30,5 m², 9\u00a0998–11\u00a0498 kr/mån.'
		);
	});

	it('writes a street with single spaces', () => {
		expect(mapBostadsformedlingenAd(other(7, { Gatuadress: 'Exempelgatan  6B' })).address).toBe(
			'Exempelgatan 6B'
		);
	});

	it('leaves out what is missing, and a position of zeroes', () => {
		const listing = mapBostadsformedlingenAd({
			LagenhetId: 3,
			KoordinatLatitud: 0,
			KoordinatLongitud: 0,
			Hyresradhus: true
		});
		expect(listing).toMatchObject({
			url: 'https://bostad.stockholm.se/bostad/3/',
			title: null,
			description: null,
			lat: null,
			lng: null,
			rent_sek: null,
			type: 'house'
		});
	});
});

describe('the source', () => {
	const landlords = [BOSTADSFORMEDLINGEN];

	it('runs once per municipality, for areas that turned it on', () => {
		const source = createBostadsformedlingen();
		expect(source.keyFor(SIMRISHAMN)).toBeNull();
		const area = { name: 'Märsta', qasaArea: null, landlords };
		expect(source.keyFor({ ...area, municipality: 'Sigtuna' })).toBe('sigtuna');
		// Typed by hand: the name may be the municipality's.
		expect(source.keyFor({ ...area, name: 'Nacka', municipality: null })).toBe('nacka');
	});

	it('returns the municipality’s homes that anyone may rent', async () => {
		const fetcher = answering([
			ad,
			other(2, { Kommun: 'Nacka' }),
			other(3, { Student: true }),
			other(4, { Ungdom: true }),
			other(5, { Senior: true }),
			other(6, { Korttid: true })
		]);
		const listings = await createBostadsformedlingen().fetchListings('huddinge', asFetch(fetcher));
		expect(listings.map((l) => l.external_id)).toEqual(['100000001', '6']);
	});

	it('shares one answer between municipalities, but not for long', async () => {
		let time = 0;
		const source = createBostadsformedlingen(() => time);
		const fetcher = answering([ad, other(2, { Kommun: 'Nacka' })]);
		await source.fetchListings('huddinge', asFetch(fetcher));
		expect(await source.fetchListings('nacka', asFetch(fetcher))).toHaveLength(1);
		expect(fetcher).toHaveBeenCalledTimes(1);
		time = 60 * 60_000;
		await source.fetchListings('huddinge', asFetch(fetcher));
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('is empty when the municipality has none', async () => {
		const source = createBostadsformedlingen();
		expect(await source.fetchListings('vaxholm', asFetch(answering([ad])))).toEqual([]);
	});

	it.each([[[]], [{ ads: [] }], [[{ id: 1 }]]])('fails on an unknown layout: %j', async (body) => {
		const source = createBostadsformedlingen();
		await expect(source.fetchListings('huddinge', asFetch(answering(body)))).rejects.toThrow(
			'layout changed'
		);
	});

	it('fails on an HTTP error and waits when asked to slow down', async () => {
		const source = createBostadsformedlingen();
		await expect(source.fetchListings('huddinge', asFetch(answering([], 500)))).rejects.toThrow(
			'HTTP 500'
		);
		await expect(
			source.fetchListings('huddinge', asFetch(answering([], 429)))
		).rejects.toBeInstanceOf(SourceBusy);
	});
});

describe('an area’s municipality', () => {
	const town = { id: 7, municipality: 'Sigtuna' };
	const clientWith = (answer: unknown) => {
		const inIds = vi.fn(() => Promise.resolve(answer));
		return { client: { from: () => ({ select: () => ({ in: inIds }) }) } as never, inIds };
	};
	const area = { ...SIMRISHAMN, name: 'Märsta', townId: 7, landlords: [BOSTADSFORMEDLINGEN] };

	it('comes from its town, so the feed looks for the same key as the fetch', async () => {
		const { client } = clientWith({ data: [town], error: null });
		const areas = await withMunicipalities(client, [area]);
		expect(sourceKeys(BOSTADSFORMEDLINGEN, areas)).toEqual(['sigtuna']);
	});

	it('is not asked for when no area needs it', async () => {
		const { client, inIds } = clientWith({ data: [town], error: null });
		await withMunicipalities(client, [{ ...SIMRISHAMN, townId: 7 }]);
		expect(inIds).not.toHaveBeenCalled();
	});
});
