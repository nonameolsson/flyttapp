import { describe, expect, it } from 'vitest';
import {
	boioUrl,
	isFetched,
	viaBoio,
	isLandlordSource,
	landlordId,
	inMunicipality,
	areaLandlords,
	hasOtherLandlords,
	searchLandlords,
	parseLandlordForm,
	parseWebsite,
	type Landlord
} from './landlords.ts';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.append(key, value);
	return data;
}

describe('landlordId', () => {
	it('makes a stable id from the name', () => {
		expect(landlordId('Simrishamns Bostäder')).toBe('simrishamns_bostader');
		expect(landlordId('  Stångåstaden AB ')).toBe('stangastaden_ab');
		expect(landlordId('Hem & Hyra i Ö-vik')).toBe('hem_hyra_i_o_vik');
	});

	it('gives null when nothing usable is left', () => {
		expect(landlordId('')).toBeNull();
		expect(landlordId('!!')).toBeNull();
		expect(landlordId('Å')).toBeNull();
	});

	it('keeps ids within 60 characters', () => {
		expect(landlordId('a '.repeat(80))!.length).toBeLessThanOrEqual(60);
	});
});

describe('parseWebsite', () => {
	it('adds https to a bare address', () => {
		expect(parseWebsite('stangastaden.se')).toBe('https://stangastaden.se');
		expect(parseWebsite(' http://example.se/lediga ')).toBe('http://example.se/lediga');
	});

	it('treats empty as no website and rejects what is not one', () => {
		expect(parseWebsite('  ')).toBeNull();
		expect(parseWebsite('not a site')).toBeUndefined();
		expect(parseWebsite('localhost')).toBeUndefined();
		expect(parseWebsite('javascript:alert(1)')).toBeUndefined();
	});
});

describe('parseLandlordForm', () => {
	it('reads a landlord', () => {
		expect(
			parseLandlordForm(form({ name: ' Ystad Bostäder ', municipality: 'Ystad', website: '' }))
		).toEqual({
			ok: true,
			value: {
				name: 'Ystad Bostäder',
				municipality: 'Ystad',
				website: null,
				vacancy_url: null,
				queue: 'unknown',
				queue_url: null,
				queue_renew_months: null,
				queue_costs: false
			}
		});
	});

	it('reads the queue, and its page only when there is one', () => {
		const read = (values: Record<string, string>) =>
			parseLandlordForm(form({ name: 'Y', municipality: 'Ystad', ...values }));
		expect(read({ queue: 'yes', queue_url: 'ystad.example/ko' })).toMatchObject({
			ok: true,
			value: { queue: 'yes', queue_url: 'https://ystad.example/ko' }
		});
		expect(read({ queue: 'no', queue_url: 'not a page' })).toMatchObject({
			ok: true,
			value: { queue: 'no', queue_url: null }
		});
		const rules = { queue_renew_months: '12', queue_costs: 'on' };
		expect(read({ queue: 'yes', ...rules })).toMatchObject({
			value: { queue_renew_months: 12, queue_costs: true }
		});
		expect(read({ queue: 'no', ...rules })).toMatchObject({
			value: { queue_renew_months: null, queue_costs: false }
		});
		expect(read({ queue: 'yes', queue_renew_months: '40' })).toEqual({
			ok: false,
			errors: { queue_renew_months: true }
		});
		expect(read({ queue: 'yes', queue_url: 'not a page' })).toEqual({
			ok: false,
			errors: { queue_url: true }
		});
	});

	it('reads a vacancy page', () => {
		const parsed = parseLandlordForm(
			form({ name: 'Ystad Bostäder', municipality: 'Ystad', vacancy_url: 'ystad.example/lediga' })
		);
		expect(parsed.ok && parsed.value.vacancy_url).toBe('https://ystad.example/lediga');
		expect(
			parseLandlordForm(form({ name: 'Y', municipality: 'Ystad', vacancy_url: 'not a page' }))
		).toEqual({ ok: false, errors: { vacancy_url: true } });
	});

	it('reports each problem', () => {
		expect(parseLandlordForm(form({ name: '', municipality: '', website: 'x y' }))).toEqual({
			ok: false,
			errors: { name: true, municipality: true, website: true }
		});
	});
});

describe('areaLandlords', () => {
	const catalog: Landlord[] = [
		{ id: 'b', name: 'Bostadsbolaget', municipality: 'Ystad', website: null },
		{ id: 'a', name: 'Allbo', municipality: 'Tomelilla', website: null },
		{ id: 'c', name: 'Simrishamns Bostäder', municipality: 'Simrishamn', website: null },
		{ id: 'd', name: 'Ystadhem', municipality: 'Ystad', website: null, boio_slug: 'ystadhem' }
	];

	it('shows only the area’s own municipality, leaving out Boio landlords', () => {
		expect(areaLandlords(catalog, 'ystad', []).map((l) => l.id)).toEqual(['b']);
	});

	it('keeps ticked landlords from elsewhere, after the local ones', () => {
		expect(areaLandlords(catalog, 'Ystad', ['c', 'a', 'd']).map((l) => l.id)).toEqual([
			'b',
			'd',
			'c',
			'a'
		]);
	});

	it('shows only ticked ones before a town is chosen', () => {
		expect(areaLandlords(catalog, ' ', []).map((l) => l.id)).toEqual([]);
		expect(areaLandlords(catalog, '', ['a']).map((l) => l.id)).toEqual(['a']);
	});
	it('matches a picked town’s municipality, whatever the case', () => {
		expect(inMunicipality(catalog[2], ' simrishamn ')).toBe(true);
		expect(inMunicipality(catalog[2], 'Ystad')).toBe(false);
	});

	it('matches any municipality a landlord is known in', () => {
		const big = {
			municipality: 'Eskilstuna',
			municipalities: ['Eskilstuna', 'Malmö', 'Trelleborg']
		};
		expect(inMunicipality(big, 'trelleborg')).toBe(true);
		expect(inMunicipality(big, 'Ystad')).toBe(false);
	});
});

describe('isFetched', () => {
	it('knows which landlords have an adapter or a vacancy page', () => {
		expect(isFetched({ id: 'simrishamns_bostader' })).toBe(true);
		expect(isFetched({ id: 'ystad_bostader', vacancy_url: null })).toBe(false);
		expect(isFetched({ id: 'ystad_bostader', vacancy_url: 'https://ystad.example/lediga' })).toBe(
			true
		);
	});

	it('counts a landlord on Boio as fetched, unless it has an adapter', () => {
		expect(viaBoio({ id: 'pahitte_hem', boio_slug: 'pahitte-hem' })).toBe(true);
		expect(isFetched({ id: 'pahitte_hem', boio_slug: 'pahitte-hem' })).toBe(true);
		expect(viaBoio({ id: 'mkb_fastighets_ab', boio_slug: 'mkb' })).toBe(false);
		expect(viaBoio({ id: 'pahitte_hem', boio_slug: null })).toBe(false);
		expect(boioUrl('pahitte-hem')).toBe('https://boio.se/hyra/hyresvard/pahitte-hem');
	});

	it('tells landlord sources from the others', () => {
		expect(isLandlordSource('mkb_fastighets_ab')).toBe(true);
		expect(isLandlordSource('pahitte_fastigheter')).toBe(true);
		expect(isLandlordSource('boio')).toBe(false);
		expect(isLandlordSource('manual')).toBe(false);
	});
});

describe('searchLandlords', () => {
	const catalog: Landlord[] = [
		{ id: 'mkb', name: 'MKB Fastighets AB', municipality: 'Malmö', website: null },
		{ id: 'stena', name: 'Stena Fastigheter', municipality: 'Malmö', website: null },
		{ id: 'vb', name: 'Västerbro', municipality: 'Trelleborg', website: null },
		{ id: 'boio', name: 'Malmöhem', municipality: 'Malmö', website: null, boio_slug: 'm' }
	];

	it('needs two characters', () => {
		expect(searchLandlords(catalog, 'm', [])).toEqual([]);
	});

	it('finds by name or municipality, ignoring case and diacritics', () => {
		expect(searchLandlords(catalog, 'vaster', []).map((l) => l.id)).toEqual(['vb']);
		expect(searchLandlords(catalog, 'malmo', []).map((l) => l.id)).toEqual(['mkb', 'stena']);
	});

	it('puts name matches before municipality matches', () => {
		expect(searchLandlords(catalog, 'ste', []).map((l) => l.id)).toEqual(['stena', 'vb']);
		expect(searchLandlords(catalog, 'fast', []).map((l) => l.id)).toEqual(['mkb', 'stena']);
	});

	it('leaves out shown and Boio landlords, and stops at the limit', () => {
		expect(searchLandlords(catalog, 'malmö', ['mkb']).map((l) => l.id)).toEqual(['stena']);
		expect(searchLandlords(catalog, 'malmö', [], 1)).toHaveLength(1);
	});

	it('tells whether anything is left to add', () => {
		expect(hasOtherLandlords(catalog, ['mkb', 'stena'])).toBe(true);
		expect(hasOtherLandlords(catalog, ['mkb', 'stena', 'vb'])).toBe(false);
	});
});
