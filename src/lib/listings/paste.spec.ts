import { describe, expect, it } from 'vitest';
import {
	bookmarkletHref,
	canonicalListingUrl,
	duplicateConfirmed,
	duplicateUrlCandidates,
	pasteFormValues,
	sharedListing
} from './paste.ts';

const TODAY = new Date('2026-12-19T12:00:00Z');

describe('pasteFormValues', () => {
	it('fills the form from a post and marks Facebook links second hand', () => {
		const values = pasteFormValues(
			'2 ROK\n52 KVM\nHyra 7 900 kr\nhttps://www.facebook.com/groups/123/posts/456',
			null,
			TODAY
		);
		expect(values.rooms).toBe('2');
		expect(values.size_m2).toBe('52');
		expect(values.rent_sek).toBe('7900');
		expect(values.url).toBe('https://www.facebook.com/groups/123/posts/456');
		expect(values.contract_type).toBe('second_hand');
	});

	it('prefers the shared link over one in the text', () => {
		const values = pasteFormValues(
			'Fin trea, se https://example.com/bilder',
			'https://www.facebook.com/groups/1/posts/2',
			TODAY
		);
		expect(values.url).toBe('https://www.facebook.com/groups/1/posts/2');
		expect(values.contract_type).toBe('second_hand');
	});

	it('writes the link in its canonical form', () => {
		const values = pasteFormValues(
			'https://m.facebook.com/groups/1/posts/2/?mibextid=z',
			null,
			TODAY
		);
		expect(values.url).toBe('https://www.facebook.com/groups/1/posts/2');
	});

	it('leaves the contract unknown without a Facebook link', () => {
		expect(pasteFormValues('3 rum 80 kvm', null, TODAY).contract_type).toBe('unknown');
	});
});

describe('canonicalListingUrl', () => {
	it('drops tracking, the mobile host and a trailing slash from Facebook links', () => {
		expect(
			canonicalListingUrl('https://m.facebook.com/groups/123/posts/456/?mibextid=abc&rdid=x#c')
		).toBe('https://www.facebook.com/groups/123/posts/456');
	});

	it('keeps the parameters that name the post', () => {
		expect(
			canonicalListingUrl('https://facebook.com/permalink.php?story_fbid=9&id=8&ref=share')
		).toBe('https://www.facebook.com/permalink.php?story_fbid=9&id=8');
	});

	it('leaves other links alone apart from the fragment', () => {
		expect(canonicalListingUrl('https://example.com/a/?b=1#top')).toBe(
			'https://example.com/a/?b=1'
		);
		expect(canonicalListingUrl('not a link')).toBeNull();
	});
});

describe('duplicateUrlCandidates', () => {
	it('covers the link as given, its canonical form and a trailing slash', () => {
		expect(duplicateUrlCandidates('https://www.facebook.com/groups/1/posts/2/?mibextid=z')).toEqual(
			[
				'https://www.facebook.com/groups/1/posts/2/?mibextid=z',
				'https://www.facebook.com/groups/1/posts/2',
				'https://www.facebook.com/groups/1/posts/2/'
			]
		);
		expect(duplicateUrlCandidates('')).toEqual([]);
	});
});

describe('duplicateConfirmed', () => {
	it('holds for the link that was warned about, in any of its forms', () => {
		expect(
			duplicateConfirmed(
				'https://www.facebook.com/groups/1/posts/2',
				'https://m.facebook.com/groups/1/posts/2/?mibextid=z'
			)
		).toBe(true);
	});

	it('does not hold once the link has changed, or without a confirmation', () => {
		expect(
			duplicateConfirmed(
				'https://www.facebook.com/groups/1/posts/2',
				'https://www.facebook.com/groups/1/posts/3'
			)
		).toBe(false);
		expect(duplicateConfirmed('', 'https://www.facebook.com/groups/1/posts/2')).toBe(false);
		expect(duplicateConfirmed('yes', 'https://www.facebook.com/groups/1/posts/2')).toBe(false);
	});
});

describe('sharedListing', () => {
	it('is null when nothing was shared', () => {
		expect(sharedListing(new URLSearchParams())).toBeNull();
		expect(sharedListing(new URLSearchParams('url=javascript:alert(1)'))).toBeNull();
	});

	it('joins title, text and link without repeating them', () => {
		const params = new URLSearchParams({
			title: 'Lägenhet i Borrby',
			text: 'Lägenhet i Borrby\n4 rok',
			url: 'https://www.facebook.com/share/p/abc/'
		});
		expect(sharedListing(params)).toEqual({
			pasted: 'Lägenhet i Borrby\n4 rok\n\nhttps://www.facebook.com/share/p/abc/',
			url: 'https://www.facebook.com/share/p/abc/'
		});
	});

	it('keeps a link that came inside the text', () => {
		const params = new URLSearchParams({ text: 'https://www.facebook.com/share/p/abc/' });
		expect(sharedListing(params)).toEqual({
			pasted: 'https://www.facebook.com/share/p/abc/',
			url: null
		});
	});
});

describe('bookmarkletHref', () => {
	it('opens the entry form on the given origin', () => {
		const href = bookmarkletHref('https://flyttapp.example');
		expect(href.startsWith('javascript:')).toBe(true);
		expect(href).toContain('"https://flyttapp.example/listings/new"');
	});
});
