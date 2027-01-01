import { describe, expect, it } from 'vitest';
import { formatPhone, parseContactForm, parseHouseholdSizeForm, parsePhone } from './contact.ts';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

describe('parsePhone', () => {
	it.each([
		['070-123 45 67', '0701234567'],
		['0701234567', '0701234567'],
		['070123-4567', '0701234567'],
		['0701-23 45 67', '0701234567'],
		['+46 70 123 45 67', '+46701234567'],
		['+46 (0)70-123 45 67', '+46701234567'],
		['0046 70 123 45 67', '+46701234567'],
		['0414-123 45', '041412345'],
		['08-123 456 78', '0812345678'],
		['(0414) 123 45', '041412345'],
		['+45 32 12 34 56', '+4532123456']
	])('accepts %s', (typed, stored) => {
		expect(parsePhone(typed)).toEqual({ ok: true, value: stored });
	});

	it.each(['900101-1234', '19900101-1234', '050315-1234', '050315 - 1234', '+19900101-1234'])(
		'refuses the personal identity number %s',
		(typed) => {
			expect(parsePhone(typed).ok).toBe(false);
		}
	);

	it.each(['9001011234', '199001011234', '12345', 'ring mig', '070-12', '000315-1234'])(
		'refuses %s',
		(typed) => {
			expect(parsePhone(typed).ok).toBe(false);
		}
	);

	it('takes an empty field as no number', () => {
		expect(parsePhone('  ')).toEqual({ ok: true, value: null });
	});
});

describe('formatPhone', () => {
	it('groups numbers and leaves those from abroad', () => {
		expect(formatPhone('0701234567')).toBe('070-123 45 67');
		expect(formatPhone('+46701234567')).toBe('+46 70 123 45 67');
		expect(formatPhone('041412345')).toBe('0414-123 45');
		expect(formatPhone('0812345678')).toBe('08-123 456 78');
		expect(formatPhone('0101234567')).toBe('010-123 45 67');
		expect(formatPhone('042123456')).toBe('042-12 34 56');
		expect(formatPhone('+4532123456')).toBe('+4532123456');
	});
});

describe('parseContactForm', () => {
	it('reads the number and the email choice', () => {
		expect(parseContactForm(form({ phone: '070-123 45 67', share_email: 'on' }))).toEqual({
			ok: true,
			value: { phone: '0701234567', share_email: true }
		});
		expect(parseContactForm(form({ phone: '' }))).toEqual({
			ok: true,
			value: { phone: null, share_email: false }
		});
	});
});

describe('parseContactForm with a wrong number', () => {
	it('still reads the email choice', () => {
		expect(parseContactForm(form({ phone: '12', share_email: 'on' }))).toEqual({
			ok: false,
			problem: 'invalid',
			share_email: true
		});
	});
});

describe('parseHouseholdSizeForm', () => {
	it('stores adults only when they differ from the members', () => {
		expect(parseHouseholdSizeForm(form({ adults: '2', children: '1' }), 2)).toEqual({
			ok: true,
			value: { adults: null, children: 1 }
		});
		expect(parseHouseholdSizeForm(form({ adults: '2', children: '' }), 1)).toEqual({
			ok: true,
			value: { adults: 2, children: 0 }
		});
	});

	it('refuses other values', () => {
		const wrong: Record<string, string>[] = [
			{ adults: '0' },
			{ adults: '1.5' },
			{ children: '21' }
		];
		for (const values of wrong) {
			expect(parseHouseholdSizeForm(form(values), 2)).toEqual({
				ok: false,
				wrong: Object.keys(values)
			});
		}
	});
});
