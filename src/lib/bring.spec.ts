import { describe, expect, it } from 'vitest';
import {
	askedFor,
	bringRows,
	foodOrder,
	hasBring,
	iBring,
	lacking,
	orderLine,
	parseAsksForm,
	parseBringForm
} from './bring.ts';
import type { MoveBring, MoveThing } from './supabase/database.types.ts';

const form = (...fields: [string, string][]) => {
	const data = new FormData();
	for (const [name, value] of fields) data.append(name, value);
	return data;
};
const person = (
	name: string,
	values: {
		brings?: MoveThing[];
		own?: string;
		food?: string;
		parts?: string[];
		unconfirmed?: string[];
	} = {}
) => ({
	id: name,
	name,
	declined: false,
	parts: values.parts ?? ['out'],
	unconfirmed: values.unconfirmed ?? [],
	brings: values.brings ?? [],
	brings_own: values.own ?? null,
	food: values.food ?? null
});
const ladder = { id: 'i1', name: 'Stege', quantity: null, brought_by: null };
const boxes = { id: 'i2', name: 'Kartong', quantity: 20, brought_by: 'Kim' };

describe('the forms', () => {
	it('sends only the things from the list that were changed', () => {
		const { values, error } = parseBringForm(
			form(
				['thing', 'van'],
				['thing', 'rocket'],
				['had-item', 'a'],
				['had-item', 'b'],
				['item', 'b'],
				['item', 'c'],
				['own', ' En   pirra '],
				['food', 'Vesuvio']
			)
		);
		expect(error).toBeNull();
		expect(values).toEqual({
			things: ['van'],
			own: 'En pirra',
			food: 'Vesuvio',
			take: ['c'],
			leave: ['a']
		});
	});

	it('refuses long texts and personal identity numbers', () => {
		expect(parseBringForm(form(['own', 'x'.repeat(61)])).error).toBe('own');
		expect(parseBringForm(form(['food', '19900101-1234'])).error).toBe('food');
	});

	it('reads what the household asks for', () => {
		const none = { again: false, take: [], leave: [] };
		expect(parseAsksForm(form(['ask', 'drill'], ['question', 'Pizza?'], ['again', 'yes']))).toEqual(
			{
				ok: true,
				values: { ...none, asks: ['drill'], question: null }
			}
		);
		expect(
			parseAsksForm(
				form(
					['food', 'yes'],
					['question', ' Pizza? '],
					['again', 'yes'],
					['had-item', 'a'],
					['item', 'b']
				)
			)
		).toEqual({
			ok: true,
			values: { asks: [], question: 'Pizza?', again: true, take: ['b'], leave: ['a'] }
		});
		expect(parseAsksForm(form(['food', 'yes'], ['question', ' ']))).toEqual({ ok: false });
	});
});

describe('what the friend sees', () => {
	const bring: MoveBring = {
		asks: [],
		said: true,
		things: ['straps', 'car'],
		own: 'Pirra',
		food_question: null,
		food: null,
		items: [{ id: 'i2', name: 'Kartong', quantity: 20, mine: true, taken: true, who: null }]
	};
	it('says all they bring, in the order of the list', () => {
		expect(iBring(bring, 'sv')).toEqual(['bil', 'spännband', 'Pirra', 'Kartong × 20']);
	});
	it('is nothing when nothing is asked', () => {
		expect(hasBring(bring, 'sv')).toBe(true);
		const empty = { ...bring, things: [], own: null, items: [] };
		expect(hasBring(empty, 'sv')).toBe(false);
		expect(hasBring({ ...empty, food_question: 'Pizza?' }, 'sv')).toBe(true);
	});
});

describe('what the members see', () => {
	it('says what nobody brings, and asks again only for what is needed', () => {
		const people = [person('Kim', { brings: ['van'] })];
		expect(lacking(people, [ladder, boxes], ['car', 'van', 'straps'], 'sv')).toEqual({
			missing: ['bil', 'spännband', 'Stege'],
			needed: ['spännband', 'Stege']
		});
		expect(askedFor(['van'], [ladder, boxes], 'sv')).toEqual(['skåpbil', 'Stege', 'Kartong × 20']);
	});
	it('says nothing is missing before anybody comes', () => {
		const waiting = [person('Kim', { unconfirmed: ['out'] })];
		expect(lacking(waiting, [ladder], ['car'], 'sv')).toEqual({ missing: [], needed: [] });
	});

	it('says who brings each thing, what is needed first', () => {
		const people = [
			{ ...person('Kim', { brings: ['van', 'drill'], own: 'Pirra' }), name: 'Kim' },
			person('Lo', { brings: ['van'] })
		];
		const rows = bringRows(people, [boxes, ladder], ['car', 'van', 'straps'], 'sv');
		expect(rows.map(({ thing, who, needed }) => [thing, who.join(), needed])).toEqual([
			['Spännband', '', true],
			['Stege', '', true],
			['Bil', '', false],
			['Skåpbil', 'Kim,Lo', false],
			['Skruvdragare', 'Kim', false],
			['Kartong × 20', 'Kim', false],
			['Pirra', 'Kim', false]
		]);
	});

	it('puts the same order together, of those who come', () => {
		const order = foodOrder([
			person('Bo', { food: 'Hawaii' }),
			person('Kim', { food: 'Vesuvio' }),
			person('Lo', { food: ' vesuvio ' }),
			person('Ale'),
			person('Mo', { food: '' }),
			person('Sam', { food: 'Calzone', unconfirmed: ['out'] })
		]);
		expect(order.lines.map(orderLine)).toEqual(['2 × Vesuvio (Kim, Lo)', '1 × Hawaii (Bo)']);
		expect(order.missing).toEqual(['Ale']);
		expect(order.none).toEqual(['Mo']);
	});
});
