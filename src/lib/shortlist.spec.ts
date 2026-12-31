import { describe, expect, it } from 'vitest';
import type { SharedShortlistHome, SharedWholeHome } from '#lib/supabase/database.types.ts';
import {
	buildShortlist,
	homeLinkName,
	isLinkPreview,
	ownOnPage,
	parseGreeting,
	parseHomePage,
	parseShortlistForm,
	previewHome,
	shortlistHome
} from './shortlist.ts';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

const valid = { name: 'Till mamma', greeting: 'Hej!\r\nVad tycker du?', days: '14' };

describe('parseShortlistForm', () => {
	it('reads a list, in Swedish unless English was chosen', () => {
		expect(parseShortlistForm(form(valid))).toEqual({
			ok: true,
			days: 14,
			values: { name: 'Till mamma', greeting: 'Hej!\nVad tycker du?', days: '14', language: 'sv' }
		});
		expect(parseShortlistForm(form({ ...valid, language: 'en' })).values.language).toBe('en');
	});

	it.each([
		['name', { name: '  ' }],
		['name', { name: 'a'.repeat(101) }],
		['greeting', { greeting: 'a'.repeat(1001) }],
		['days', { days: '0' }],
		['days', { days: '91' }],
		['days', { days: '1.5' }]
	])('names a bad %s', (problem, change) => {
		expect(parseShortlistForm(form({ ...valid, ...change }))).toMatchObject({
			ok: false,
			problem
		});
	});
});

describe('parseGreeting', () => {
	it('is trimmed, may be empty and may not be too long', () => {
		expect(parseGreeting(form({ greeting: ' Hej!\r\nVad tycker du? ' }))).toBe(
			'Hej!\nVad tycker du?'
		);
		expect(parseGreeting(form({ greeting: ' ' }))).toBe('');
		expect(parseGreeting(form({ greeting: 'a'.repeat(1001) }))).toBeNull();
	});
});

const home: SharedShortlistHome = {
	address: 'Provgatan 1',
	area: 'Exempelstad',
	type: 'apartment',
	rooms: 2.5,
	size_m2: 55,
	rent_sek: 7500,
	available_from: '2027-02-01',
	gone: false,
	image: null,
	url: null
};

describe('shortlistHome', () => {
	it('words a home in the list’s language', () => {
		const sv = shortlistHome(home, 'sv');
		expect(sv.name).toBe('Provgatan 1');
		expect(sv.place).toBe('Lägenhet, Exempelstad');
		expect(sv.facts).toEqual(['2,5 rum', '55 m²', 'ledig från 1 februari 2027']);
		expect(shortlistHome(home, 'en').facts[0]).toContain('2.5');
	});

	it('leaves out what is not known, and names a home without an address by its type', () => {
		const bare = shortlistHome(
			{ ...home, address: null, rooms: null, size_m2: null, rent_sek: null, available_from: null },
			'sv'
		);
		expect(bare).toMatchObject({ name: 'Lägenhet', place: 'Exempelstad', rent: null, facts: [] });
	});
});

describe('what one home’s page shows', () => {
	const [a, b] = ['1', '2'].map((n) => `0000000${n}-0000-4000-8000-000000000000`);
	const sent = (fields: [string, string][]) => {
		const form = new FormData();
		for (const [name, value] of fields) form.append(name, value);
		return form;
	};

	it('keeps known parts and ids, each once', () => {
		expect(
			parseHomePage(
				sent([
					['part', 'ad'],
					['part', 'photos'],
					['part', 'score'],
					['photo', a],
					['photo', a],
					['photo', 'x'],
					['note', b]
				])
			)
		).toEqual({ parts: ['photos', 'ad'], photo_ids: [a], note_ids: [b] });
	});

	it('can be nothing but what always shows', () => {
		expect(parseHomePage(new FormData())).toEqual({ parts: [], photo_ids: [], note_ids: [] });
	});

	it('counts the photos and notes that are still there', () => {
		const link = { photo_ids: [a, b], note_ids: [b] };
		expect(ownOnPage(link, [{ id: a }], [{ id: a }])).toEqual({ photos: 1, notes: 0 });
		expect(ownOnPage(link, [], [])).toBeNull();
	});
});

describe('the page of one home', () => {
	const whole: SharedWholeHome = {
		parts: ['photos', 'facts', 'description', 'ad'],
		own_photos: [],
		notes: [],
		images: ['https://example.com/a.jpg'],
		description: 'A bright flat with a balcony in the middle of the town.',
		contract_type: 'first_hand',
		available_to: null,
		closes_at: '2027-01-10',
		utilities_sek: null,
		furnished: false,
		balcony: true,
		garden: null,
		build_year: 1968,
		renovation_year: null
	};
	const factsOn = (day: string) =>
		shortlistHome({ ...home, whole }, 'sv', new Date(day)).whole?.facts.map((fact) => fact.label);

	it('has the facts somebody has stated, in the link’s language', () => {
		expect(factsOn('2027-01-10T20:00:00Z')).toEqual([
			'Kontrakt',
			'Ledig från',
			'Sista ansökningsdag',
			'Möblerad',
			'Balkong eller uteplats',
			'Byggår'
		]);
		expect(shortlistHome({ ...home, whole }, 'en').whole).toMatchObject({
			factsTitle: 'Facts',
			descriptionLang: 'en'
		});
	});

	it('has each photo once, also when the ad lists it twice', () => {
		const [a, b] = ['https://example.com/a.jpg', 'https://example.com/b.jpg'];
		const shown = shortlistHome({ ...home, whole: { ...whole, images: [a, b, a] } }, 'sv');
		expect(shown.whole?.images).toEqual([a, b]);
	});

	it('leaves out a last day that has passed in Sweden', () => {
		expect(factsOn('2027-01-10T23:30:00Z')).not.toContain('Sista ansökningsdag');
	});

	const page = (change: Partial<SharedShortlistHome>, language: 'sv' | 'en' = 'sv') =>
		buildShortlist({
			name: 'Provgatan 1',
			greeting: null,
			language,
			expires_at: '2027-01-10T12:00:00Z',
			homes: [{ ...home, whole, ...change }]
		});

	it('previews the home in a chat, and says when it is gone', () => {
		expect(page({}).summary.replace(/\u00a0/g, ' ')).toBe(
			'Lägenhet, Exempelstad · 2,5 rum · 55 m² · 7 500 kr/mån'
		);
		expect(page({ gone: true }).summary).toMatch(/^Inte längre kvar · /);
	});

	it('asks nobody to apply for a home that is gone', () => {
		const gone = page({ gone: true });
		expect(gone.lead).toContain('borttagen');
		expect(gone.homes[0].whole?.facts.map((fact) => fact.label)).not.toContain(
			'Sista ansökningsdag'
		);
	});

	it('says when the ad is in another language than the page', () => {
		expect(page({}, 'sv').homes[0].whole?.descriptionNote).toContain('engelska');
		expect(page({}, 'en').homes[0].whole?.descriptionNote).toBeNull();
	});

	it('gives the rent its currency', () => {
		expect(shortlistHome(home, 'en').boxes[0].value).toBe('SEK 7,500');
	});

	it('has the photos and notes picked for it, each note in its own language', () => {
		const notes = ['Fint ljus och nära till affären.', 'The kitchen is small.'];
		const shown = shortlistHome({ ...home, whole: { ...whole, own_photos: ['p1'], notes } }, 'sv');
		expect(shown.whole).toMatchObject({
			ownPhotos: ['p1'],
			ownPhotosTitle: 'Våra egna foton',
			notes: [
				{ text: notes[0], lang: 'sv' },
				{ text: notes[1], lang: 'en' }
			]
		});
	});

	it('knows when the ad is left out by choice', () => {
		const without = shortlistHome({ ...home, whole: { ...whole, parts: ['facts'] } }, 'sv');
		expect(without.whole?.showsAd).toBe(false);
		expect(shortlistHome({ ...home, whole }, 'sv').whole?.showsAd).toBe(true);
	});

	it('is there only for a home shared on its own', () => {
		expect(shortlistHome(home, 'sv').whole).toBeNull();
	});

	it('is called by the address, or the type of home', () => {
		expect(homeLinkName({ address: ' Provgatan 1 ', type: 'house' }, 'sv')).toBe('Provgatan 1');
		expect(homeLinkName({ address: null, type: 'house' }, 'en')).toBe('House');
		expect(homeLinkName({ address: 'å'.repeat(200), type: 'house' }, 'sv')).toHaveLength(100);
	});
});

describe('buildShortlist', () => {
	it('keeps the order of the homes', () => {
		const doc = buildShortlist({
			name: 'Till mamma',
			greeting: null,
			language: 'en',
			expires_at: '2027-01-10T12:00:00Z',
			homes: [home, { ...home, address: 'Provgatan 2' }]
		});
		expect(doc.locale).toBe('en');
		expect(doc.homes.map((h) => h.name)).toEqual(['Provgatan 1', 'Provgatan 2']);
		expect(doc.validUntil).toContain('10 January 2027');
	});
});

describe('previewHome', () => {
	const listing = {
		...home,
		removed_at: null,
		listing_image: [
			{ url: 'https://example.com/b.jpg', position: 1 },
			{ url: 'https://example.com/a.jpg', position: 0 }
		],
		listing_source: [
			{ source: 'facebook', url: 'https://example.com/fb', removed_at: null },
			{ source: 'qasa', url: 'https://example.com/qasa', removed_at: null }
		]
	};

	it('takes the first photo, and the Facebook post only when there is no other ad', () => {
		expect(previewHome(listing)).toMatchObject({
			image: 'https://example.com/a.jpg',
			url: 'https://example.com/qasa',
			gone: false
		});
	});

	it('links no ad for a home that is gone', () => {
		expect(previewHome({ ...listing, removed_at: '2027-01-01' })).toMatchObject({
			gone: true,
			url: null
		});
	});
});

describe('isLinkPreview', () => {
	it('knows a preview fetch from a person', () => {
		expect(isLinkPreview('facebookexternalhit/1.1 Twitterbot/1.0')).toBe(true);
		expect(isLinkPreview('WhatsApp/2.23')).toBe(true);
		expect(
			isLinkPreview('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1')
		).toBe(false);
	});
});
