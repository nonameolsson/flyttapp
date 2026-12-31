import { describe, expect, it } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import { createHkm, mapHkmRecord, parseHkmList, parseHkmPage } from './hkm.ts';

// Made-up pages in the shape hkm.nu has.

function listPage(slugs: string[]): string {
	const items = slugs
		.map(
			(s) =>
				`<article class="bde-loop-item"><a href="https://hkm.nu/lagenhet/${s}/">x</a></article>`
		)
		.join('');
	return `<html><body><h1>Lediga lägenheter</h1>${items}<a href="https://hkm.nu/lokal/lokal-ett/">l</a></body></html>`;
}

function flatPage(options: {
	title: string;
	address: string;
	rent: string;
	balcony: string;
}): string {
	const fact = (line: string) => `<div class="bde-text-1 bde-text paragraph">\n${line}\n</div>`;
	return `<html><head><meta property="og:image" content="https://hkm.nu/wp-content/uploads/2026/01/hus.webp" /></head><body>
<h1 class="h">\n${options.title}\n</h1>
<div class="bde-text-2 bde-text truncate-text">\nEn ljus lägenhet.<br />\n<br />\nNära &amp; bra.\n</div>
<div id="fakta" class="bde-div">${fact(`Adress: ${options.address}`)}${fact('Ort: Simrishamn')}${fact('Typ: Hyreslägenhet')}${fact('Antal rum: 2 rum och kök')}${fact('Yta: 61 kvm')}${fact('Våningsplan: 1')}${fact(`Hyra: ${options.rent} SEK/mån`)}${fact('Hiss: nej')}${fact(`Balkong, terrass, uteplats: ${options.balcony}`)}</div>
<div id="intresseanmalan"><div class="paragraph">Namn: ska inte läsas</div></div>
<script>var mapData = {"lat":"55.5","lng":"14.3","title":"x","adress":"Påhittegatan 1","ort":"Simrishamn"};</script>
</body></html>`;
}

const flat = flatPage({
	title: '2 rum och kök',
	address: 'Påhittegatan 1 A',
	rent: '7 500',
	balcony: 'Ja'
});

function fetcherFor(pages: Record<string, Response | string>, calls: string[] = []): typeof fetch {
	return ((url: string, init?: RequestInit) => {
		calls.push(url);
		expect((init?.headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp\//);
		const page = pages[new URL(url).pathname];
		if (page === undefined) return Promise.resolve(new Response('Not found', { status: 404 }));
		return Promise.resolve(typeof page === 'string' ? new Response(page) : page.clone());
	}) as unknown as typeof fetch;
}

const adapter = createHkm({ pauseMs: 0 });

describe('HKM adapter', () => {
	it('lists the flats and ignores premises', () => {
		expect(parseHkmList(listPage(['ett', 'tva', 'ett']))).toEqual(['ett', 'tva']);
	});

	it('reads a flat page without the interest form', () => {
		const record = parseHkmPage('ett', flat)!;
		expect(record).toMatchObject({
			slug: 'ett',
			title: '2 rum och kök',
			lat: 55.5,
			lng: 14.3,
			image: 'https://hkm.nu/wp-content/uploads/2026/01/hus.webp'
		});
		expect(record.facts['Adress']).toBe('Påhittegatan 1 A');
		expect(record.facts['Namn']).toBeUndefined();
		expect(record.intro).toBe('En ljus lägenhet.\n\nNära & bra.');
		expect(parseHkmPage('x', '<html>Ny sajt</html>')).toBeNull();
	});

	it('reads every photo once, in its original size, but no logo', () => {
		const up = 'https://hkm.nu/wp-content/uploads/2026';
		const photos = `<img src="${up}/01/HKM-logo.webp"><img src="${up}/01/hus-1024x768.webp" srcset="${up}/01/hus-300x225.webp 300w, ${up}/01/hus.webp 800w"><a href="${up}/01/kok.webp"><img src="${up}/01/kok.webp"></a><img src="${up}/01/hall-1024x768.webp">`;
		const record = parseHkmPage(
			'ett',
			flat
				.replace('<div id="fakta"', `${photos}<div id="fakta"`)
				.replace('Namn: ska inte läsas', `<img src="${up}/01/annat.webp">`)
		)!;
		expect(mapHkmRecord(record).images).toEqual([
			`${up}/01/hus.webp`,
			`${up}/01/kok.webp`,
			`${up}/01/hall-1024x768.webp`
		]);
	});

	it('reads a flat saved with only its main photo once more', async () => {
		const old = { ...parseHkmPage('ett', flat)!, images: undefined };
		const calls: string[] = [];
		const listings = await adapter.fetchListings(
			'hkm',
			fetcherFor({ '/lediga-lagenheter/': listPage(['ett']), '/lagenhet/ett/': flat }, calls),
			new Map([['ett', old]])
		);
		expect(calls).toHaveLength(2);
		expect(listings[0].raw).toHaveProperty('images');
	});

	it('maps a flat into the common model', () => {
		const listing = mapHkmRecord(parseHkmPage('ett', flat)!);
		expect(listing).toMatchObject({
			external_id: 'ett',
			url: 'https://hkm.nu/lagenhet/ett/',
			address: 'Påhittegatan 1 A',
			area: 'Simrishamn',
			type: 'apartment',
			rooms: 2,
			size_m2: 61,
			rent_sek: 7500,
			balcony: true,
			contract_type: 'first_hand',
			images: ['https://hkm.nu/wp-content/uploads/2026/01/hus.webp']
		});
		expect(listing.description).toContain('Hiss: nej');
		const no = mapHkmRecord(
			parseHkmPage('tva', flatPage({ title: 't', address: 'a', rent: '1', balcony: 'Nej' }))!
		);
		expect(no.balcony).toBe(false);
	});

	it('reads the list, then each new flat once', async () => {
		const calls: string[] = [];
		const fetcher = fetcherFor(
			{
				'/lediga-lagenheter/': listPage(['ett', 'tva']),
				'/lagenhet/ett/': flat,
				'/lagenhet/tva/': flat
			},
			calls
		);
		const first = await adapter.fetchListings('hkm', fetcher);
		expect(first.map((l) => l.external_id)).toEqual(['ett', 'tva']);
		expect(calls).toEqual([
			'https://hkm.nu/lediga-lagenheter/',
			'https://hkm.nu/lagenhet/ett/',
			'https://hkm.nu/lagenhet/tva/'
		]);

		// Saved flats are reused: only the list page is read.
		const saved = new Map(first.map((l) => [l.external_id, l.raw]));
		const again: string[] = [];
		const second = await adapter.fetchListings(
			'hkm',
			fetcherFor({ '/lediga-lagenheter/': listPage(['ett', 'tva']) }, again),
			saved
		);
		expect(second).toHaveLength(2);
		expect(again).toEqual(['https://hkm.nu/lediga-lagenheter/']);
	});

	it('reads at most ten new flats a run', async () => {
		const slugs = Array.from({ length: 12 }, (_, i) => `hem-${i}`);
		const pages: Record<string, string> = { '/lediga-lagenheter/': listPage(slugs) };
		for (const s of slugs) pages[`/lagenhet/${s}/`] = flat;
		const calls: string[] = [];
		const listings = await adapter.fetchListings('hkm', fetcherFor(pages, calls));
		expect(listings).toHaveLength(10);
		expect(calls).toHaveLength(11);
	});

	it('skips a flat that was let since the list was read', async () => {
		const fetcher = fetcherFor({ '/lediga-lagenheter/': listPage(['ett']) });
		await expect(adapter.fetchListings('hkm', fetcher)).resolves.toEqual([]);
	});

	it('fails when the layout changed or the site is down or busy', async () => {
		const changed = fetcherFor({ '/lediga-lagenheter/': '<html><body>Ny sajt</body></html>' });
		await expect(adapter.fetchListings('hkm', changed)).rejects.toThrow('layout changed');
		const noFacts = fetcherFor({
			'/lediga-lagenheter/': listPage(['ett']),
			'/lagenhet/ett/': '<html></html>'
		});
		await expect(adapter.fetchListings('hkm', noFacts)).rejects.toThrow('layout changed');
		const down = fetcherFor({ '/lediga-lagenheter/': new Response('x', { status: 503 }) });
		await expect(adapter.fetchListings('hkm', down)).rejects.toThrow('503');
		const busy = fetcherFor({ '/lediga-lagenheter/': new Response('x', { status: 429 }) });
		await expect(adapter.fetchListings('hkm', busy)).rejects.toMatchObject({ name: 'SourceBusy' });
	});

	it('accepts a page that says nothing is vacant', async () => {
		const none = fetcherFor({
			'/lediga-lagenheter/': '<html><body>Just nu har vi inga lediga lägenheter.</body></html>'
		});
		await expect(adapter.fetchListings('hkm', none)).resolves.toEqual([]);
	});

	it('runs only for areas that turned HKM on', () => {
		expect(adapter.keyFor(SIMRISHAMN)).toBeNull();
		expect(adapter.keyFor({ ...SIMRISHAMN, landlords: ['hkm'] })).toBe('hkm');
	});
});
