import { describe, expect, it } from 'vitest';
import { decimalNumber, isBlank, wholeNumber } from './typed-number.ts';

describe('wholeNumber', () => {
	it.each([
		'35000',
		'35 000',
		'35\u00a0000',
		'35\u202f000',
		'35.000',
		'35,000',
		'35 000 kr',
		'35000kr',
		'35000:-',
		'35 000,-',
		'35 000 kr/mån',
		'35 000 SEK/month',
		' 35 000 kronor '
	])('reads %j as 35000 kronor', (typed) => {
		expect(wholeNumber(typed, 'money')).toBe(35000);
	});

	it('reads several groups of thousands', () => {
		expect(wholeNumber('1.250.000', 'money')).toBe(1_250_000);
	});

	it.each([
		'',
		'kr',
		'35 000,50',
		'35.00',
		'3500.000',
		'1.250,000',
		'-5',
		'11 tkr',
		'10 km',
		'7-9000'
	])('does not guess at %j', (typed) => {
		expect(wholeNumber(typed, 'money')).toBeNull();
	});

	it('takes only the unit of its field', () => {
		expect(wholeNumber('10%', 'percent')).toBe(10);
		expect(wholeNumber('10 procent', 'percent')).toBe(10);
		expect(wholeNumber('2 rum', 'rooms')).toBe(2);
		expect(wholeNumber('2 km', 'rooms')).toBeNull();
		expect(wholeNumber('10%')).toBeNull();
	});

	it('does not read a decimal as thousands where there are no kronor', () => {
		expect(wholeNumber('1,5', 'rooms')).toBeNull();
		expect(wholeNumber('1.500', 'rooms')).toBeNull();
	});
});

describe('decimalNumber', () => {
	it('reads a comma or a dot, and the unit', () => {
		expect(decimalNumber('7,5', 'km')).toBe(7.5);
		expect(decimalNumber('7.5 km', 'km')).toBe(7.5);
		expect(decimalNumber('10 km', 'km')).toBe(10);
	});

	it('refuses what is not one number', () => {
		expect(decimalNumber('', 'km')).toBeNull();
		expect(decimalNumber('5-10 km', 'km')).toBeNull();
		expect(decimalNumber('1,2,3', 'km')).toBeNull();
	});
});

it('knows a blank field', () => {
	expect(isBlank(' \u00a0')).toBe(true);
	expect(isBlank('kr')).toBe(false);
});
