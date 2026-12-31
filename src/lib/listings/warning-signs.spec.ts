import { describe, expect, it } from 'vitest';
import {
	isWarned,
	listedSigns,
	listingSigns,
	openSigns,
	signKey,
	textSigns,
	withAiSigns
} from './warning-signs.ts';

// Made-up ads: this repository is public.
const kinds = (text: string) => textSigns(null, text).map((sign) => sign.kind);

describe('textSigns: money before a viewing', () => {
	it.each([
		'Betala depositionen innan visning så håller jag lägenheten åt dig.',
		'Vi vill ha en månadshyra i förskott före visningen.',
		'Innan du får se lägenheten måste du swisha 3000 kr.',
		'Skicka handpenningen före vi träffas.',
		'En deposition för att boka visning krävs.',
		'Visningsavgift 500 kr.',
		'Please pay the deposit before the viewing.',
		'You need to send the first month’s rent before you see the apartment.',
		'A deposit is required to secure a viewing.'
	])('flags %s', (text) => {
		expect(kinds(text)).toContain('pay_before_viewing');
	});

	it.each([
		'Betala aldrig i förskott.',
		'Betala aldrig något innan visning.',
		'Du behöver inte betala något före visning.',
		'Ingen betalning innan visningen.',
		'Deposition före visning krävs inte.',
		'Varning för bedragare som vill ha betalt före visning.',
		'Never pay a deposit before viewing.',
		'No payment is taken before the viewing.',
		'Do not send money before you see the flat.',
		'Deposition om tre hyror betalas före inflyttning.',
		'Hyran betalas månadsvis i förskott.',
		'Meddela före visningen om du har husdjur.',
		'Inga betalningsanmärkningar. Lämna referenser före visning.',
		'Hyran är 8000 kr, anmäl dig före visningen.'
	])('says nothing of %s', (text) => {
		expect(kinds(text)).toEqual([]);
	});

	it('quotes the words of the ad', () => {
		const [sign] = textSigns(
			null,
			'Ljus tvåa vid torget. Betala depositionen innan visning! Välkommen.'
		);
		expect(sign.quote).toBe('Betala depositionen innan visning!');
	});

	it('cuts a long sentence to the words around the sign', () => {
		const filler = 'och det finns mycket att säga om den fina lägenheten ';
		const [sign] = textSigns(
			null,
			`Lägenheten ${filler.repeat(4)}men betala depositionen innan visning ${filler.repeat(4)}`
		);
		expect(sign.quote).toContain('betala depositionen innan visning');
		expect(sign.quote!.length).toBeLessThan(170);
		expect(sign.quote!.startsWith('…')).toBe(true);
	});
});

describe('textSigns: the landlord is away', () => {
	it.each([
		'Jag befinner mig utomlands just nu.',
		'Vi bor utomlands och sköter allt på distans.',
		'Jag är för närvarande inte i Sverige.',
		'Jag kan tyvärr inte visa lägenheten.',
		'I am currently working abroad.',
		'We are out of the country.',
		'I cannot show you the apartment in person.',
		'Unable to meet, but the flat is lovely.',
		'Ingen visning erbjuds.',
		'Jag bor för närvarande utomlands och lägenheten står tom.',
		'Eftersom jag är utomlands kan vi inte ses.'
	])('flags %s', (text) => {
		expect(kinds(text)).toContain('landlord_abroad');
	});

	it.each([
		'Vi ska jobba utomlands i ett år och hyr därför ut.',
		'Jag flyttar utomlands i höst.',
		'Jag är lärare och ska arbeta utomlands.',
		'I will be working abroad next year.',
		'Vi kan inte visa lägenheten förrän på lördag.',
		'Nära till utlandsflyg.',
		'Watch out for people who say they are abroad.',
		'Lägenheten hyrs ut eftersom jag arbetar utomlands.',
		'Jag hyr ut under två månader då jag befinner mig utomlands.',
		'Vi hyr ut lägenheten medan vi är utomlands en period.',
		'Please take good care of the apartment while I am abroad.',
		'Jag kan tyvärr inte visa några bilder ännu.',
		'I cannot show you any photos yet.'
	])('says nothing of %s', (text) => {
		expect(kinds(text)).toEqual([]);
	});
});

describe('textSigns: keys by post', () => {
	it.each([
		'Nycklarna skickas till dig med post.',
		'Vi postar nyckeln när pengarna kommit.',
		'The keys will be sent to you by courier.',
		'I will mail you the keys.',
		'You get the keys via DHL.'
	])('flags %s', (text) => {
		expect(kinds(text)).toContain('keys_by_post');
	});

	it.each([
		'Nycklar hämtas på kontoret.',
		'Nyckelkoden skickas via sms.',
		'Vi skickar aldrig nycklar med post.',
		'The key code is sent by e-mail.',
		'Key features: balcony. Apply by e-mail.'
	])('says nothing of %s', (text) => {
		expect(kinds(text)).toEqual([]);
	});
});

describe('textSigns: how to pay', () => {
	it.each([
		'Depositionen betalas via Western Union.',
		'Betalning kan ske med bitcoin.',
		'We accept crypto.',
		'Please pay with gift cards.',
		'Betala med presentkort.'
	])('flags %s', (text) => {
		expect(kinds(text)).toContain('unsafe_payment');
	});

	it.each([
		'Vi bjuder på ett presentkort på 500 kr när du flyttar in.',
		'Betala aldrig via Western Union.',
		'We never ask for gift cards.'
	])('says nothing of %s', (text) => {
		expect(kinds(text)).toEqual([]);
	});
});

describe('textSigns: the title', () => {
	it('is read too, once when it is the text’s own first line', () => {
		const line = 'Betala före visning';
		expect(textSigns(line, `${line}\nTvå rum.`)).toHaveLength(1);
		expect(textSigns(line, 'Två rum.')).toHaveLength(1);
		expect(textSigns(null, null)).toEqual([]);
	});
});

describe('signKey', () => {
	it('is the same however the ad is spaced or punctuated, and new for new words', () => {
		const key = signKey('keys_by_post', 'Nycklarna skickas, med post!');
		expect(signKey('keys_by_post', 'nycklarna skickas med post')).toBe(key);
		expect(signKey('keys_by_post', 'Nycklarna skickas med bud')).not.toBe(key);
	});

	it('never holds a personal identity number', () => {
		expect(signKey('landlord_abroad', 'Jag bor utomlands, 850101-1234')).not.toContain('850101');
	});
});

describe('listingSigns', () => {
	const home = {
		title: null,
		description: 'Betala depositionen innan visning.',
		sources: ['facebook'],
		lowRent: 4000
	};

	it('gives the text’s signs and the low rent', () => {
		expect(listingSigns(home).map((sign) => sign.key)).toEqual([
			'pay_before_viewing:betala depositionen innan visning',
			'low_rent:4000'
		]);
	});

	it.each(['simrishamns_bostader', 'mkb_fastighets_ab', 'boio', 'some_vacancy_page'])(
		'flags nothing of a home from %s, whatever else it is from',
		(source) => {
			expect(listingSigns({ ...home, sources: [source] })).toEqual([]);
			expect(listingSigns({ ...home, sources: ['qasa', source] })).toEqual([]);
		}
	);

	it('leaves out what was looked into, and keeps a flag by hand', () => {
		const signs = listingSigns(home);
		const dismissed = signs.map((sign) => ({ sign: sign.key }));
		expect(openSigns(signs, dismissed)).toEqual([]);
		expect(isWarned(signs, dismissed)).toBe(false);
		expect(isWarned(signs, [...dismissed, { sign: null }])).toBe(true);
		// A new rent is a new sign.
		expect(openSigns(listingSigns({ ...home, lowRent: 3500 }), dismissed)).toHaveLength(1);
	});
});

describe('listedSigns', () => {
	const signs = [
		{ kind: 'keys_by_post' as const, key: 'keys', quote: 'Nyckeln skickar jag.' },
		{ kind: 'contact_only' as const, key: 'contact_only', quote: null }
	];
	const states = (...checked: string[]) =>
		listedSigns(
			signs,
			checked.map((sign) => ({ sign }))
		).map((sign) => `${sign.key}:${sign.state}`);

	it('lists what is open, in the signs’ own order', () => {
		expect(states()).toEqual(['keys:open', 'contact_only:open']);
	});

	it('keeps what the ad leaves out in sight once the sign beside it is looked into', () => {
		expect(states('keys')).toEqual(['keys:checked', 'contact_only:alone']);
		expect(states('keys', 'contact_only')).toEqual(['keys:checked', 'contact_only:checked']);
	});

	it('shows nothing of what the ad leaves out when nothing was ever beside it', () => {
		expect(listedSigns([signs[1]], [])).toEqual([]);
		expect(listedSigns([signs[1]], [{ sign: null }])).toEqual([]);
	});
});

describe('signs from the AI (issue #21)', () => {
	// A made-up ad that asks for money first in words no rule knows.
	const home = {
		title: 'Tvåa vid torget',
		description: 'Sätt över 5000 kr så håller jag lägenheten åt dig.',
		sources: ['facebook']
	};
	const paid = { kind: 'pay_before_viewing' as const, quote: 'Sätt över 5000 kr' };
	const unseen = { kind: 'no_viewing' as const, quote: null };

	it('adds what no rule finds, with its quote', () => {
		expect(listingSigns(home)).toEqual([]);
		expect(listingSigns({ ...home, ai: [paid] })).toEqual([
			{ ...paid, key: 'pay_before_viewing:sätt över 5000 kr', byAi: true }
		]);
	});

	it('leaves a sign to the rule that also found it', () => {
		const description = 'Betala deposition före visning. Sätt över 5000 kr.';
		const signs = listingSigns({ ...home, description, ai: [paid] });
		expect(signs).toHaveLength(1);
		expect(signs[0].quote).toBe('Betala deposition före visning.');
	});

	it('drops a quote the ad does not have, and signs on a landlord home', () => {
		expect(listingSigns({ ...home, description: 'Ljus tvåa.', ai: [paid] })).toEqual([]);
		expect(listingSigns({ ...home, sources: ['qasa', 'boio'], ai: [paid] })).toEqual([]);
	});

	it('takes no landlord away from words that only say why the home is let', () => {
		const abroad = (description: string, quote: string) =>
			listingSigns({ ...home, description, ai: [{ kind: 'landlord_abroad', quote }] });
		expect(abroad('Uthyres medan vi är utomlands en period.', 'vi är utomlands en period')).toEqual(
			[]
		);
		expect(abroad('Take care of it while I am abroad.', 'I am abroad')).toEqual([]);
		// Other words are the AI's to judge, and so is an ad that says both.
		expect(abroad('Jag sitter i Dubai och kommer aldrig hem.', 'Jag sitter i Dubai')).toHaveLength(
			1
		);
		const both = 'Uthyres medan vi är utomlands. Vi är utomlands och skickar allt.';
		expect(abroad(both, 'är utomlands')).toHaveLength(1);
	});

	it('adds to signs already worked out, with the rent kept last', () => {
		const signs = listingSigns({ ...home, lowRent: 3000 });
		expect(
			withAiSigns(signs, [paid], home.title, home.description).map((sign) => sign.kind)
		).toEqual(['pay_before_viewing', 'low_rent']);
		expect(withAiSigns(signs, [], home.title, home.description)).toBe(signs);
	});

	it('shows what is missing only while another sign is open', () => {
		expect(openSigns(listingSigns({ ...home, ai: [unseen] }), [])).toEqual([]);
		expect(isWarned(listingSigns({ ...home, ai: [unseen] }), [])).toBe(false);
		const signs = listingSigns({ ...home, ai: [paid, unseen] });
		expect(openSigns(signs, []).map((sign) => sign.kind)).toEqual([
			'pay_before_viewing',
			'no_viewing'
		]);
		expect(openSigns(signs, [{ sign: signs[0].key }])).toEqual([]);
		expect(openSigns(listingSigns({ ...home, ai: [unseen], lowRent: 3000 }), [])).toHaveLength(2);
	});
});
