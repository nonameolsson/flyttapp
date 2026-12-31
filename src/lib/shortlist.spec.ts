import { describe, expect, it } from 'vitest';
import type { SharedShortlistHome } from '#lib/supabase/database.types.ts';
import {
	buildShortlist,
	isLinkPreview,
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
