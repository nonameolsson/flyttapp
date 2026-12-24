// Signs of a rental scam that the AI finds in an ad (issue #21; spec 7.9):
// what the fixed rules look for, asked for in other words than they know. They
// come with the listing summary's call (summary.ts) and are saved beside it;
// this file holds the question, the answer's checks and what is shown.
//
// A sign is a suspicion about a real person, so none is shown that the ad's own
// words do not carry: a quote must be in the text.
import { z } from 'zod';

/** Signs that rest on words in the ad. The fixed rules use the same names. */
export const QUOTED_SIGNS = [
	'pay_before_viewing',
	'landlord_abroad',
	'keys_by_post',
	'unsafe_payment'
] as const;
/** Signs that rest on something the ad leaves out, so they have no quote. */
export const MISSING_SIGNS = ['no_viewing', 'contact_only'] as const;
export const AI_SIGNS = [...QUOTED_SIGNS, ...MISSING_SIGNS] as const;

export type AiSignKind = (typeof AI_SIGNS)[number];

/** A sign as it is saved (`listing_summary.warning_signs`). */
export type AiSign = { kind: AiSignKind; quote: string | null };

/** Longest quote kept, in characters. */
const MAX_QUOTE_CHARS = 240;
/** A shorter quote, a lone letter or number, says nothing about where it came from. */
const MIN_QUOTE_LETTERS = 4;

/**
 * The listing sources whose homes are checked: what a member entered or pasted,
 * and Qasa, where anyone can let. A landlord from the catalog or Boio among a
 * home's sources means it is not. `pending_listing_summaries()` repeats this:
 * change both together.
 */
export const CHECKED_SOURCES: readonly string[] = ['manual', 'facebook', 'qasa'];

/** Whether a home with these sources is checked for signs at all. */
export function checkedForSigns(sources: string[]): boolean {
	return sources.every((source) => CHECKED_SOURCES.includes(source));
}

export const signsSchema = z.array(
	z.object({ kind: z.enum(AI_SIGNS), quote: z.string().nullable() })
);

export const SIGN_INSTRUCTIONS = `- warning_signs: signs of a rental scam that this listing itself shows, in any wording or language. Only these, each at most once:
  - pay_before_viewing: asks for money (deposit, rent, "handpenning", a booking or reservation fee) before the home has been seen or a contract signed.
  - landlord_abroad: whoever lets it says outright that they are abroad or away now, or that they cannot meet or show the home. Being abroad given as the reason for letting or for how long ("while I am abroad", "eftersom jag arbetar utomlands") is not a sign, and neither is a plan to move or not being able to show pictures.
  - keys_by_post: the keys or the contract are sent by post or courier instead of being handed over in person.
  - unsafe_payment: asks for payment by a money transfer service such as Western Union, in cryptocurrency, with gift cards or to an account abroad.
  - no_viewing: the listing neither offers nor mentions any way to see the home before deciding.
  - contact_only: the listing asks to be contacted only by email or a chat or message app, with no phone number and no meeting.
  quote is the exact words from the listing that show the sign, copied letter for letter (at most 20 words). For no_viewing and contact_only quote is null. A warning or advice against something ("betala aldrig i förskott", "jag tar ingen deposition före visning") is not a sign, and neither is an ordinary deposit paid when the contract is signed or after a viewing. A low rent is not a sign here. Leave the list empty when in doubt: these are accusations against a real person.`;

/** Words only: case, punctuation and line breaks do not tell two quotes apart. */
function words(text: string): string {
	return ` ${text
		.normalize('NFKC')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean)
		.join(' ')} `;
}

/** Whether the quote's words stand in the ad's title or text, in that order. */
export function quoteInText(quote: string, title: string | null, description: string | null) {
	const wanted = words(quote);
	if (wanted.trim().length < MIN_QUOTE_LETTERS) return false;
	// Apart, so that a quote never runs from the title into the text.
	return [title, description].some((text) => text !== null && words(text).includes(wanted));
}

/** Cut at a word, without an ellipsis, so that what is left is still in the ad. */
function clipQuote(quote: string): string {
	const clean = quote.replace(/\s+/g, ' ').trim();
	if (clean.length <= MAX_QUOTE_CHARS) return clean;
	const cut = clean.slice(0, MAX_QUOTE_CHARS);
	return cut.slice(0, cut.lastIndexOf(' ')).trim() || cut;
}

/**
 * The signs that stand: one of each kind, a quoted one only with its quote in
 * the ad, a missing one without any. Used on the model's answer before it is
 * saved, and on what is saved before it is shown, so a changed ad never keeps
 * an old warning.
 */
export function signsInText(
	signs: AiSign[] | null | undefined,
	title: string | null,
	description: string | null
): AiSign[] {
	const found = new Map<AiSignKind, AiSign>();
	for (const { kind, quote } of signs ?? []) {
		if (found.has(kind) || !AI_SIGNS.includes(kind)) continue;
		if ((MISSING_SIGNS as readonly string[]).includes(kind)) {
			found.set(kind, { kind, quote: null });
			continue;
		}
		const short = quote ? clipQuote(quote) : '';
		if (short && quoteInText(short, title, description)) found.set(kind, { kind, quote: short });
	}
	return [...found.values()];
}

/**
 * Something the ad leaves out means little on its own: nearly every short post
 * does. Those signs are kept only beside another sign. Applied to all of a
 * home's signs, the rules' included, after what members have dismissed.
 */
export function withoutLoneSigns<T extends { kind: string }>(signs: T[]): T[] {
	const missing = MISSING_SIGNS as readonly string[];
	return signs.some((sign) => !missing.includes(sign.kind))
		? signs
		: signs.filter((sign) => !missing.includes(sign.kind));
}

/**
 * The summary's questions that the shown signs do not already make, so that one
 * point is not said in two places: one the model marked as being about a shown
 * sign, or one resting on a sign's very words. A summary made before points
 * were marked has no mark at all: there, a quote inside the other is enough.
 * A marked point is not judged that way, since a short quote of its own can sit
 * inside a sign's long one.
 */
export function flagsBesideSigns<F extends { quote: string | null; sign?: string | null }>(
	flags: F[],
	signs: { kind: string; quote: string | null }[]
): F[] {
	const kinds = new Set(signs.map((sign) => sign.kind));
	const quotes = signs.flatMap((sign) => (sign.quote ? [words(sign.quote)] : []));
	return flags.filter((flag) => {
		if (flag.sign && kinds.has(flag.sign)) return false;
		if (!flag.quote) return true;
		const quote = words(flag.quote);
		return !quotes.some(
			(sign) =>
				sign === quote ||
				(flag.sign === undefined && (sign.includes(quote) || quote.includes(sign)))
		);
	});
}
