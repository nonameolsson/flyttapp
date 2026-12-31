import { describe, expect, it } from 'vitest';
import { listingFormValues, parseListingForm, parsePosition, sourceForUrl } from './form.ts';

function listingForm(overrides: Record<string, string> = {}): FormData {
	const fields: Record<string, string> = {
		url: '',
		title: '',
		address: 'Exempelgatan 1',
		area: 'Simrishamn',
		type: 'apartment',
		contract_type: 'second_hand',
		rent_sek: '9 200',
		utilities_sek: '',
		rooms: '2,5',
		size_m2: '68',
		balcony: 'yes',
		garden: 'no',
		furnished: '',
		build_year: '1975',
		renovation_year: '',
		available_from: '2027-02-01',
		available_to: '',
		closes_at: '',
		description: 'Påhittad annons.',
		...overrides
	};
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) form.set(key, value);
	return form;
}

describe('sourceForUrl', () => {
	it('marks Facebook links as Facebook', () => {
		expect(sourceForUrl('https://www.facebook.com/groups/x/posts/1')).toBe('facebook');
		expect(sourceForUrl('https://m.facebook.com/marketplace/item/1')).toBe('facebook');
		expect(sourceForUrl('https://fb.me/abc')).toBe('facebook');
		expect(sourceForUrl('https://notfacebook.com/x')).toBe('manual');
		expect(sourceForUrl(null)).toBe('manual');
	});
});

describe('parsePosition', () => {
	it('reads a position to about a metre', () => {
		expect(parsePosition(listingForm({ lat: '55.5571234567', lng: '-14.35' }))).toEqual({
			lat: 55.55712,
			lng: -14.35
		});
	});

	it('is null without both coordinates, or when one is not real', () => {
		for (const position of [
			{},
			{ lat: '55.5' },
			{ lat: '55.5', lng: '' },
			{ lat: '91', lng: '14' },
			{ lat: '55', lng: '181' },
			{ lat: 'NaN', lng: '14' },
			{ lat: '1e1', lng: '14' }
		] as Record<string, string>[]) {
			expect(parsePosition(listingForm(position))).toBeNull();
		}
	});
});

describe('parseListingForm', () => {
	it('saves the position only when the form has one', () => {
		const at = parseListingForm(listingForm({ lat: '55.5', lng: '14.3' }));
		expect(at.ok && at.value.listing).toMatchObject({ lat: 55.5, lng: 14.3 });
		const without = parseListingForm(listingForm());
		expect(without.ok && 'lat' in without.value.listing).toBe(false);
	});

	it('reads a valid form', () => {
		const result = parseListingForm(listingForm());
		expect(result).toEqual({
			ok: true,
			value: {
				source: 'manual',
				url: null,
				listing: {
					title: null,
					address: 'Exempelgatan 1',
					area: 'Simrishamn',
					type: 'apartment',
					rooms: 2.5,
					size_m2: 68,
					rent_sek: 9200,
					utilities_sek: null,
					balcony: true,
					garden: false,
					build_year: 1975,
					renovation_year: null,
					available_from: '2027-02-01',
					available_to: null,
					closes_at: null,
					contract_type: 'second_hand',
					furnished: null,
					description: 'Påhittad annons.'
				}
			}
		});
	});

	it('uses the Facebook source for a Facebook link', () => {
		const result = parseListingForm(
			listingForm({ url: 'https://www.facebook.com/groups/x/posts/1' })
		);
		expect(result.ok && result.value).toMatchObject({
			source: 'facebook',
			url: 'https://www.facebook.com/groups/x/posts/1'
		});
	});

	it('needs an address or a title', () => {
		expect(parseListingForm(listingForm({ address: '' }))).toEqual({
			ok: false,
			errors: { address: { reason: 'required' }, title: { reason: 'required' } }
		});
		expect(parseListingForm(listingForm({ address: '', title: 'Trea vid havet' })).ok).toBe(true);
	});

	it('rejects bad values', () => {
		const result = parseListingForm(
			listingForm({
				url: 'javascript:alert(1)',
				type: 'castle',
				rent_sek: 'cheap',
				build_year: '99',
				available_from: '2027-13-01'
			})
		);
		expect(result).toEqual({
			ok: false,
			errors: {
				url: { reason: 'url' },
				type: { reason: 'choice' },
				rent_sek: { reason: 'number', decimals: false },
				build_year: { reason: 'range', min: 1000, max: 2200 },
				available_from: { reason: 'date' }
			}
		});
	});

	it('says why a field was not accepted', () => {
		const result = parseListingForm(
			listingForm({ rooms: 'två', size_m2: '20000', address: 'a'.repeat(301) })
		);
		expect(result).toEqual({
			ok: false,
			errors: {
				rooms: { reason: 'number', decimals: true },
				size_m2: { reason: 'range', min: 0, max: 10000 },
				address: { reason: 'too_long', max: 300 }
			}
		});
	});

	it('stores a type left as unknown as other', () => {
		const form = new FormData();
		form.set('title', 'Trea');
		form.set('type', '');
		form.set('contract_type', 'unknown');
		const parsed = parseListingForm(form);
		expect(parsed.ok && parsed.value.listing.type).toBe('other');
	});

	it('refuses a last day before the first, and says so at the last', () => {
		const dates = (available_from: string, available_to: string) =>
			parseListingForm(listingForm({ available_from, available_to }));
		expect(dates('2027-02-01', '2027-01-31')).toEqual({
			ok: false,
			errors: { available_to: { reason: 'before_start' } }
		});
		expect(dates('2027-02-01', '2027-02-01').ok).toBe(true);
		expect(dates('', '2027-01-31').ok).toBe(true);
	});

	it('accepts figures typed with their unit', () => {
		for (const [rent, expected] of [
			['8 500 kr', 8500],
			['8500:-', 8500],
			['9 000 kr/mån', 9000],
			['9000 SEK', 9000]
		] as const) {
			const result = parseListingForm(listingForm({ rent_sek: rent, size_m2: '52 kvm' }));
			expect(result.ok && result.value.listing.rent_sek, rent).toBe(expected);
			expect(result.ok && result.value.listing.size_m2).toBe(52);
		}
	});
});

describe('a link without https://', () => {
	it.each([
		['www.example.com/hem?id=1', 'https://www.example.com/hem?id=1'],
		['example.se', 'https://example.se']
	])('reads %j as a web address', (typed, url) => {
		const parsed = parseListingForm(listingForm({ url: typed, address: 'Storgatan 1' }));
		expect(parsed.ok && parsed.value.url).toBe(url);
	});

	it.each(['abc', 'ring mig', 'javascript:alert(1)'])('refuses %j', (typed) => {
		const parsed = parseListingForm(listingForm({ url: typed, address: 'Storgatan 1' }));
		expect(parsed).toMatchObject({ ok: false, errors: { url: { reason: 'url' } } });
	});
});

describe('listingFormValues', () => {
	it.each(['sv', 'en'])('gives back the same home when nothing is changed (%s)', (locale) => {
		const parsed = parseListingForm(
			listingForm({
				url: 'https://example.com/hem',
				rent_sek: '12 500',
				size_m2: '1068,5',
				utilities_sek: '0',
				available_from: '2027-02-01',
				description: 'Ljus trea.\nNära havet.'
			})
		);
		if (!parsed.ok) throw new Error('the example is not valid');
		const values = listingFormValues(parsed.value.listing, parsed.value.url, locale);
		expect(values.balcony).toBe('yes');
		expect(values.garden).toBe('no');
		expect(values.furnished).toBe('');
		expect(parseListingForm(listingForm(values))).toEqual(parsed);
	});
});
