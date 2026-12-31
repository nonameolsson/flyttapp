/**
 * Signs of a rental scam (spec 7.9): what a home's title and text ask for, each
 * with the words that caused it, by fixed rules and by what the AI found in the
 * same text (`ai-signs.ts`), and the rent comparison's "unusually low". Worked
 * out when a page is loaded, and an AI sign stands only while its words are
 * still in the ad, so a changed ad never keeps an old warning; what members
 * decide (a flag of their own, a sign they have looked into) is in `scam_flag`.
 *
 * A sign is not a verdict: the app says "warning sign", never that a home is a
 * scam. The rules err towards silence: advice ("never pay in advance"), a
 * negation, a plan ("I will be working abroad") or being abroad given as the
 * reason for letting ("while I am abroad") is no sign.
 */
import {
	checkedForSigns,
	quoteInText,
	signsInText,
	withoutLoneSigns,
	type AiSign,
	type AiSignKind
} from '#lib/listings/ai-signs.ts';
import { withoutIdentityNumbers } from '#lib/listings/reply.ts';

export type TextSignKind =
	'pay_before_viewing' | 'landlord_abroad' | 'keys_by_post' | 'unsafe_payment';
/** The AI also names what an ad leaves out: `no_viewing` and `contact_only`. */
export type SignKind = TextSignKind | AiSignKind | 'low_rent';

export type WarningSign = {
	kind: SignKind;
	/** Names this sign in a dismissal: the same words give the same key. */
	key: string;
	/** The words of the ad that caused it; the rent and what is missing have none. */
	quote: string | null;
	/** Found by the AI and by no rule, which the page says. */
	byAi?: boolean;
};

/** A row of `scam_flag`: a flag by hand has no sign, a dismissal has no reason. */
export type ScamRow = { sign: string | null };

/** Longer sentences are cut to the words around the sign. */
const MAX_QUOTE = 160;
/** A dismissal's key (`scam_flag.sign`) is at most 300 characters. */
const MAX_KEY_QUOTE = 200;
/** More than this many signs says nothing new. */
const MAX_SIGNS = 8;

// `\b` does not know å, ä and ö, so words are bounded by "not a letter".
const START = String.raw`(?<![\p{L}\p{N}])`;
const END = String.raw`(?![\p{L}\p{N}])`;
const words = (pattern: string) => new RegExp(`${START}(?:${pattern})`, 'u');

/** Money changing hands. Not rent alone, which every ad names. */
const PAY = words(
	String.raw`betala(?!ningsanmärk)\p{L}*|betalning(?!sanmärk)\p{L}*|deposition\p{L}*|deposit\p{L}*|handpenning\p{L}*|förskott\p{L}*|månadshyr\p{L}+|swisha\p{L}*|pengar\p{L}*|pay(?:ment|s|ing)?${END}|money${END}|month['’]?s rent|(?:send|transfer|wire|skicka|överför)\p{L}*[^.]{0,30}?(?:hyran|rent${END})`
);

const HOME_EN = 'apartment|flat|house|room|home|property|place|it';
/** Before anyone has seen the home. "Before moving in" is how deposits are paid. */
const BEFORE_VIEWING = words(
	[
		String.raw`(?:innan|före|inför)\s+(?:en\s+|någon\s+)?visning\p{L}*`,
		String.raw`(?:innan|före)\s+(?:du|ni)\s+(?:har\s+|får\s+|kan\s+)?(?:se${END}|ser${END}|sett${END}|titta\p{L}*)`,
		String.raw`(?:innan|före)\s+vi\s+(?:har\s+)?(?:träffa(?:s|ts)|setts|ses)`,
		String.raw`(?:before|prior to)\s+(?:(?:the|a|any)\s+)?viewing`,
		String.raw`(?:before|prior to)\s+(?:you\s+(?:can\s+|have\s+)?)?(?:see(?:n|ing)?|view(?:ed|ing)?)\s+(?:the\s+)?(?:${HOME_EN})${END}`,
		String.raw`(?:before|prior to)\s+(?:we\s+meet|meeting)`
	].join('|')
);

/** Paying to get a viewing at all. */
const PAY_FOR_VIEWING = words(
	[
		String.raw`visningsavgift\p{L}*`,
		String.raw`viewing fee`,
		String.raw`(?:deposition\p{L}*|handpenning\p{L}*|betala\p{L}*)[^.]{0,30}?för att\s+(?:få\s+)?(?:boka\s+)?(?:en\s+)?visning`,
		String.raw`(?:deposit|pay(?:ment)?)${END}[^.]{0,30}?to\s+(?:book|secure|reserve|schedule|arrange|get)\s+(?:a\s+|the\s+)?viewing`
	].join('|')
);

/** The landlord is away now; a plan to move abroad is why many let their home. */
const ABROAD = [
	words(
		String.raw`(?:jag|vi)\s+(?:befinner\s+(?:mig|oss)|är|bor|jobbar|arbetar|vistas)\s+(?:(?!ska${END}|skall${END}|kommer${END})\p{L}+\s+){0,3}(?:utomlands|utanför sverige)`
	),
	words(
		String.raw`(?:jag|vi)\s+(?:befinner\s+(?:mig|oss)|är)\s+(?:(?:just nu|för närvarande|tyvärr)\s+)?(?:inte|ej)\s+i\s+(?:sverige|landet)`
	),
	words(
		String.raw`(?:i am|i['’]m|we are|we['’]re|i live|we live|i work|i reside)\s+(?:(?!will${END}|going${END}|moving${END}|to${END})\p{L}+\s+){0,3}(?:abroad|overseas|out of (?:the )?(?:country|sweden)|not in sweden)`
	)
];

/** "…eftersom jag arbetar utomlands": why the home is let, or for how long. */
const AS_REASON =
	/(?<![\p{L}])(?:eftersom|då|medan|när|under tiden(?: som)?|(?:pga|på grund av|beroende på) att|because|since|as|while|whilst)[\s,]+$/u;

/** Not being able to show pictures or papers says nothing about the home. */
const NOT_PICTURES = String.raw`(?!\s+(?:(?:you|er|dig|upp|några|fler|nya|egna|any|more)\s+){0,2}(?:bild|foto|planritning|ritning|film|video|intyg|photo|picture|floor\s?plan))`;
const LATER = String.raw`(?![^.]{0,40}?${START}(?:förrän|innan|före|until|before|på\s+(?:måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag|helg|vardag|dagtid|kväll))\p{L}*)`;
/** The landlord cannot meet or show the home. */
const UNABLE = [
	words(
		String.raw`(?:kan|kommer)\s+(?:(?:jag|vi)\s+)?(?:tyvärr\s+)?(?:inte|ej)\s+(?:att\s+)?(?:ha möjlighet att\s+|kunna\s+)?(?:visa|träffa(?:s)?|ses|möta|närvara)${END}${NOT_PICTURES}${LATER}`
	),
	words(
		String.raw`(?:cannot|can['’]?t|can not|unable to|not able to)\s+(?:(?:personally|physically)\s+)?(?:meet|show\s+(?:you\s+)?(?:around|(?:the\s+)?(?:${HOME_EN})|you)${END})${NOT_PICTURES}${LATER}`
	),
	words(
		String.raw`(?:ingen|inga)\s+visning\p{L}*\s+(?:är\s+)?(?:möjlig\p{L}*|erbjuds)|(?:hyr\p{L}*(?:\s+ut)?|uthyrning)\s+(?:sker\s+)?utan\s+visning`
	),
	words(
		String.raw`no viewings?\s+(?:is\s+|are\s+)?(?:possible|available|offered)|rent(?:ed)?\s+(?:it\s+)?without\s+(?:a\s+)?viewing`
	)
];

const KEY_SV = String.raw`(?:nyckeln${END}|nyckel${END}|nycklarna${END}|nycklar${END})`;
const SENT_SV = String.raw`(?:skicka\p{L}*|posta\p{L}*|med posten|per post|via post|med post${END}|med bud${END}|med kurir\p{L}*|dhl${END}|fedex${END}|ups${END}|postnord)`;
const KEYS_EN = String.raw`keys?${END}(?!\s+code)`;
const SENT_EN = String.raw`(?:(?:be\s+)?(?:sent|shipped|mailed|couriered)\s+(?:to you\s+)?(?:by|via|through|with)\s+(?:post|mail|courier|dhl|fedex|ups)|(?:by|via|through)\s+(?:post|courier|dhl|fedex|ups|(?<!-)mail)${END}|(?:sent|shipped|mailed|couriered)\s+to you)`;
const KEYS_BY_POST = [
	words(String.raw`${KEY_SV}[^.]{0,40}?${START}${SENT_SV}`),
	words(
		String.raw`(?:skickar|postar|skickas|postas)\s+(?:(?:vi|jag|er|dig|sedan|då)\s+){0,3}${KEY_SV}`
	),
	words(String.raw`${KEYS_EN}[^.]{0,40}?${START}${SENT_EN}`),
	words(
		String.raw`(?:send|mail|ship|post|courier)(?:s|ing)?\s+(?:you\s+)?(?:(?:the|your)\s+)?${KEYS_EN}(?=[^.]{0,30}?${START}(?:to you|by|via|through)${END})|(?:send|mail|ship|courier)(?:s|ing)?\s+you\s+(?:the\s+)?${KEYS_EN}`
	)
];

const UNSAFE_PAYMENT = [
	words(
		String.raw`western union|money\s?gram|bitcoin\p{L}*|kryptovalut\p{L}+|krypto${END}|crypto(?:currency|currencies)?${END}|usdt${END}`
	),
	// A gift card is also a welcome present: only as the way to pay.
	words(
		String.raw`(?:betala\p{L}*|betalning\p{L}*|deposition\p{L}*|deposit\p{L}*|pay(?:ment|s|ing)?)${END}[^.]{0,40}?(?:presentkort\p{L}*|gift\s?cards?)`
	)
];

/** A sentence that warns the reader is advice, whatever else it says. */
const ADVICE = words(String.raw`varning|varnar|se upp|akta (?:dig|er)|beware|watch out|warning`);

const NEGATION = words(
	String.raw`(?:aldrig|inte|ej|ingen|inget|inga|never|not|no|nor|neither|without|don['’]t|doesn['’]t|isn['’]t)${END}`
);
/** "Deposition före visning krävs inte": the negation comes after. */
const NEGATED_AFTER = /^[^,.]{0,30}?(?<![\p{L}])(?:aldrig|inte|ej|never|not)(?![\p{L}])/u;

type Match = { at: number; end: number };

function find(patterns: RegExp[], sentence: string): Match | null {
	for (const pattern of patterns) {
		const found = pattern.exec(sentence);
		if (found) return { at: found.index, end: found.index + found[0].length };
	}
	return null;
}

/** Whether what is asked for is in fact refused or advised against. */
function negated(sentence: string, { at, end }: Match): boolean {
	// "I cannot show it, but pay first" refuses the viewing, not the payment.
	const before = sentence
		.slice(0, end)
		.split(/[;:]| men | but | så | so /)
		.at(-1)!;
	const rest = UNABLE.reduce((text, pattern) => text.replace(pattern, ' '), before);
	return NEGATION.test(rest) || NEGATED_AFTER.test(sentence.slice(Math.max(end, at)));
}

/** Away now and not saying it as the reason for letting, or unable to meet. */
function landlordAbroad(sentence: string): Match | null {
	const away = find(ABROAD, sentence);
	if (away && !AS_REASON.test(sentence.slice(0, away.at))) return away;
	return find(UNABLE, sentence);
}

/** Money and "before the viewing" close to each other, or paying to get one. */
function payBeforeViewing(sentence: string): Match | null {
	const fee = find([PAY_FOR_VIEWING], sentence);
	if (fee) return fee;
	const when = find([BEFORE_VIEWING], sentence);
	const pay = when && find([PAY], sentence);
	if (!when || !pay) return null;
	const at = Math.min(when.at, pay.at);
	const end = Math.max(when.end, pay.end);
	const between = Math.max(when.at, pay.at) - Math.min(when.end, pay.end);
	return between <= 60 ? { at, end } : null;
}

const TEXT_RULES: [TextSignKind, (sentence: string) => Match | null][] = [
	[
		'pay_before_viewing',
		(sentence) => {
			const match = payBeforeViewing(sentence);
			return match && !negated(sentence, match) ? match : null;
		}
	],
	['landlord_abroad', landlordAbroad],
	[
		'keys_by_post',
		(sentence) => {
			const match = find(KEYS_BY_POST, sentence);
			return match && !negated(sentence, match) ? match : null;
		}
	],
	[
		'unsafe_payment',
		(sentence) => {
			const match = find(UNSAFE_PAYMENT, sentence);
			return match && !negated(sentence, match) ? match : null;
		}
	]
];

/** Line breaks and full stops before a capital: "t.ex. en deposition" is one sentence. */
function sentences(text: string): string[] {
	return text
		.split(/[\n\r•]+|(?<=[.!?])\s+(?=[\p{Lu}\p{N}"”(])/u)
		.map((sentence) => sentence.replace(/\s+/g, ' ').trim())
		.filter(Boolean);
}

/** The sentence, or the words around the sign when it is long. */
function quoteOf(sentence: string, { at, end }: Match): string {
	if (sentence.length <= MAX_QUOTE) return sentence;
	let from = Math.max(0, Math.min(at - 40, sentence.length - MAX_QUOTE));
	let to = Math.min(sentence.length, Math.max(from + MAX_QUOTE, end));
	if (from > 0) from = sentence.indexOf(' ', from) + 1 || from;
	if (to < sentence.length) to = Math.max(sentence.lastIndexOf(' ', to), end);
	return `${from > 0 ? '…' : ''}${sentence.slice(from, to).trim()}${to < sentence.length ? '…' : ''}`;
}

/**
 * The key a dismissal is saved under: the kind and the words, without case,
 * punctuation or personal identity numbers (spec 10). An ad that says it in
 * new words gives a new key, so a new sign.
 */
export function signKey(kind: SignKind, quote: string | null): string {
	if (!quote) return kind;
	const plain = withoutIdentityNumbers(quote)
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
		.slice(0, MAX_KEY_QUOTE)
		.trim();
	return `${kind}:${plain}`;
}

/** The signs in the title and text, whatever the source. */
export function textSigns(title: string | null, description: string | null): WarningSign[] {
	const text = description ?? '';
	const head = title?.trim() ?? '';
	// A pasted post's title is often its own first line.
	const all = sentences(head && !text.includes(head) ? `${head}\n${text}` : text);
	const signs: WarningSign[] = [];
	for (const sentence of all) {
		const lower = sentence.toLowerCase();
		if (ADVICE.test(lower)) continue;
		for (const [kind, rule] of TEXT_RULES) {
			const match = rule(lower);
			if (!match) continue;
			const quote = quoteOf(sentence, match);
			const key = signKey(kind, quote);
			if (!signs.some((sign) => sign.key === key)) signs.push({ kind, key, quote });
		}
	}
	return signs.slice(0, MAX_SIGNS);
}

/**
 * The AI is told what the rules hold to: being abroad given as the reason for
 * letting is no sign. Held here too, for the wordings the rules know.
 */
function onlyAReason(quote: string, title: string | null, description: string | null): boolean {
	const holding = sentences(`${title ?? ''}\n${description ?? ''}`)
		.filter((sentence) => quoteInText(quote, sentence, null))
		.map((sentence) => sentence.toLowerCase());
	return (
		holding.length > 0 &&
		holding.every((sentence) => find(ABROAD, sentence) && !landlordAbroad(sentence))
	);
}

/**
 * The signs with what the AI found added: only kinds no sign has yet, and only
 * with their words in the ad (`signsInText()`), and no landlord away where the
 * words only say why the home is let. The rent's sign stays last. The caller
 * has checked that the home is one that is checked.
 */
export function withAiSigns(
	signs: WarningSign[],
	ai: AiSign[] | null | undefined,
	title: string | null,
	description: string | null
): WarningSign[] {
	const added = signsInText(ai, title, description)
		.filter(({ kind }) => !signs.some((sign) => sign.kind === kind))
		.filter(
			({ kind, quote }) =>
				kind !== 'landlord_abroad' || !quote || !onlyAReason(quote, title, description)
		)
		.map(({ kind, quote }) => ({ kind, key: signKey(kind, quote), quote, byAi: true }));
	if (added.length === 0) return signs;
	const rent = signs.filter((sign) => sign.kind === 'low_rent');
	return [...signs.filter((sign) => sign.kind !== 'low_rent'), ...added, ...rent];
}

export type SignedHome = {
	title: string | null;
	description: string | null;
	sources: string[];
	/** The rent, when the comparison calls it unusually low (rent-comparison.ts). */
	lowRent?: number | null;
	/** What the AI found in this text (`listing_summary.warning_signs`). */
	ai?: AiSign[] | null;
};

/**
 * Every sign found for a home, dismissed ones too: none for a home a catalog
 * landlord or Boio is a source of (`checkedForSigns()`), though a member can
 * still flag it. A sign a rule found is not added again from the AI.
 */
export function listingSigns({
	title,
	description,
	sources,
	lowRent = null,
	ai = null
}: SignedHome): WarningSign[] {
	if (!checkedForSigns(sources)) return [];
	const signs = withAiSigns(textSigns(title, description), ai, title, description);
	if (lowRent !== null) signs.push({ kind: 'low_rent', key: `low_rent:${lowRent}`, quote: null });
	return signs;
}

/**
 * The signs nobody has said they looked into. What an ad leaves out stays only
 * while another sign is open.
 */
export function openSigns(signs: WarningSign[], rows: ScamRow[]): WarningSign[] {
	return withoutLoneSigns(signs.filter((sign) => !rows.some((row) => row.sign === sign.key)));
}

/**
 * How a sign stands in the home's row: open, looked into by a member, or what
 * the ad leaves out, standing `alone` since the signs beside it were looked into.
 */
export type ListedSign = WarningSign & { state: 'open' | 'checked' | 'alone' };

/**
 * The signs the row lists, in their own order. A sign that stops counting when
 * another is checked is not dropped unsaid (`alone`); one nothing was ever
 * beside is not shown (`openSigns()`).
 */
export function listedSigns(signs: WarningSign[], rows: ScamRow[]): ListedSign[] {
	const checked = (sign: WarningSign) => rows.some((row) => row.sign === sign.key);
	const open = new Set(openSigns(signs, rows).map((sign) => sign.key));
	const anyChecked = signs.some(checked);
	return signs.flatMap((sign): ListedSign[] => {
		if (checked(sign)) return [{ ...sign, state: 'checked' }];
		if (open.has(sign.key)) return [{ ...sign, state: 'open' }];
		return anyChecked ? [{ ...sign, state: 'alone' }] : [];
	});
}

/** Whether the home carries a label: an open sign, or a flag by hand. */
export function isWarned(signs: WarningSign[], rows: ScamRow[]): boolean {
	return openSigns(signs, rows).length > 0 || rows.some((row) => row.sign === null);
}
