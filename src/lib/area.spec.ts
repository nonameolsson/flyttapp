import { describe, expect, it } from 'vitest';
import {
	areasNeedFetch,
	inSweden,
	parseAreaForm,
	parseCoordinates,
	suggestQasaArea
} from './area.ts';

function form(fields: Record<string, string | string[]>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		for (const v of Array.isArray(value) ? value : [value]) data.append(key, v);
	}
	return data;
}

describe('inSweden', () => {
	it('refuses swapped coordinates and other countries', () => {
		expect(inSweden({ lat: 55.5565, lng: 14.3532 })).toBe(true);
		expect(inSweden({ lat: 14.3532, lng: 55.5565 })).toBe(false);
		expect(inSweden({ lat: 48.85, lng: 2.35 })).toBe(false);
	});
});

describe('parseCoordinates', () => {
	it('reads the forms people copy', () => {
		expect(parseCoordinates('55.5565, 14.3532')).toEqual({ lat: 55.5565, lng: 14.3532 });
		expect(parseCoordinates('55.5565 14.3532')).toEqual({ lat: 55.5565, lng: 14.3532 });
		expect(parseCoordinates('55,5565 14,3532')).toEqual({ lat: 55.5565, lng: 14.3532 });
		expect(parseCoordinates('55,5565; 14,3532')).toEqual({ lat: 55.5565, lng: 14.3532 });
		expect(
			parseCoordinates('https://www.google.com/maps/place/Ystad/@55.4295,13.82,14z/data=x')
		).toEqual({ lat: 55.4295, lng: 13.82 });
	});

	it('refuses anything else', () => {
		expect(parseCoordinates('')).toBeNull();
		expect(parseCoordinates('Simrishamn')).toBeNull();
		expect(parseCoordinates('95.1, 14.3')).toBeNull();
		expect(parseCoordinates('55.1, 14.3, 2')).toBeNull();
	});
});

describe('suggestQasaArea', () => {
	it('spells the town as Qasa does', () => {
		expect(suggestQasaArea('Simrishamn')).toBe('se/simrishamn');
		expect(suggestQasaArea(' Ängelholm ')).toBe('se/angelholm');
		expect(suggestQasaArea('Upplands Väsby')).toBe('se/upplands-vasby');
		expect(suggestQasaArea('  ')).toBeNull();
	});
});

describe('parseAreaForm', () => {
	const catalog = ['simrishamns_bostader', 'ystad_bostader'];

	it('suggests the Qasa area from the name and drops unknown landlords', () => {
		const parsed = parseAreaForm(
			form({
				name: 'Ystad',
				center: '55.4295, 13.82',
				qasa: 'on',
				qasa_area: '',
				landlords: ['simrishamns_bostader', 'made_up_landlord']
			}),
			catalog
		);
		expect(parsed).toEqual({
			ok: true,
			value: {
				name: 'Ystad',
				center_lat: 55.4295,
				center_lng: 13.82,
				qasa_area: 'se/ystad',
				landlords: ['simrishamns_bostader'],
				town_id: null
			}
		});
	});

	it('keeps the town the name was picked from', () => {
		const parsed = parseAreaForm(
			form({ name: 'Gärsnäs', center: '55.549, 14.179', town_id: '2712628' }),
			catalog
		);
		expect(parsed.ok && parsed.value.town_id).toBe(2712628);
		const typed = parseAreaForm(
			form({ name: 'Gärsnäs', center: '55.549, 14.179', town_id: 'x' }),
			catalog
		);
		expect(typed.ok && typed.value.town_id).toBeNull();
	});

	it('keeps a given Qasa area, or none when Qasa is off', () => {
		const given = parseAreaForm(
			form({ name: 'Kivik', center: '55.68 14.23', qasa: 'on', qasa_area: 'SE/kivik' }),
			catalog
		);
		expect(given.ok && given.value.qasa_area).toBe('se/kivik');
		const off = parseAreaForm(
			form({ name: 'Kivik', center: '55.68 14.23', qasa_area: 'se/kivik' }),
			catalog
		);
		expect(off.ok && off.value.qasa_area).toBeNull();
	});

	it('reports each problem', () => {
		expect(
			parseAreaForm(form({ name: '', center: 'x', qasa: 'on', qasa_area: 'qasa.com/x' }), catalog)
		).toEqual({
			ok: false,
			errors: { name: true, center: true, qasa_area: true }
		});
	});
});

describe('areasNeedFetch', () => {
	it('is due when the areas changed after the last fetch', () => {
		expect(
			areasNeedFetch({
				areas_changed_at: '2026-12-19T16:40:00Z',
				areas_fetched_at: '2026-12-19T16:07:00Z'
			})
		).toBe(true);
		expect(
			areasNeedFetch({ areas_changed_at: '2026-12-19T16:40:00Z', areas_fetched_at: null })
		).toBe(true);
	});

	it('is not due once fetched, or before anything changed', () => {
		expect(
			areasNeedFetch({
				areas_changed_at: '2026-12-19T16:40:00Z',
				areas_fetched_at: '2026-12-19T16:40:05Z'
			})
		).toBe(false);
		expect(areasNeedFetch({ areas_changed_at: null, areas_fetched_at: null })).toBe(false);
		// Before the migration the columns are missing.
		expect(areasNeedFetch({})).toBe(false);
	});
});
