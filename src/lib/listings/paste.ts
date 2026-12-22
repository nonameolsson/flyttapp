import { sourceForUrl, type ListingFormField } from './form.ts';
import { findStreet, parsePastedListing } from './text.ts';

/**
 * Whether there is anything to read: a share is often only a link, which is
 * never opened, so the member is asked for the post's text instead.
 */
export function worthReading(text: string): boolean {
	return /\p{L}{2}/u.test(text.replace(/https?:\/\/\S+/g, ''));
}

/** The longest pasted or shared text read into the form. */
export const PASTE_MAX_LENGTH = 20000;

const yesOrBlank = (value: true | null) => (value ? 'yes' : '');
const numberOrBlank = (value: number | null) => (value === null ? '' : String(value));

function httpUrl(value: string): string | null {
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

const FACEBOOK_HOSTS = /^(?:www\.|m\.|web\.|mbasic\.)?facebook\.com$/;
// The query keys that say which post a Facebook link points to; the rest are tracking.
const FACEBOOK_POST_KEYS = ['story_fbid', 'id', 'multi_permalinks'];

/**
 * One way to write a link, so the same post shared twice reads as the same
 * link: a Facebook link loses its tracking parameters, its mobile host and a
 * trailing slash. Other links only lose their fragment.
 */
export function canonicalListingUrl(value: string): string | null {
	const href = httpUrl(value);
	if (href === null) return null;
	const url = new URL(href);
	url.hash = '';
	if (!FACEBOOK_HOSTS.test(url.hostname.toLowerCase())) return url.href;

	const kept = new URLSearchParams();
	for (const key of FACEBOOK_POST_KEYS) {
		const v = url.searchParams.get(key);
		if (v !== null) kept.set(key, v);
	}
	const path = url.pathname.replace(/\/+$/, '') || '/';
	const query = kept.size > 0 ? `?${kept}` : '';
	return `https://www.facebook.com${path}${query}`;
}

/**
 * The stored links that would mean the same listing as `value`: the link as
 * given, its canonical form, and that with a trailing slash, since links
 * saved before canonical forms existed kept theirs.
 */
export function duplicateUrlCandidates(value: string): string[] {
	const canonical = canonicalListingUrl(value);
	if (canonical === null) return [];
	const candidates = new Set([value.trim(), canonical]);
	if (!canonical.includes('?') && !canonical.endsWith('/')) candidates.add(`${canonical}/`);
	return [...candidates].filter((url) => httpUrl(url) !== null);
}

/**
 * Whether Save anyway was pressed for this link. The confirmation names the
 * link that was warned about, so changing the link afterwards asks again.
 */
export function duplicateConfirmed(confirmed: string, url: string | null): boolean {
	if (confirmed === '' || !url) return false;
	const a = canonicalListingUrl(confirmed);
	return a !== null && a === canonicalListingUrl(url);
}

// Facebook's own words that come along when a post is copied, never the post's.
const FACEBOOK_CHROME =
	/^(?:see (?:more|less|translation|original)|rate this translation|se (?:mer|mindre|översättning|original)|visa (?:mer|översättning)|betygsätt (?:den här )?översättningen|·)$/i;
const TITLE_MAX = 90;

/**
 * A heading from a post's first line of its own: "Fin trea i Borrby". Lines
 * that are only a link, or Facebook's "See more" and the like, are skipped,
 * and a long line is cut at a word.
 */
export function postTitle(text: string): string | null {
	for (const raw of text.split(/\r?\n/)) {
		const line = raw
			.replace(/https?:\/\/\S+/g, '')
			.replace(/(?:\.{3}|…)\s*(?:see more|se mer|visa mer)$/i, '')
			.replace(/\s+/g, ' ')
			.trim();
		if (!/\p{L}/u.test(line) || FACEBOOK_CHROME.test(line)) continue;
		if (line.length <= TITLE_MAX) return line;
		const cut = line.slice(0, TITLE_MAX - 1);
		const atWord = cut.slice(0, cut.lastIndexOf(' ')).trim();
		return `${atWord.length >= TITLE_MAX / 2 ? atWord : cut.trim()}…`;
	}
	return null;
}

/**
 * Which of the household's search areas a post names: the first area name
 * the text mentions as a word. Null when it names none; the area is never
 * guessed, since a post may be from somewhere else.
 */
export function postArea(text: string, areas: string[]): string | null {
	const lower = text.toLowerCase();
	for (const area of areas) {
		const name = area.trim().toLowerCase();
		if (name === '') continue;
		const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		if (new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, 'u').test(lower)) return area.trim();
	}
	return null;
}

/**
 * The manual entry form's values read from a pasted post, such as one from a
 * Facebook group. `url` is the link the post was shared with, when it came
 * separately from the text; it wins over a link found in the text. `areas`
 * are the household's search area names, for the area field.
 */
export function pasteFormValues(
	pasted: string,
	url: string | null = null,
	today = new Date(),
	areas: string[] = []
): Record<string, string> {
	const text = pasted.slice(0, PASTE_MAX_LENGTH);
	const parsed = parsePastedListing(text, today);
	const found = (url && httpUrl(url)) ?? parsed.url;
	const link = found === null ? null : canonicalListingUrl(found);
	return {
		url: link ?? '',
		// A heading and, when the post names one, a street, so the listing can be
		// told apart and saved without typing (the form needs one of the two).
		title: postTitle(text) ?? '',
		address: findStreet(text) ?? '',
		area: postArea(text, areas) ?? '',
		// Empty when the text does not say: the form shows it as unknown.
		type: parsed.type ?? '',
		rooms: numberOrBlank(parsed.rooms),
		size_m2: numberOrBlank(parsed.size_m2),
		rent_sek: numberOrBlank(parsed.rent_sek),
		balcony: yesOrBlank(parsed.balcony),
		garden: yesOrBlank(parsed.garden),
		build_year: numberOrBlank(parsed.build_year),
		available_from: parsed.available_from ?? '',
		furnished: yesOrBlank(parsed.furnished),
		// A private listing found in a Facebook group is usually second hand.
		contract_type: sourceForUrl(link) === 'facebook' ? 'second_hand' : 'unknown',
		description: worthReading(text) ? parsed.description : ''
	};
}

const SECOND_HAND = /\bandra\s?hand|\bsecond[\s-]?hand|\bsub-?let/i;

/** Whether the rules' second hand comes from the Facebook link alone, not from the text's own words. */
export function contractAssumed(values: Record<string, string>, text: string): boolean {
	return values.contract_type === 'second_hand' && !SECOND_HAND.test(text);
}

/** The facts a member decides on, in the order the summary asks for them. */
export const PASTE_KEY_FIELDS = [
	'rent_sek',
	'rooms',
	'size_m2',
	'address',
	'area',
	'type',
	'contract_type',
	'available_from'
] as const satisfies readonly ListingFormField[];

/** Which key facts the form still lacks. */
export function missingKeyFields(values: Record<string, string>): ListingFormField[] {
	return PASTE_KEY_FIELDS.filter((field) => {
		const value = (values[field] ?? '').trim();
		return value === '' || (field === 'contract_type' && value === 'unknown');
	});
}

/** Whether a text gave the form any key fact; a contract assumed from the link is not one. */
export function foundKeyFacts(values: Record<string, string>, assumed: boolean): boolean {
	const missing = missingKeyFields(values);
	return PASTE_KEY_FIELDS.some(
		(field) => !missing.includes(field) && !(field === 'contract_type' && assumed)
	);
}

/**
 * The pasted text with the link that was shared on its own just before it, so
 * asking for the post's text does not lose the link. A link in the text wins.
 */
export function withPendingLink(pasted: string, pending: string): string {
	const link = canonicalListingUrl(pending);
	if (link === null || /https?:\/\/\S/i.test(pasted)) return pasted;
	return `${pasted}\n\n${link}`;
}

/** The prefix the entry form gives its own fields when it sends them with a paste. */
export const CURRENT_PREFIX = 'current_';

// What a select shows before anyone picks: not a choice the member made.
const UNSET: Record<string, string> = { contract_type: 'unknown' };

/** The name the entry form sends the fields under that the member emptied. */
export const CLEARED_FIELD = 'cleared';

/** Whether a field holds nothing: empty, or a select at its starting value. */
export function isUnset(name: string, value: string | undefined): boolean {
	const text = (value ?? '').trim();
	return text === '' || UNSET[name] === text;
}

/**
 * The form after a paste: what the member already filled in stays, and the
 * text only fills the fields that are still empty. A select left at its
 * starting value counts as empty, so the text can still say it is second hand.
 * A field the member emptied (`cleared`) is their answer too, and stays empty.
 */
export function mergePasteValues(
	current: Record<string, string>,
	parsed: Record<string, string>,
	cleared: string[] = []
): Record<string, string> {
	const merged: Record<string, string> = { ...parsed };
	for (const [name, value] of Object.entries(current)) {
		if (!isUnset(name, value)) merged[name] = value;
	}
	for (const name of cleared) {
		if (name in merged && isUnset(name, current[name])) merged[name] = UNSET[name] ?? '';
	}
	return merged;
}

/** Words that tell one post from another: anything with a figure, or of some length. */
function tellingWords(text: string): Set<string> {
	const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	return new Set(words.filter((word) => word.length >= 4 || /\p{N}/u.test(word)));
}

/**
 * Whether two texts are the same post, one of them corrected or longer, rather
 * than posts about two homes: at least half of the shorter one is in the other.
 * Unsure, for want of words, counts as the same, which keeps what was typed.
 */
export function samePost(a: string, b: string): boolean {
	const [short, long] = [tellingWords(a), tellingWords(b)].sort((x, y) => x.size - y.size);
	if (short.size === 0) return true;
	const common = [...short].filter((word) => long.has(word)).length;
	return common / short.size >= 0.5;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The source id a manual listing is saved under when the entry form sent its
 * one-time token: the same form sent twice then names the same source, which
 * the database lets in only once. Null for anything that is not a token from
 * the page, so the source gets a random id as before.
 */
export function formSourceId(token: string): string | null {
	return UUID.test(token) ? `form:${token.toLowerCase()}` : null;
}

export type SharedListing = { pasted: string; url: string | null };

/**
 * What another app shared to Flyttapp (the manifest's share target) or the
 * bookmarklet sent, from `/listings/new?title=…&text=…&url=…`. Apps fill the
 * three in differently: Android often puts the link inside `text`. Null when
 * nothing was shared.
 */
export function sharedListing(params: URLSearchParams): SharedListing | null {
	const title = params.get('title')?.trim() ?? '';
	const text = params.get('text')?.trim() ?? '';
	const url = httpUrl(params.get('url')?.trim() ?? '');
	if (title === '' && text === '' && url === null) return null;

	const parts: string[] = [];
	if (title !== '' && !text.includes(title)) parts.push(title);
	if (text !== '') parts.push(text);
	if (url !== null && !text.includes(url)) parts.push(url);
	return { pasted: parts.join('\n\n').slice(0, PASTE_MAX_LENGTH), url };
}

/**
 * A bookmarklet that opens the entry form in a new tab with the text selected
 * on the page and the page's address. Read in the browser, on the page the
 * member is looking at; nothing is sent anywhere else.
 */
export function bookmarkletHref(origin: string): string {
	const target = `${origin}/listings/new`;
	const code =
		`(()=>{const s=String(getSelection()).slice(0,4000);` +
		`window.open(${JSON.stringify(target)}+'?text='+encodeURIComponent(s)` +
		`+'&url='+encodeURIComponent(location.href),'_blank')})()`;
	return `javascript:${code}`;
}
