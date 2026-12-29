import { describe, expect, it } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import { createMkbFastighet, mapMkbCard, parseMkbHomePage, parseMkbPage } from './mkb-fastighet.ts';

// A made-up list page in the shape MKB's "Lediga lägenheter" page has.

const mkbFastighet = createMkbFastighet({ pauseMs: 0 });

const IMG = 'https://www.mkbfastighet.se/cdn-cgi/image/format=auto,width=750/contentassets/abc';

function tag(text: string): string {
	return `<div class="text-pink flex items-center"> <span class="inline-block [&#38;>svg]:w-full" aria-hidden="true"> <svg viewBox="0 0 24 24"><path d="M0 0"/></svg> </span> <p class="text-p  "> ${text} </p> </div>`;
}

function card(options: {
	path: string;
	heading: string;
	area: string;
	tags: string[];
	facts: [string, string][];
	newBuild?: boolean;
}): string {
	const badge = options.newBuild
		? '<div class="bg-pink self-start rounded-md px-3 py-2 text-white"> <p class="text-p  inline-flex"> Nyproduktion </p> </div>'
		: '';
	const facts = options.facts
		.map(
			([label, value]) =>
				`<p class="text-p  ">  <span class="font-bold">${label}</span> ${value} </p>`
		)
		.join('');
	return `<div class="border-lightgrey relative flex w-full cursor-pointer flex-col gap-8 rounded-md border"> <div class="flex h-full flex-col gap-4">  <div class="lg:h-[16.4rem]"> <img src="${IMG}/1/?width=800&amp;format=webp" class="h-full w-full"> </div> <div class="grid"> <div class="h-[7.375rem]"> <img src="${IMG}/2/?width=400&amp;format=webp" class="h-full"> </div> </div>  </div> <div class="flex w-full flex-col"> <div class="flex justify-between"> <div> <h3 class="text-h3  mb-2 font-bold"> ${options.heading} </h3> <p class="text-p  mb-3"> ${options.area} </p> </div> ${badge} </div> <div class="border-lightgrey flex flex-wrap gap-8 border-y py-3 lg:gap-2"> ${options.tags.map(tag).join('')} </div> <div class="mt-3 flex justify-between"> <div class="flex flex-col gap-1"> ${facts} </div> <div class="mt-auto flex items-center"> <a href="${options.path}" class="flex items-center"> <span class="mr-2.5">Till lägenheten</span> </a> </div> </div> </div> <a href="${options.path}" class="absolute inset-0"></a> </div>`;
}

const markers = [
	{
		title: 'Påhittegatan 5 B',
		url: '/vill-hyra/lediga-lagenheter/pahittegatan-5b-100-200-01/',
		address: 'Påhittegatan 5 B',
		location: { latitude: 55.58, longitude: 12.98 }
	}
];

function page(cards: string[], count = cards.length): string {
	return `<html><body><main><p>${count} Resultat</p><mkb-map googleapikey="x" markers="${encodeURIComponent(JSON.stringify(markers))}"></mkb-map><div id="list">${cards.join('')}</div></main><script>const x = 1;</script></body></html>`;
}

const plainFlat = card({
	path: '/vill-hyra/lediga-lagenheter/pahittegatan-5b-100-200-01/',
	heading: 'Påhittegatan 5 B',
	area: 'Exempelstaden',
	tags: ['Lägenhet', '94,2 kvm', 'Hiss, Balkong/Uteplats'],
	facts: [
		['Antal rum', '3 rum och kök'],
		['Hyra per månad', '15968 kr/mån'],
		['Ledig fr.o.m', '2027-02-01']
	]
});

const newBuild = card({
	path: '/vill-hyra/lediga-lagenheter/nybyggevagen-10-b-300-008-01-300-008-01/',
	heading: 'Nybyggevägen 10 B lgh 1102 (300-008-01)',
	area: 'Nyområdet',
	tags: ['Studentlägenhet', '32,6 kvm', 'Hiss'],
	facts: [
		['Antal rum', '1 rum och kök'],
		['Hyra per månad', '8360 kr/mån'],
		['Ledig fr.o.m', '2027-04-01']
	],
	newBuild: true
});

describe('MKB adapter', () => {
	it('reads every card and its coordinates', () => {
		const cards = parseMkbPage(page([plainFlat, newBuild]));
		expect(cards).toHaveLength(2);
		expect(cards[0]).toMatchObject({
			id: '100-200-01',
			heading: 'Påhittegatan 5 B',
			area: 'Exempelstaden',
			tags: ['Lägenhet', '94,2 kvm', 'Hiss, Balkong/Uteplats'],
			newBuild: false,
			lat: 55.58,
			lng: 12.98,
			images: [`${IMG}/1/?width=800&format=webp`, `${IMG}/2/?width=400&format=webp`]
		});
		expect(cards[1]).toMatchObject({ id: '300-008-01', newBuild: true, lat: null });
	});

	it('maps a card into the common model', () => {
		const [flat, student] = parseMkbPage(page([plainFlat, newBuild])).map((c) => mapMkbCard(c));
		expect(flat).toMatchObject({
			external_id: '100-200-01',
			url: 'https://www.mkbfastighet.se/vill-hyra/lediga-lagenheter/pahittegatan-5b-100-200-01/',
			title: 'Lägenhet, 3 rum och kök',
			address: 'Påhittegatan 5 B',
			area: 'Malmö',
			type: 'apartment',
			rooms: 3,
			size_m2: 94.2,
			rent_sek: 15968,
			balcony: true,
			available_from: '2027-02-01',
			contract_type: 'first_hand'
		});
		expect(flat.description).toContain('Område: Exempelstaden');
		expect(student).toMatchObject({
			address: 'Nybyggevägen 10 B',
			title: 'Studentlägenhet, 1 rum och kök',
			rooms: 1,
			size_m2: 32.6,
			balcony: false
		});
		expect(student.description).toContain('Studentlägenhet');
		expect(student.description).toContain('Nyproduktion');
	});

	it("adds the floor plan and the other photos from the home's own page", async () => {
		const own = `<img src="/cdn-cgi/image/format=auto,width=750/contentassets/abc/1/" alt=""><img src="/contentassets/abc/7/" alt=""><img src="/contentassets/abc/7/" alt><div id="panel-1"></div><div id="panel-3"><img src="https://www.mkbfastighet.se/contentassets/abc/9/" alt="Planritning"></div><img src="/contentassets/other/3/">`;
		const plan = 'https://www.mkbfastighet.se/contentassets/abc/9/';
		expect(parseMkbHomePage(own).floorPlans).toEqual([plan]);

		const calls: string[] = [];
		const fetcher = ((url: string) => {
			calls.push(url);
			return Promise.resolve(
				new Response(url.endsWith('/lediga-lagenheter/') ? page([plainFlat]) : own)
			);
		}) as unknown as typeof fetch;
		const [flat] = await mkbFastighet.fetchListings('mkb_fastighets_ab', fetcher);
		expect(flat.raw).toMatchObject({ floorPlans: [plan] });
		// The list's two photos stay first; only the one it lacks is added.
		expect(flat.images).toHaveLength(3);
		expect(flat.images[0]).toBe(`${IMG}/1/?width=800&format=webp`);
		expect(flat.images[2]).toContain('/contentassets/abc/7/');

		const again = await mkbFastighet.fetchListings(
			'mkb_fastighets_ab',
			fetcher,
			new Map([[flat.external_id, flat.raw]])
		);
		expect(calls).toHaveLength(3);
		expect(again[0].images).toEqual(flat.images);
	});

	it('fetches the list page and identifies itself', async () => {
		const calls: [string, RequestInit | undefined][] = [];
		const fetcher = (url: string, init?: RequestInit) => {
			calls.push([url, init]);
			return Promise.resolve(new Response(page([plainFlat])));
		};
		const listings = await mkbFastighet.fetchListings(
			'mkb_fastighets_ab',
			fetcher as unknown as typeof fetch
		);
		expect(listings).toHaveLength(1);
		expect(calls[0][0]).toBe('https://www.mkbfastighet.se/vill-hyra/lediga-lagenheter/');
		expect((calls[0][1]!.headers as Record<string, string>)['user-agent']).toMatch(/^Flyttapp\//);
	});

	it('accepts an empty list but fails when the page changed', async () => {
		const empty = () => Promise.resolve(new Response(page([], 0)));
		await expect(mkbFastighet.fetchListings('mkb_fastighets_ab', empty)).resolves.toEqual([]);
		const changed = () => Promise.resolve(new Response('<html><body>Ny sajt</body></html>'));
		await expect(mkbFastighet.fetchListings('mkb_fastighets_ab', changed)).rejects.toThrow(
			'layout changed'
		);
		const down = () => Promise.resolve(new Response('Down', { status: 503 }));
		await expect(mkbFastighet.fetchListings('mkb_fastighets_ab', down)).rejects.toThrow('503');
	});

	it('runs only for areas that turned MKB on', () => {
		expect(mkbFastighet.keyFor(SIMRISHAMN)).toBeNull();
		expect(
			mkbFastighet.keyFor({ name: 'Malmö', qasaArea: 'se/malmo', landlords: ['mkb_fastighets_ab'] })
		).toBe('mkb_fastighets_ab');
	});
});
