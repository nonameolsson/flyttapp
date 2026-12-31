import { describe, expect, it } from 'vitest';
import { parseTownId, townFromRow, townNamed, townPlace, townQuery } from './towns.ts';

describe('townFromRow', () => {
	it('keeps the center as a point', () => {
		expect(
			townFromRow({
				id: 1,
				name: 'Exempelby',
				municipality: 'Exempelstad',
				county: 'Skåne län',
				lat: 55.5,
				lng: 14.2
			})
		).toEqual({
			id: 1,
			name: 'Exempelby',
			municipality: 'Exempelstad',
			county: 'Skåne län',
			center: { lat: 55.5, lng: 14.2 }
		});
	});
});

describe('townPlace', () => {
	it('names the municipality only when the town does not', () => {
		expect(townPlace({ name: 'Ystad', municipality: 'Ystad', county: 'Skåne län' })).toBe(
			'Skåne län'
		);
		expect(townPlace({ name: 'Gärsnäs', municipality: 'Simrishamn', county: 'Skåne län' })).toBe(
			'Simrishamn · Skåne län'
		);
	});
});

describe('parseTownId', () => {
	it('reads a positive id and nothing else', () => {
		expect(parseTownId('2679107')).toBe(2679107);
		expect(parseTownId(' 12 ')).toBe(12);
		expect(parseTownId('')).toBeNull();
		expect(parseTownId(null)).toBeNull();
		expect(parseTownId('0')).toBeNull();
		expect(parseTownId('-4')).toBeNull();
		expect(parseTownId('1.5')).toBeNull();
		expect(parseTownId('9999999999')).toBeNull();
		expect(parseTownId(new File([], 'x'))).toBeNull();
	});
});

describe('townQuery', () => {
	it('trims and caps the query', () => {
		expect(townQuery('  Sim ')).toBe('Sim');
		expect(townQuery('x'.repeat(150))).toHaveLength(100);
	});
});

describe('townNamed', () => {
	const towns = [{ name: 'Malmö' }, { name: 'Malmköping' }, { name: 'Ås' }, { name: 'As' }];

	it('finds the town whose name was typed in full, with or without its marks', () => {
		expect(townNamed(towns, ' malmö ')).toBe(towns[0]);
		expect(townNamed(towns, 'Malmo')).toBe(towns[0]);
		expect(townNamed(towns, 'Malm')).toBeNull();
	});

	it('takes the name as it was spelled first', () => {
		expect(townNamed(towns, 'ås')).toBe(towns[2]);
	});

	it('leaves a name that several towns have to the visitor', () => {
		expect(townNamed([{ name: 'Ås' }, { name: 'Ås' }], 'Ås')).toBeNull();
	});
});
