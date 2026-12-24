import { describe, expect, it } from 'vitest';
import {
	checkedForSigns,
	flagsBesideSigns,
	quoteInText,
	signsInText,
	withoutLoneSigns,
	type AiSign
} from './ai-signs.ts';

// A made-up ad that asks for money first in words no rule would know.
const title = 'Tvåa vid torget';
const text = `Jag jobbar till sjöss hela våren.
Sätt över 5000 kr så håller jag lägenheten åt dig, sen bestämmer vi när du kan titta.`;

describe('checkedForSigns', () => {
	it('checks what members entered or pasted, and Qasa', () => {
		expect(checkedForSigns(['manual'])).toBe(true);
		expect(checkedForSigns(['facebook', 'qasa'])).toBe(true);
		expect(checkedForSigns([])).toBe(true);
	});

	it('leaves out a home that a landlord or Boio is a source of', () => {
		expect(checkedForSigns(['simrishamns_bostader'])).toBe(false);
		expect(checkedForSigns(['qasa', 'boio'])).toBe(false);
	});
});

describe('quoteInText', () => {
	it('matches the words, whatever the case, punctuation and line breaks', () => {
		expect(quoteInText('sätt över 5000 kr, så håller jag', title, text)).toBe(true);
		expect(quoteInText('till sjöss hela våren. Sätt över', title, text)).toBe(true);
	});

	it('refuses words that are not there, parts of words and lone letters', () => {
		expect(quoteInText('betala i förskott', title, text)).toBe(false);
		expect(quoteInText('ätt över 5000', title, text)).toBe(false);
		expect(quoteInText('kr', title, text)).toBe(false);
		expect(quoteInText('', title, text)).toBe(false);
	});

	it('never joins the title and the text', () => {
		expect(quoteInText('vid torget Jag jobbar', title, text)).toBe(false);
	});
});

describe('signsInText', () => {
	it('keeps a sign with its quote from the ad', () => {
		const sign: AiSign = { kind: 'pay_before_viewing', quote: 'Sätt över 5000 kr' };
		expect(signsInText([sign], title, text)).toEqual([sign]);
	});

	it('drops a quote that is not in the ad, and a quoted sign without one', () => {
		expect(
			signsInText(
				[
					{ kind: 'keys_by_post', quote: 'nycklarna skickas med posten' },
					{ kind: 'unsafe_payment', quote: null }
				],
				title,
				text
			)
		).toEqual([]);
	});

	it('keeps one of each kind, and no quote on something missing', () => {
		expect(
			signsInText(
				[
					{ kind: 'no_viewing', quote: 'påhittat' },
					{ kind: 'landlord_abroad', quote: 'till sjöss' },
					{ kind: 'landlord_abroad', quote: 'hela våren' }
				],
				title,
				text
			)
		).toEqual([
			{ kind: 'no_viewing', quote: null },
			{ kind: 'landlord_abroad', quote: 'till sjöss' }
		]);
	});

	it('cuts a long quote at a word, so that it is still in the ad', () => {
		const long = 'ord '.repeat(100).trim();
		const [sign] = signsInText([{ kind: 'keys_by_post', quote: long }], null, long);
		expect(sign.quote!.length).toBeLessThanOrEqual(240);
		expect(quoteInText(sign.quote!, null, long)).toBe(true);
	});

	it('drops a saved sign once the ad no longer says it', () => {
		const saved: AiSign[] = [{ kind: 'pay_before_viewing', quote: 'Sätt över 5000 kr' }];
		expect(signsInText(saved, title, 'Ljus tvåa, visning på söndag.')).toEqual([]);
		expect(signsInText(null, title, text)).toEqual([]);
	});
});

describe('withoutLoneSigns', () => {
	it('keeps what is missing only beside another sign', () => {
		const missing = [{ kind: 'no_viewing' }, { kind: 'contact_only' }];
		expect(withoutLoneSigns(missing)).toEqual([]);
		const withAnother = [...missing, { kind: 'low_rent' }];
		expect(withoutLoneSigns(withAnother)).toEqual(withAnother);
	});
});

describe('flagsBesideSigns', () => {
	const signs = [
		{ kind: 'pay_before_viewing', quote: 'Sätt över 5000 kr så håller jag lägenheten' },
		{ kind: 'no_viewing', quote: null }
	];

	it('leaves out a question that a shown sign already makes', () => {
		const flags = [
			{ quote: null, sign: 'no_viewing' },
			{ quote: 'Sätt över 5000 kr så håller jag lägenheten', sign: null },
			// Its own point, though the words are part of the sign's.
			{ quote: 'håller jag lägenheten', sign: null },
			{ quote: null }
		];
		expect(flagsBesideSigns(flags, signs)).toEqual([flags[2], flags[3]]);
	});

	it('goes by the words for a summary made before points were marked', () => {
		expect(flagsBesideSigns([{ quote: 'Sätt över 5000 kr' }], signs)).toEqual([]);
	});

	it('keeps every question when no sign is shown', () => {
		const flags = [{ quote: null, sign: 'no_viewing' }];
		expect(flagsBesideSigns(flags, [])).toEqual(flags);
	});
});
