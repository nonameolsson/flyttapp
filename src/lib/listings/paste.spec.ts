import { describe, expect, it } from 'vitest';
import { parseListingForm } from './form.ts';
import {
	bookmarkletHref,
	canonicalListingUrl,
	contractAssumed,
	duplicateConfirmed,
	duplicateUrlCandidates,
	formSourceId,
	foundKeyFacts,
	mergePasteValues,
	missingKeyFields,
	pasteFormValues,
	postArea,
	postTitle,
	samePost,
	sharedListing,
	withPendingLink,
	worthReading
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

	it('fills a heading so a pasted post can be saved as it is', () => {
		const values = pasteFormValues(
			'Nice special apartment in Borrby\n4 rok, 95 kvm\nHyra 9 500 kr/mån',
			'https://www.facebook.com/groups/1/posts/2',
			TODAY,
			['Simrishamn', 'Borrby']
		);
		expect(values.title).toBe('Nice special apartment in Borrby');
		expect(values.area).toBe('Borrby');
		expect(values.address).toBe('');
	});

	it('passes the save checks with nothing typed, for posts like those in the groups', () => {
		const posts = [
			'2 ROK\n52 KVM... See more\nSee translation',
			'Nice special apartment in Borrby\n4 rok... See more',
			'Uthyres: trea på Exempelgatan 4, 75 kvm, 8 900 kr/mån. Ledig 1 februari.'
		];
		for (const post of posts) {
			const form = new FormData();
			for (const [key, value] of Object.entries(pasteFormValues(post, null, TODAY))) {
				form.set(key, value);
			}
			expect(parseListingForm(form).ok, post).toBe(true);
		}
	});

	it('fills the street when the post names one', () => {
		const values = pasteFormValues('Tvåa på Storgatan 12B i Simrishamn, 52 kvm', null, TODAY);
		expect(values.address).toBe('Storgatan 12B');
		expect(pasteFormValues('Tvåa på Storgatan, centralt', null, TODAY).address).toBe('Storgatan');
	});

	it('leaves the contract unknown without a Facebook link', () => {
		expect(pasteFormValues('3 rum 80 kvm', null, TODAY).contract_type).toBe('unknown');
	});

	it('leaves the type empty when the text does not say', () => {
		expect(pasteFormValues('3 rum 80 kvm', null, TODAY).type).toBe('');
		expect(pasteFormValues('Lägenhet, 3 rum', null, TODAY).type).toBe('apartment');
	});

	it('keeps only the link of a text that is nothing else', () => {
		const values = pasteFormValues('https://www.facebook.com/share/p/abc/', null, TODAY);
		expect(values.url).toBe('https://www.facebook.com/share/p/abc');
		expect(values.description).toBe('');
	});
});

describe('worthReading', () => {
	it('is false for a link on its own', () => {
		expect(worthReading('https://www.facebook.com/share/p/abc/')).toBe(false);
		expect(worthReading('Trea https://example.com')).toBe(true);
	});
});

describe('contractAssumed', () => {
	it('holds when only the Facebook link says second hand', () => {
		const values = { contract_type: 'second_hand' };
		expect(contractAssumed(values, 'Trea uthyres')).toBe(true);
		expect(contractAssumed(values, 'Trea uthyres i andra hand')).toBe(false);
		expect(contractAssumed(values, 'Andrahandskontrakt')).toBe(false);
		expect(contractAssumed({ contract_type: 'unknown' }, 'Trea')).toBe(false);
	});
});

describe('missingKeyFields and foundKeyFacts', () => {
	it('lists what the form lacks, an unknown contract included', () => {
		const values = { rent_sek: '8500', rooms: ' ', area: 'Borrby', contract_type: 'unknown' };
		expect(missingKeyFields(values)).toEqual([
			'rooms',
			'size_m2',
			'address',
			'type',
			'contract_type',
			'available_from'
		]);
		expect(foundKeyFacts(values, false)).toBe(true);
	});

	it('does not count a contract assumed from the link as found', () => {
		const values = { contract_type: 'second_hand', title: 'Hej' };
		expect(foundKeyFacts(values, true)).toBe(false);
		expect(foundKeyFacts(values, false)).toBe(true);
	});
});

describe('withPendingLink', () => {
	const link = 'https://www.facebook.com/share/p/abc/';

	it('puts the link shared before the text back', () => {
		expect(withPendingLink('Trea uthyres', link)).toBe(
			'Trea uthyres\n\nhttps://www.facebook.com/share/p/abc'
		);
	});

	it('leaves a text with a link of its own, or without a pending one', () => {
		const text = 'Trea, https://example.com/1';
		expect(withPendingLink(text, link)).toBe(text);
		expect(withPendingLink('Trea', '')).toBe('Trea');
		expect(withPendingLink('Trea', 'javascript:alert(1)')).toBe('Trea');
	});
});

describe('mergePasteValues', () => {
	const parsed = {
		title: 'Fin trea i Borrby',
		rent_sek: '8900',
		type: 'house',
		contract_type: 'second_hand',
		area: ''
	};

	it('keeps what the member typed and fills the rest from the text', () => {
		expect(
			mergePasteValues({ title: 'Trean vid torget', rent_sek: '', area: 'Borrby' }, parsed)
		).toEqual({
			title: 'Trean vid torget',
			rent_sek: '8900',
			type: 'house',
			contract_type: 'second_hand',
			area: 'Borrby'
		});
	});

	it('lets the text set a select still at its starting value', () => {
		const merged = mergePasteValues({ type: '', contract_type: 'unknown' }, parsed);
		expect(merged.type).toBe('house');
		expect(merged.contract_type).toBe('second_hand');
		expect(mergePasteValues({ type: 'apartment' }, parsed).type).toBe('apartment');
	});

	it('leaves a field the member emptied empty', () => {
		const merged = mergePasteValues({ title: '', rent_sek: '' }, parsed, [
			'rent_sek',
			'contract_type',
			'not_a_field'
		]);
		expect(merged).toEqual({ ...parsed, rent_sek: '', contract_type: 'unknown' });
	});

	it('is the parsed values when nothing was sent along', () => {
		expect(mergePasteValues({}, parsed)).toEqual(parsed);
	});
});

describe('formSourceId', () => {
	it('names the source by the form token', () => {
		expect(formSourceId('0F8FAD5B-D9CB-469F-A165-70867728950E')).toBe(
			'form:0f8fad5b-d9cb-469f-a165-70867728950e'
		);
	});

	it('is null for anything else', () => {
		expect(formSourceId('')).toBeNull();
		expect(formSourceId('q1')).toBeNull();
		expect(formSourceId('form:0f8fad5b-d9cb-469f-a165-70867728950e')).toBeNull();
	});
});

describe('postTitle', () => {
	it('takes the first line of the post', () => {
		expect(postTitle('2 ROK\n52 KVM\nHyra 7 900 kr')).toBe('2 ROK');
	});

	it("skips links and Facebook's own words", () => {
		expect(
			postTitle('https://www.facebook.com/groups/1/posts/2\nSee more\nTrevlig tvåa nära havet')
		).toBe('Trevlig tvåa nära havet');
		expect(postTitle('Nice special apartment in Borrby 4 rok... See more')).toBe(
			'Nice special apartment in Borrby 4 rok'
		);
	});

	it('cuts a long line at a word', () => {
		const line = `Uthyres ${'mycket '.repeat(20)}fin lägenhet`;
		const title = postTitle(line)!;
		expect(title.length).toBeLessThanOrEqual(90);
		expect(title.endsWith('…')).toBe(true);
		// The cut falls between words: the line goes on with a space after it.
		const kept = title.slice(0, -1);
		expect(line.startsWith(kept)).toBe(true);
		expect(line[kept.length]).toBe(' ');
	});

	it('is null for a post with no words', () => {
		expect(postTitle('https://example.com/a\n123')).toBeNull();
	});
});

describe('postArea', () => {
	it('finds an area the post names, as a word', () => {
		expect(postArea('Fin fyra i Borrby, 4 rok', ['Simrishamn', 'Borrby'])).toBe('Borrby');
		expect(postArea('Lägenhet i SIMRISHAMN', ['Simrishamn'])).toBe('Simrishamn');
	});

	it('never guesses an area the post does not name', () => {
		expect(postArea('Fin trea i Malmö', ['Simrishamn'])).toBeNull();
		expect(postArea('Borrbyvägen 3', ['Borrby'])).toBeNull();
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

describe('samePost', () => {
	const post =
		'Fin tvåa på Påhittade gatan 3, Exempelstad. 55 kvm, hyra 6500 kr/mån, ledig 1 mars.';

	it('knows a corrected or longer text as the same post', () => {
		expect(samePost(post, post.replace('6500', '6800'))).toBe(true);
		expect(samePost(post, `${post} Ring Test Testsson för visning, husdjur är tillåtna.`)).toBe(
			true
		);
	});

	it('tells a post about another home apart', () => {
		expect(samePost(post, 'Trea på Testgatan 9, 70 kvm med balkong, hyra 8000 kr/mån')).toBe(false);
	});

	it('takes texts without telling words as the same', () => {
		expect(samePost(post, 'en ny')).toBe(true);
	});
});
