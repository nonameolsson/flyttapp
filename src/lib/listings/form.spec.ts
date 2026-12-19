import { describe, expect, it } from 'vitest';
import { parseListingForm, sourceForUrl } from './form.ts';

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

describe('parseListingForm', () => {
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
			errors: { address: true }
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
				url: true,
				type: true,
				rent_sek: true,
				build_year: true,
				available_from: true
			}
		});
	});
});
