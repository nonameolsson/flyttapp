// Search in plain words on the feed (issue #155, spec 7.2): a member writes
// what they want, for example "3 rum under 9 000 kr med balkong", and it
// becomes the feed's filters. The model only reads the text into a filter
// object once (src/lib/server/feed-search.ts); the filters themselves are
// kept in the URL, shown as chips the member can remove, and applied here in
// the browser. Without AI, `ruleQuery()` reads the same text with a few rules.
import { z } from 'zod';
import { hasEnded } from '#lib/listings/feed.ts';
import { decimalNumber, isBlank, wholeNumber } from '#lib/typed-number.ts';
import type { ContractType, ListingStatusName, ListingType } from '#lib/supabase/database.types.ts';

/** The longest search text the member can send, in characters. */
export const MAX_SEARCH_CHARS = 200;

export const FEED_SORTS = ['score', 'rent', 'size', 'newest'] as const;
export type FeedSort = (typeof FEED_SORTS)[number];

const TYPES: readonly ListingType[] = ['apartment', 'house', 'room', 'other'];

/** The filters a search sets. Empty values filter nothing. */
export type FeedQuery = {
	/** Words that must all appear in the listing's text (matched on the server). */
	words: string[];
	/** Part of the area or address. */
	area: string;
	types: ListingType[];
	roomsMin: number | null;
	roomsMax: number | null;
	rentMax: number | null;
	sizeMin: number | null;
	balcony: boolean | null;
	garden: boolean | null;
	furnished: boolean | null;
	/** true: first-hand contracts only; false: second-hand only. */
	firstHand: boolean | null;
	/** YYYY-MM-DD: available to move in on or before this day. */
	availableBy: string;
	sort: FeedSort;
};

export const EMPTY_QUERY: FeedQuery = {
	words: [],
	area: '',
	types: [],
	roomsMin: null,
	roomsMax: null,
	rentMax: null,
	sizeMin: null,
	balcony: null,
	garden: null,
	furnished: null,
	firstHand: null,
	availableBy: '',
	sort: 'score'
};

/** One removable piece of a search, as the chips show it. */
export type QueryChip =
	| 'words'
	| 'area'
	| 'types'
	| 'rooms'
	| 'rent'
	| 'size'
	| 'balcony'
	| 'garden'
	| 'furnished'
	| 'contract'
	| 'available'
	| 'sort';

/** The chips a query shows, in a fixed order. */
export function queryChips(query: FeedQuery): QueryChip[] {
	const chips: QueryChip[] = [];
	if (query.types.length) chips.push('types');
	if (query.roomsMin !== null || query.roomsMax !== null) chips.push('rooms');
	if (query.rentMax !== null) chips.push('rent');
	if (query.sizeMin !== null) chips.push('size');
	if (query.area) chips.push('area');
	if (query.balcony !== null) chips.push('balcony');
	if (query.garden !== null) chips.push('garden');
	if (query.furnished !== null) chips.push('furnished');
	if (query.firstHand !== null) chips.push('contract');
	if (query.availableBy) chips.push('available');
	if (query.words.length) chips.push('words');
	if (query.sort !== 'score') chips.push('sort');
	return chips;
}

/** True when the query filters or sorts anything. */
export function hasQuery(query: FeedQuery): boolean {
	return queryChips(query).length > 0;
}

/**
 * True when the query leaves any home out. An order does not, nor do words
 * that no home mentions (`wordsFilter` false).
 */
export function queryNarrows(query: FeedQuery, wordsFilter = true): boolean {
	return queryChips(query).some((chip) => chip !== 'sort' && (chip !== 'words' || wordsFilter));
}

/** The query without one chip. */
export function withoutChip(query: FeedQuery, chip: QueryChip): FeedQuery {
	switch (chip) {
		case 'words':
			return { ...query, words: [] };
		case 'area':
			return { ...query, area: '' };
		case 'types':
			return { ...query, types: [] };
		case 'rooms':
			return { ...query, roomsMin: null, roomsMax: null };
		case 'rent':
			return { ...query, rentMax: null };
		case 'size':
			return { ...query, sizeMin: null };
		case 'balcony':
			return { ...query, balcony: null };
		case 'garden':
			return { ...query, garden: null };
		case 'furnished':
			return { ...query, furnished: null };
		case 'contract':
			return { ...query, firstHand: null };
		case 'available':
			return { ...query, availableBy: '' };
		case 'sort':
			return { ...query, sort: 'score' };
	}
}

/** Chips whose number can be changed in place, without searching again (F19). */
export type EditableChip = 'rooms' | 'rent' | 'size';

/**
 * What an editable chip's input starts with: its number, or a room range as
 * "2–3". Empty when the chip is not one that can be edited.
 */
export function chipText(query: FeedQuery, chip: QueryChip): string {
	switch (chip) {
		case 'rent':
			return query.rentMax === null ? '' : String(query.rentMax);
		case 'size':
			return query.sizeMin === null ? '' : String(query.sizeMin);
		case 'rooms': {
			const { roomsMin: min, roomsMax: max } = query;
			if (min !== null && max !== null && min !== max) return `${min}–${max}`;
			const value = min ?? max;
			return value === null ? '' : String(value);
		}
		default:
			return '';
	}
}

/** "2,5" and "9 000" as numbers. */
function typedNumber(text: string): number | null {
	const value = text.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
	if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
	return Number(value);
}

/**
 * The query with what was typed into a chip, clamped like any other value,
 * or null when it is not a number (or, for rooms, a range such as "2–3").
 * One number keeps the kind of room filter: "3 rum" stays exact, "minst 3"
 * a minimum and "högst 3" a maximum; a range sets both ends.
 */
export function withChipText(query: FeedQuery, chip: EditableChip, text: string): FeedQuery | null {
	if (chip === 'rooms') {
		const range = /^\s*([\d.,]+)\s*[–—-]\s*([\d.,]+)\s*$/.exec(text);
		if (range) {
			const ends = [range[1], range[2]].map((end) => {
				const n = typedNumber(end);
				return n === null ? null : count(n, 20);
			});
			if (ends[0] === null || ends[1] === null) return null;
			const [low, high] = [ends[0], ends[1]].sort((x, y) => x - y);
			return { ...query, roomsMin: low, roomsMax: high };
		}
		const rooms = typedNumber(text);
		const clamped = rooms === null ? null : count(rooms, 20);
		if (clamped === null) return null;
		if (query.roomsMin === null) return { ...query, roomsMax: clamped };
		const exact = query.roomsMax !== null;
		return { ...query, roomsMin: clamped, roomsMax: exact ? clamped : null };
	}
	const n = typedNumber(text);
	if (chip === 'rent') {
		const rentMax = n === null ? null : amount(n, 1_000_000);
		return rentMax === null ? null : { ...query, rentMax };
	}
	const sizeMin = n === null ? null : amount(n, 10_000);
	return sizeMin === null ? null : { ...query, sizeMin };
}

/**
 * The query with a limit typed in the Filter panel: the highest rent, the
 * fewest rooms or the smallest size. Empty takes the limit away; null when the
 * text is not a number. A highest number of rooms from a search gives way when
 * it is lower than the fewest.
 */
export function withLimit(query: FeedQuery, limit: EditableChip, text: string): FeedQuery | null {
	const blank = isBlank(text);
	if (limit === 'rent') {
		const rentMax = blank ? null : amount(wholeNumber(text, 'money'), 1_000_000);
		return !blank && rentMax === null ? null : { ...query, rentMax };
	}
	if (limit === 'size') {
		const size = text.replace(/\s*(?:m2|m²|kvm|sqm)\s*$/i, '');
		const sizeMin = blank ? null : amount(wholeNumber(size), 10_000);
		return !blank && sizeMin === null ? null : { ...query, sizeMin };
	}
	const roomsMin = blank ? null : count(decimalNumber(text, 'rooms'), 20);
	if (!blank && roomsMin === null) return null;
	const { roomsMax } = query;
	return {
		...query,
		roomsMin,
		roomsMax: roomsMin !== null && roomsMax !== null && roomsMax < roomsMin ? null : roomsMax
	};
}

// ---------------------------------------------------------------------------
// Clamping: whatever reads the query (the model, the rules, a hand-edited URL)
// goes through these, so the feed only ever sees sane values.

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function count(value: unknown, max: number): number | null {
	const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
	if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
	return Math.min(max, Math.round(n * 2) / 2);
}

function amount(value: unknown, max: number): number | null {
	const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
	if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
	return Math.min(max, Math.round(n));
}

function cleanWords(words: readonly unknown[]): string[] {
	const out: string[] = [];
	for (const word of words) {
		if (typeof word !== 'string') continue;
		for (const part of word.toLocaleLowerCase('sv').split(/\s+/)) {
			const clean = part.replace(/[^\p{L}\p{N}-]/gu, '').slice(0, 40);
			if (clean.length >= 2 && !out.includes(clean)) out.push(clean);
		}
	}
	return out.slice(0, 5);
}

function cleanArea(value: unknown): string {
	return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
}

function cleanDate(value: unknown): string {
	return typeof value === 'string' && DATE.test(value) && !Number.isNaN(Date.parse(value))
		? value
		: '';
}

/** Rooms min and max, swapped when they come the wrong way round. */
function rooms(min: number | null, max: number | null): [number | null, number | null] {
	return min !== null && max !== null && min > max ? [max, min] : [min, max];
}

// ---------------------------------------------------------------------------
// The URL: each filter is its own parameter, so a reload, the way back from a
// listing and a shared link keep the search without asking the model again.

const BOOL_PARAMS = ['balcony', 'garden', 'furnished'] as const;

/** The search's own parameters, so the feed's other filters are left alone. */
export const QUERY_PARAMS = [
	'q',
	'words',
	'area',
	'types',
	'rooms',
	'max_rent',
	'min_size',
	...BOOL_PARAMS,
	'contract',
	'available_by',
	'sort',
	'by',
	'unused',
	'unstated'
] as const;

function bool(value: string | null): boolean | null {
	return value === '1' ? true : value === '0' ? false : null;
}

/**
 * The search in the URL. A `q` without any filter (a search sent without
 * JavaScript, or a link someone typed) is read with the rules.
 */
export function queryFromUrl(params: Pick<URLSearchParams, 'get'>): FeedQuery {
	const [roomsMinText, roomsMaxText] = (params.get('rooms') ?? '').split('-');
	const [roomsMin, roomsMax] = rooms(count(roomsMinText, 20), count(roomsMaxText, 20));
	const contract = params.get('contract');
	const query: FeedQuery = {
		words: cleanWords((params.get('words') ?? '').split(/\s+/)),
		area: cleanArea(params.get('area')),
		types: (params.get('types') ?? '')
			.split(',')
			.filter((t): t is ListingType => (TYPES as readonly string[]).includes(t)),
		roomsMin,
		roomsMax,
		rentMax: amount(params.get('max_rent'), 1_000_000),
		sizeMin: amount(params.get('min_size'), 10_000),
		balcony: bool(params.get('balcony')),
		garden: bool(params.get('garden')),
		furnished: bool(params.get('furnished')),
		firstHand: contract === 'first-hand' ? true : contract === 'second-hand' ? false : null,
		availableBy: cleanDate(params.get('available_by')),
		sort: (FEED_SORTS as readonly string[]).includes(params.get('sort') ?? '')
			? (params.get('sort') as FeedSort)
			: 'score'
	};
	const text = searchText(params);
	if (text && !hasQuery(query)) return ruleQuery(text).query;
	return query;
}

/** Who read the search's text: the model, or the rules with AI off or not reached. */
export type SearchReader = 'ai' | 'off' | 'failed';

/**
 * What a search leaves beside its filters, kept in the URL too so the way
 * back from a listing and a link to the other member still say it (F6):
 * who read the text, what it could not use, and whether listings that do
 * not state a searched value are shown.
 */
export type SearchMeta = {
	by: SearchReader | null;
	unused: string[];
	showUnstated: boolean;
};

export const EMPTY_META: SearchMeta = { by: null, unused: [], showUnstated: false };

const READERS: readonly SearchReader[] = ['ai', 'off', 'failed'];

/** The parts of the text no filter could hold, as `unused=` keeps them. */
function cleanUnused(parts: readonly string[]): string[] {
	return parts
		.map((part) => part.replace(/[|]/g, ' ').trim().slice(0, 60))
		.filter(Boolean)
		.slice(0, 5);
}

export function metaFromUrl(params: Pick<URLSearchParams, 'get'>): SearchMeta {
	const by = params.get('by');
	return {
		by: (READERS as readonly string[]).includes(by ?? '') ? (by as SearchReader) : null,
		unused: cleanUnused((params.get('unused') ?? '').split('|')),
		showUnstated: params.get('unstated') === '1'
	};
}

/** The text of the last search, as the member wrote it. */
export function searchText(params: Pick<URLSearchParams, 'get'>): string {
	return (params.get('q') ?? '').slice(0, MAX_SEARCH_CHARS);
}

/**
 * Writes the search into a copy of the URL's query, keeping the feed's other
 * parameters. `text` is the member's own words, kept to show in the field.
 */
export function queryToUrl(
	params: Pick<URLSearchParams, 'toString'>,
	query: FeedQuery,
	text: string,
	meta: SearchMeta = EMPTY_META
): URLSearchParams {
	const next = new URLSearchParams(params.toString());
	const set = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
	const flag = (value: boolean | null) => (value === null ? '' : value ? '1' : '0');
	// The text without the filters it gave would be read again by the rules.
	set('q', hasQuery(query) ? text.trim().slice(0, MAX_SEARCH_CHARS) : '');
	set('words', query.words.join(' '));
	set('area', query.area);
	set('types', query.types.join(','));
	set(
		'rooms',
		query.roomsMin === null && query.roomsMax === null
			? ''
			: `${query.roomsMin ?? ''}-${query.roomsMax ?? ''}`
	);
	set('max_rent', query.rentMax === null ? '' : String(query.rentMax));
	set('min_size', query.sizeMin === null ? '' : String(query.sizeMin));
	for (const key of BOOL_PARAMS) set(key, flag(query[key]));
	set('contract', query.firstHand === null ? '' : query.firstHand ? 'first-hand' : 'second-hand');
	set('available_by', query.availableBy);
	set('sort', query.sort === 'score' ? '' : query.sort);
	// The notes belong to a search; without one they would describe nothing.
	const searching = hasQuery(query);
	set('by', searching && meta.by ? meta.by : '');
	set('unused', searching ? cleanUnused(meta.unused).join('|') : '');
	set('unstated', searching && meta.showUnstated ? '1' : '');
	return next;
}

// ---------------------------------------------------------------------------
// Matching, in the browser. Words are matched on the server, which has the
// listing text (`wordsMatch()`), and come here as the matching ids.

/** What the search reads from a feed listing. */
export type SearchableListing = {
	id: string;
	area: string | null;
	address: string | null;
	type: ListingType;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	available_from: string | null;
	balcony: boolean | null;
	garden: boolean | null;
	furnished: boolean | null;
	contract_type: ContractType;
};

/** A searched value a listing does not state, so the search can neither keep nor drop it. */
export type UnstatedField =
	'rooms' | 'rent' | 'size' | 'balcony' | 'garden' | 'furnished' | 'contract';

/**
 * How a listing fares in the search: it matches, it does not, or it would
 * match except that it does not state some searched values (no rent,
 * balcony unknown). The feed hides the last kind but counts them, so a
 * member sees "3 saknar uppgift om balkong" rather than nothing (F1). A
 * missing move-in date passes, as it usually means "now". `wordMatches` is
 * null while the words cannot be matched; they then filter nothing.
 */
export function queryMatch(
	listing: SearchableListing,
	query: FeedQuery,
	wordMatches: ReadonlySet<string> | null
): { match: 'yes' | 'no' } | { match: 'unstated'; fields: UnstatedField[] } {
	const no = { match: 'no' } as const;
	const fields: UnstatedField[] = [];
	const check = (field: UnstatedField, value: unknown, fails: () => boolean) => {
		if (value === null) fields.push(field);
		else if (fails()) return true;
		return false;
	};
	if (query.words.length && wordMatches && !wordMatches.has(listing.id)) return no;
	if (query.types.length && !query.types.includes(listing.type)) return no;
	const rooms = listing.rooms;
	if (
		(query.roomsMin !== null || query.roomsMax !== null) &&
		check(
			'rooms',
			rooms,
			() =>
				(query.roomsMin !== null && rooms! < query.roomsMin) ||
				(query.roomsMax !== null && rooms! > query.roomsMax)
		)
	)
		return no;
	if (
		query.rentMax !== null &&
		check('rent', listing.rent_sek, () => listing.rent_sek! > query.rentMax!)
	)
		return no;
	if (
		query.sizeMin !== null &&
		check('size', listing.size_m2, () => listing.size_m2! < query.sizeMin!)
	)
		return no;
	for (const field of ['balcony', 'garden', 'furnished'] as const) {
		if (
			query[field] !== null &&
			check(field, listing[field], () => listing[field] !== query[field])
		)
			return no;
	}
	if (query.firstHand !== null) {
		const wanted: ContractType = query.firstHand ? 'first_hand' : 'second_hand';
		const stated = listing.contract_type === 'unknown' ? null : listing.contract_type;
		if (check('contract', stated, () => stated !== wanted)) return no;
	}
	if (query.availableBy && listing.available_from && listing.available_from > query.availableBy)
		return no;
	if (query.area) {
		const place = `${listing.area ?? ''} ${listing.address ?? ''}`.toLocaleLowerCase('sv');
		if (!place.includes(query.area.toLocaleLowerCase('sv'))) return no;
	}
	return fields.length > 0 ? { match: 'unstated', fields } : { match: 'yes' };
}

/** Whether a listing matches the search outright (see `queryMatch()`). */
export function matchesQuery(
	listing: SearchableListing,
	query: FeedQuery,
	wordMatches: ReadonlySet<string> | null
): boolean {
	return queryMatch(listing, query, wordMatches).match === 'yes';
}

/** True when the text holds every word (lowercased, as `cleanWords()` makes them). */
export function wordsMatch(text: string, words: readonly string[]): boolean {
	const haystack = text.toLocaleLowerCase('sv');
	return words.every((word) => haystack.includes(word));
}

/** One letter added, left out, changed, or two that swapped places. */
export function oneLetterApart(a: string, b: string): boolean {
	if (a === b || Math.abs(a.length - b.length) > 1) return false;
	let start = 0;
	while (start < a.length && a[start] === b[start]) start++;
	const rest = (word: string, from: number) => word.slice(from);
	return (
		rest(a, start + 1) === rest(b, start + 1) ||
		rest(a, start + 1) === rest(b, start) ||
		rest(a, start) === rest(b, start + 1) ||
		(a[start] === b[start + 1] &&
			a[start + 1] === b[start] &&
			rest(a, start + 2) === rest(b, start + 2))
	);
}

/** Shorter words are one letter from too many others to guess at. */
const MIN_GUESS_LENGTH = 5;

/**
 * A word no home mentions, read as the street or place it is one letter from
 * ("storgatn" is Storgatan). Only when there is a single such name, so the
 * search never picks between two. `texts` are what the words are matched
 * against, `names` the addresses and areas.
 */
export function guessWords(
	words: readonly string[],
	texts: readonly string[],
	names: readonly (string | null)[]
): { words: string[]; guessed: { from: string; to: string }[] } {
	const guessed: { from: string; to: string }[] = [];
	let known: Set<string> | null = null;
	const read = words.map((word) => {
		if (word.length < MIN_GUESS_LENGTH || texts.some((text) => wordsMatch(text, [word])))
			return word;
		known ??= new Set(
			names.flatMap((name) => name?.toLocaleLowerCase('sv').match(/[\p{L}]+/gu) ?? [])
		);
		const near = [...known].filter((name) => oneLetterApart(word, name));
		if (near.length !== 1) return word;
		guessed.push({ from: word, to: near[0] });
		return near[0];
	});
	return { words: [...new Set(read)], guessed };
}

/** The text a search's words are matched against: title, text, address, area and the AI summary. */
export function listingSearchText(row: {
	title: string | null;
	description: string | null;
	address: string | null;
	area: string | null;
	listing_summary?: { summary_sv: string | null; summary_en: string | null } | null;
}): string {
	return [
		row.title,
		row.description,
		row.address,
		row.area,
		row.listing_summary?.summary_sv,
		row.listing_summary?.summary_en
	]
		.filter(Boolean)
		.join('\n');
}

type Sortable = {
	listing: {
		id: string;
		rent_sek: number | null;
		size_m2: number | null;
		first_seen_at: string;
		status: ListingStatusName;
	};
};

/**
 * Orders the feed for a sort other than the score. Homes that ended go last,
 * and before them those with a missing value;
 * ties keep the order they came in (by score).
 */
export function sortItems<T extends Sortable>(
	items: readonly T[],
	sort: FeedSort,
	/** Listings that stay first whatever the order, e.g. the ones an alert opened the feed for. */
	pinned: ReadonlySet<string> = new Set()
): T[] {
	if (sort === 'score') return [...items];
	const isPinned = (item: T) => pinned.has(item.listing.id);
	const value = (item: T): number | string | null =>
		sort === 'rent'
			? item.listing.rent_sek
			: sort === 'size'
				? item.listing.size_m2
				: item.listing.first_seen_at;
	const descending = sort !== 'rent';
	return [...items].sort((a, b) => {
		const pin = Number(isPinned(b)) - Number(isPinned(a));
		if (pin !== 0) return pin;
		const ended = Number(hasEnded(a.listing.status)) - Number(hasEnded(b.listing.status));
		if (ended !== 0) return ended;
		const x = value(a);
		const y = value(b);
		if (x === null && y === null) return 0;
		if (x === null) return 1;
		if (y === null) return -1;
		const order = x < y ? -1 : x > y ? 1 : 0;
		return descending ? -order : order;
	});
}

// ---------------------------------------------------------------------------
// The model's answer. Every field is optional and carries no length or range
// limits (the provider does not take them all); `fromModel()` clamps instead.

export const searchSchema = z.object({
	words: z
		.array(z.string())
		.optional()
		.describe(
			'Single words that must appear in the listing text, for wishes with no filter of their own, e.g. "diskmaskin", "sjöutsikt", "hiss". Swedish, as listings are written. At most three.'
		),
	area: z
		.string()
		.optional()
		.describe('A town, district or street name the member asked for, e.g. "Simrishamn"'),
	types: z.array(z.enum(['apartment', 'house', 'room', 'other'])).optional(),
	rooms_min: z.number().optional(),
	rooms_max: z.number().optional(),
	rent_max: z.number().optional().describe('Highest monthly rent, SEK'),
	size_min: z.number().optional().describe('Smallest living area, square metres'),
	balcony: z.boolean().optional(),
	garden: z.boolean().optional().describe('A garden or patio (uteplats)'),
	furnished: z.boolean().optional(),
	first_hand: z
		.boolean()
		.optional()
		.describe('true: first-hand contracts only (förstahand); false: second-hand only'),
	available_by: z
		.string()
		.optional()
		.describe('YYYY-MM-DD: the latest day the member wants to move in'),
	sort: z.enum(FEED_SORTS).optional().describe('Only when the member asks for an order'),
	unused: z
		.array(z.string())
		.optional()
		.describe(
			"Parts of the request that none of the fields can hold, e.g. 'near the school', 'quiet', in the member's language, a few words each"
		)
});

export type SearchAnswer = z.infer<typeof searchSchema>;

/** The model's answer as a clamped query, and what it could not use. */
export function fromModel(answer: SearchAnswer): { query: FeedQuery; unused: string[] } {
	const [roomsMin, roomsMax] = rooms(count(answer.rooms_min, 20), count(answer.rooms_max, 20));
	return {
		query: {
			words: cleanWords(answer.words ?? []).slice(0, 3),
			area: cleanArea(answer.area),
			types: [...new Set(answer.types ?? [])],
			roomsMin,
			roomsMax,
			rentMax: amount(answer.rent_max, 1_000_000),
			sizeMin: amount(answer.size_min, 10_000),
			balcony: answer.balcony ?? null,
			garden: answer.garden ?? null,
			furnished: answer.furnished ?? null,
			firstHand: answer.first_hand ?? null,
			availableBy: cleanDate(answer.available_by),
			sort: answer.sort ?? 'score'
		},
		unused: (answer.unused ?? [])
			.map((part) => part.trim().slice(0, 60))
			.filter(Boolean)
			.slice(0, 5)
	};
}

/** The model's standing instructions. `today` is YYYY-MM-DD in the member's time zone. */
export function searchInstructions(today: string): string {
	return [
		"You turn a member's search for a rental home in Sweden into filters for their listing feed. The member writes in Swedish or English. Answer only with the fields the request asks for; leave every other field out. Never guess a value that is not in the request.",
		'',
		`Today is ${today}.`,
		'',
		'Swedish words: "etta", "tvåa", "trea", "fyra" are 1, 2, 3, 4 rooms, and so are "1:a" to "4:a"; "9k" or "9 tusen" is a rent of 9000; "rok" or "r.o.k." counts rooms (3 rok = 3 rooms). "kvm" is square metres. "Lägenhet" is an apartment, "hus", "villa", "radhus" or "parhus" a house, "rum" alone (a room to rent) a room. "Förstahand" is a first-hand contract, "andrahand" second-hand. "Uteplats" counts as a garden.',
		'"3 rum" means at least and at most 3 rooms unless the member says "minst" or "at least". "Under 9000" or "max 9 000 kr" is rent_max 9000. A month without a year to move in by is the next such month; use its last day.',
		'Use words only for things with no field of their own, such as a dishwasher, a lift or a sea view, as single Swedish words as they would appear in a listing, at most three. Do not put rooms, rent, size, type, place or balcony in words.',
		'Sort only when the member asks: "billigast" or "cheapest" is rent, "störst" or "largest" is size, "nyast" or "newest" is newest.',
		"Put anything you cannot express with these fields, such as distance to a place, light or quiet, in unused, in the member's language."
	].join('\n');
}

// ---------------------------------------------------------------------------
// Without AI: a few rules for the most common ways of writing a search.

const NUMBER_WORDS: Record<string, number> = {
	etta: 1,
	tvåa: 2,
	trea: 3,
	fyra: 4,
	femma: 5,
	sexa: 6
};

// Words with no meaning of their own in a search, dropped before the rest
// becomes words to look for.
const STOP_WORDS = new Set(
	(
		'och med i på för till en ett som har den det att av om under över max högst minst upp ' +
		'helst gärna kr sek kronor mån månad månaden per vill söker sök letar efter nära vid ' +
		'and with in on for to a an the that has of under over at most least up max ' +
		'är nu vi jag du ska preferably please per month want looking search find near by sqm m2 kvm'
	).split(' ')
);

/** Common short forms written out: "1:a hand", "2:a" or "3:an" for rooms, "9k" or "9,5k" for rent. */
function shortForms(text: string): string {
	return text
		.replace(/(?<![\d.,])1:a[\s-]*hand/g, 'förstahand')
		.replace(/(?<![\d.,])2:a[\s-]*hand/g, 'andrahand')
		.replace(/(?<![\d.,])(\d):(?:an?|or)(?![\p{L}\d])/gu, '$1 rum')
		.replace(
			/(?<![\d.,])(\d{1,2}(?:[.,]\d)?)\s?(?:k|tkr|tusen|thousand)(?![\p{L}\d])/gu,
			(_, thousands: string) => `${Math.round(Number(thousands.replace(',', '.')) * 1000)} kr`
		);
}

/**
 * Reads a search with rules, when AI is off or fails: room counts, rent,
 * size, type, balcony, garden, furnished, contract and a sort. When nothing
 * is recognised, the words themselves are searched for in the listing text;
 * otherwise the words left over are reported as unused.
 */
export function ruleQuery(text: string): { query: FeedQuery; unused: string[] } {
	// Punctuation becomes space, so "trea," reads as "trea"; a decimal comma stays.
	let rest = ` ${shortForms(text.toLocaleLowerCase('sv').slice(0, MAX_SEARCH_CHARS)).replace(
		/[;:!?()"“”«»]|(?<!\d),|,(?!\d)/g,
		' '
	)} `;
	const query: FeedQuery = { ...EMPTY_QUERY, types: [] };
	const take = (pattern: RegExp, use: (match: RegExpMatchArray) => void) => {
		const match = rest.match(pattern);
		if (!match) return;
		use(match);
		rest = rest.replace(match[0], ' ');
	};
	const num = (value: string) => Number(value.replace(/[\s.]/g, '').replace(',', '.'));

	// Rent before rooms, so "9 000 kr" is never read as nine rooms.
	take(
		/(?:under|max|högst|upp till|below|up to|<)\s*(\d{1,3}(?:[\s.]\d{3})+|\d+)(?![\d.,]|\s*(?:rum|rok|r\.o\.k|rooms?|bedrooms?|m2|m²|kvm|sqm|kvadrat))\s*(?:kr|sek|:-|kronor)?(?=\W)/,
		(m) => (query.rentMax = amount(num(m[1]), 1_000_000))
	);
	if (query.rentMax === null)
		take(/(\d{1,3}(?:[\s.]\d{3})+|\d+)\s*(?:kr|sek|:-|kronor)(?=\W)/, (m) => {
			query.rentMax = amount(num(m[1]), 1_000_000);
		});
	take(/(?:minst|at least|över|over)?\s*(\d+)\s*(?:m2|m²|kvm|sqm|kvadrat\S*)(?=\W)/, (m) => {
		query.sizeMin = amount(num(m[1]), 10_000);
	});
	take(
		/(?:(minst|at least)\s*)?(\d+(?:[.,]5)?)\s*(?:-|–|till|to)\s*(\d+(?:[.,]5)?)\s*(?:rum|rok|r\.o\.k\.?|rooms?|bedrooms?)(?=\W)/,
		(m) => {
			[query.roomsMin, query.roomsMax] = rooms(count(num(m[2]), 20), count(num(m[3]), 20));
		}
	);
	if (query.roomsMin === null)
		take(
			/(?:(minst|at least)\s*)?(\d+(?:[.,]5)?)\s*(?:rum|rok|r\.o\.k\.?|rooms?|bedrooms?)(?=\W)/,
			(m) => {
				query.roomsMin = count(num(m[2]), 20);
				query.roomsMax = m[1] ? null : query.roomsMin;
			}
		);
	if (query.roomsMin === null)
		take(/\s(etta|tvåa|trea|fyra|femma|sexa)\s/, (m) => {
			query.roomsMin = query.roomsMax = NUMBER_WORDS[m[1]];
		});

	const types: [RegExp, ListingType][] = [
		[/\s(lägenhet\S*|apartments?|flats?)\s/, 'apartment'],
		[/\s(hus|huset|villa|villor|radhus|parhus|houses?)\s/, 'house']
	];
	for (const [pattern, type] of types) take(pattern, () => query.types.push(type));

	take(/\s(balkong\S*|balcony|balconies)\s/, () => (query.balcony = true));
	take(/\s(trädgård\S*|uteplats\S*|garden|patio)\s/, () => (query.garden = true));
	take(/\s(omöblerad\S*|unfurnished)\s/, () => (query.furnished = false));
	take(/\s(möblerad\S*|furnished)\s/, () => (query.furnished = true));
	take(/\s(förstahand\S*|first[- ]hand)\s/, () => (query.firstHand = true));
	take(/\s(andrahand\S*|second[- ]hand|sublet)\s/, () => (query.firstHand = false));
	take(/\s(billigast\S*|cheapest)(?: först| first)?\s/, () => (query.sort = 'rent'));
	take(/\s(störst\S*|largest|biggest)(?: först| first)?\s/, () => (query.sort = 'size'));
	take(/\s(nyast\S*|newest|latest)(?: först| first)?\s/, () => (query.sort = 'newest'));

	const left = rest
		.split(/[\s,.;:!?]+/)
		.map((word) => word.replace(/[^\p{L}\p{N}-]/gu, ''))
		.filter((word) => /[\p{L}\p{N}]/u.test(word) && !STOP_WORDS.has(word));
	if (!hasQuery(query)) {
		// Figures and very short words are in every ad's text: they are not searched for, but named.
		const searched = (word: string) => word.length >= 3 && !/^\d+$/.test(word);
		const words = cleanWords(left.filter(searched));
		const rest = left.filter((word) => !searched(word));
		return {
			query: { ...query, words },
			unused: words.length && rest.length ? [rest.join(' ')] : []
		};
	}
	return { query, unused: left.length ? [left.join(' ')] : [] };
}
