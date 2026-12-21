import { describe, expect, it } from 'vitest';
import { aiFormValues, worthReading, type PasteAnswer } from './paste-ai.ts';
import { pasteFormValues } from './paste.ts';

const TODAY = new Date('2026-12-21T12:00:00Z');

const nothing: PasteAnswer = {
	address: null,
	area: null,
	type: null,
	contract_type: null,
	rent_sek: null,
	utilities_included: null,
	utilities_sek: null,
	rooms: null,
	size_m2: null,
	balcony: null,
	garden: null,
	furnished: null,
	build_year: null,
	renovation_year: null,
	available_from: null,
	available_to: null,
	closes_at: null
};

function read(text: string, answer: Partial<PasteAnswer>, areas: string[] = []) {
	return aiFormValues({ ...nothing, ...answer }, pasteFormValues(text, null, TODAY, areas), text);
}

describe('aiFormValues', () => {
	it('fills the form from the answer and keeps the text and heading', () => {
		const text = 'Mysig tvåa uthyres\nStorgatan 12 B i Borrby, 8,5k allt ingår, omöblerad';
		const values = read(text, {
			address: 'Storgatan 12B',
			area: 'Borrby',
			type: 'apartment',
			contract_type: 'second_hand',
			rent_sek: 8500,
			utilities_included: true,
			rooms: 2,
			furnished: false,
			available_from: '2027-02-01',
			available_to: '2027-07-31'
		});
		expect(values).toMatchObject({
			title: 'Mysig tvåa uthyres',
			description: text,
			address: 'Storgatan 12B',
			area: 'Borrby',
			contract_type: 'second_hand',
			rent_sek: '8500',
			utilities_sek: '0',
			rooms: '2',
			furnished: 'no',
			available_from: '2027-02-01',
			available_to: '2027-07-31'
		});
	});

	it('leaves empty what the AI was not sure of, also where the rules guessed', () => {
		const text = 'Trea uthyres, deposition 9000 kr';
		expect(pasteFormValues(text, null, TODAY).rent_sek).toBe('9000');
		expect(read(text, { rooms: 3 }).rent_sek).toBe('');
	});

	it('drops an address or area the text does not have', () => {
		const values = read('Fin trea nära havet', { address: 'Strandvägen 1', area: 'Simrishamn' });
		expect(values.address).toBe('');
		expect(values.area).toBe('');
	});

	it("uses the household's own name for the area", () => {
		expect(read('Trea i SIMRISHAMN', { area: 'SIMRISHAMN' }, ['Simrishamn']).area).toBe(
			'Simrishamn'
		);
	});

	it('drops values the form would refuse, and keeps the rest', () => {
		const values = read('Trea', {
			rooms: 300,
			size_m2: 0,
			rent_sek: 12,
			build_year: 92,
			available_from: '2027-02-30',
			closes_at: 'snart',
			renovation_year: 2021
		});
		for (const field of ['rooms', 'size_m2', 'rent_sek', 'build_year']) {
			expect(values[field], field).toBe('');
		}
		expect(values.available_from).toBe('');
		expect(values.closes_at).toBe('');
		expect(values.renovation_year).toBe('2021');
	});

	it('drops an end date before the start', () => {
		const values = read('Trea', { available_from: '2027-03-01', available_to: '2027-01-31' });
		expect(values.available_from).toBe('2027-03-01');
		expect(values.available_to).toBe('');
	});

	it('keeps second hand for a Facebook link when the text does not say', () => {
		const text = 'Trea uthyres https://www.facebook.com/groups/1/posts/2';
		expect(read(text, {}).contract_type).toBe('second_hand');
		expect(read(text, { contract_type: 'first_hand' }).contract_type).toBe('first_hand');
	});
});

describe('worthReading', () => {
	it('is false for a link on its own', () => {
		expect(worthReading('https://www.facebook.com/share/p/abc/')).toBe(false);
		expect(worthReading('Trea https://example.com')).toBe(true);
	});
});
