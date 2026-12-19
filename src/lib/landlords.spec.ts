import { describe, expect, it } from 'vitest';
import {
	isFetched,
	isLandlordSource,
	landlordId,
	inMunicipality,
	landlordsFor,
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
			value: { name: 'Ystad Bostäder', municipality: 'Ystad', website: null, vacancy_url: null }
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

describe('landlordsFor', () => {
	const catalog: Landlord[] = [
		{ id: 'b', name: 'Bostadsbolaget', municipality: 'Ystad', website: null },
		{ id: 'a', name: 'Allbo', municipality: 'Tomelilla', website: null },
		{ id: 'c', name: 'Simrishamns Bostäder', municipality: 'Simrishamn', website: null }
	];

	it('puts the area’s own municipality first', () => {
		expect(landlordsFor(catalog, 'ystad').map((l) => l.id)).toEqual(['b', 'c', 'a']);
	});

	it('matches a picked town’s municipality, whatever the case', () => {
		expect(inMunicipality(catalog[2], ' simrishamn ')).toBe(true);
		expect(inMunicipality(catalog[2], 'Ystad')).toBe(false);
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

	it('tells landlord sources from the others', () => {
		expect(isLandlordSource('mkb_fastighets_ab')).toBe(true);
		expect(isLandlordSource('pahitte_fastigheter')).toBe(true);
		expect(isLandlordSource('boio')).toBe(false);
		expect(isLandlordSource('manual')).toBe(false);
	});
});
