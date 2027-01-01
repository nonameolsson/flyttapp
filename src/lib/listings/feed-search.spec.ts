import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import { describe, expect, it } from 'vitest';
import {
	chipText,
	EMPTY_QUERY,
	fromModel,
	guessWords,
	hasQuery,
	matchesQuery,
	metaFromUrl,
	queryChips,
	queryFromUrl,
	queryMatch,
	queryNarrows,
	queryToUrl,
	ruleQuery,
	oneLetterApart,
	sortItems,
	withChipText,
	withLimit,
	withoutChip,
	wordsMatch,
	type FeedQuery,
	type SearchableListing
} from './feed-search.ts';

const listing: SearchableListing = {
	id: 'a',
	area: 'Simrishamn',
	address: 'Storgatan 3',
	type: 'apartment',
	rooms: 3,
	size_m2: 72,
	rent_sek: 8900,
	available_from: '2027-02-01',
	balcony: true,
	garden: null,
	furnished: false,
	contract_type: 'first_hand'
};

const q = (patch: Partial<FeedQuery>): FeedQuery => ({ ...EMPTY_QUERY, ...patch });

describe('ruleQuery', () => {
	it('reads rooms, rent and a balcony in Swedish', () => {
		const { query, unused } = ruleQuery('3 rum under 9 000 kr med balkong');
		expect(query).toMatchObject({ roomsMin: 3, roomsMax: 3, rentMax: 9000, balcony: true });
		expect(query.words).toEqual([]);
		expect(unused).toEqual([]);
	});

	it('reads "trea", a size, a type and a sort', () => {
		const { query } = ruleQuery('Billigast först: lägenhet, trea, minst 60 kvm');
		expect(query).toMatchObject({
			roomsMin: 3,
			roomsMax: 3,
			sizeMin: 60,
			types: ['apartment'],
			sort: 'rent'
		});
	});

	it('reads a room range and "at least" in English', () => {
		expect(ruleQuery('2-3 rooms max 8500').query).toMatchObject({
			roomsMin: 2,
			roomsMax: 3,
			rentMax: 8500
		});
		expect(ruleQuery('at least 2 rooms').query).toMatchObject({ roomsMin: 2, roomsMax: null });
	});

	it('never reads a room count or a size as rent', () => {
		expect(ruleQuery('max 3 rum').query).toMatchObject({ rentMax: null, roomsMin: 3 });
		expect(ruleQuery('under 50 kvm').query).toMatchObject({ rentMax: null, sizeMin: 50 });
	});

	it('does not join two numbers into one rent', () => {
		expect(ruleQuery('under 9000 60 kvm').query).toMatchObject({ rentMax: 9000, sizeMin: 60 });
	});

	it('reads garden, furniture and contract words', () => {
		expect(ruleQuery('omöblerad villa med trädgård i förstahand').query).toMatchObject({
			types: ['house'],
			garden: true,
			furnished: false,
			firstHand: true
		});
	});

	it('searches the text for words when nothing else is recognised', () => {
		expect(ruleQuery('Diskmaskin och sjöutsikt').query.words).toEqual(['diskmaskin', 'sjöutsikt']);
	});

	it('reports leftover words as unused once something was recognised', () => {
		expect(ruleQuery('tvåa nära skolan').unused).toEqual(['skolan']);
	});

	it('reads "2:a" and "3:an" as rooms', () => {
		expect(ruleQuery('2:a i Annanstad')).toMatchObject({
			query: { roomsMin: 2, roomsMax: 2 },
			unused: ['annanstad']
		});
		expect(ruleQuery('3:an med balkong').query).toMatchObject({ roomsMin: 3, balcony: true });
	});

	it('does not take a first-hand contract for one room', () => {
		const { query } = ruleQuery('1:a hand');
		expect(query).toMatchObject({ roomsMin: null, firstHand: true });
	});

	it('reads "9k", "9,5k" and "9 tusen" as rent, and "15 km" as no rent', () => {
		expect(ruleQuery('max 9k').query.rentMax).toBe(9000);
		expect(ruleQuery('max 9,5k').query.rentMax).toBe(9500);
		expect(ruleQuery('högst 9 tusen').query.rentMax).toBe(9000);
		expect(ruleQuery('15 km').query.rentMax).toBeNull();
	});

	it('names a figure it could not use', () => {
		expect(ruleQuery('balkong 47').unused).toEqual(['47']);
		expect(ruleQuery('sjöutsikt 47')).toMatchObject({
			query: { words: ['sjöutsikt'] },
			unused: ['47']
		});
	});
});

describe('queryNarrows', () => {
	it('is false for an order, and for words no home mentions', () => {
		expect(queryNarrows(q({ sort: 'rent' }))).toBe(false);
		expect(queryNarrows(q({ words: ['slott'] }), false)).toBe(false);
		expect(queryNarrows(q({ words: ['slott'] }))).toBe(true);
		expect(queryNarrows(q({ rentMax: 9000, words: ['slott'] }), false)).toBe(true);
	});
});

describe('withLimit', () => {
	it('reads the numbers as people type them', () => {
		expect(withLimit(EMPTY_QUERY, 'rent', '9.000 kr')?.rentMax).toBe(9000);
		expect(withLimit(EMPTY_QUERY, 'rooms', '2,5')?.roomsMin).toBe(2.5);
		expect(withLimit(EMPTY_QUERY, 'size', '50 kvm')?.sizeMin).toBe(50);
	});

	it('takes the limit away when empty, and is null for anything but a number', () => {
		expect(withLimit(q({ rentMax: 9000 }), 'rent', ' ')?.rentMax).toBeNull();
		expect(withLimit(q({ rentMax: 9000 }), 'rent', 'billigt')).toBeNull();
	});

	it('lets go of a highest number of rooms below the fewest', () => {
		expect(withLimit(q({ roomsMin: 2, roomsMax: 2 }), 'rooms', '3')).toMatchObject({
			roomsMin: 3,
			roomsMax: null
		});
		expect(withLimit(q({ roomsMin: 2, roomsMax: 4 }), 'rooms', '3')?.roomsMax).toBe(4);
	});
});

describe('fromModel', () => {
	it('clamps and cleans what the model answered', () => {
		const { query, unused } = fromModel({
			words: ['Diskmaskin', 'hiss!', 'sjöutsikt', 'tvättmaskin'],
			area: '  Simrishamn ',
			types: ['apartment', 'apartment'],
			rooms_min: 4,
			rooms_max: 2,
			rent_max: -5,
			size_min: 55.4,
			available_by: '2027-13-40',
			unused: ['nära skolan', ' ']
		});
		expect(query).toMatchObject({
			words: ['diskmaskin', 'hiss', 'sjöutsikt'],
			area: 'Simrishamn',
			types: ['apartment'],
			roomsMin: 2,
			roomsMax: 4,
			rentMax: null,
			sizeMin: 55,
			availableBy: '',
			sort: 'score'
		});
		expect(unused).toEqual(['nära skolan']);
	});
});

describe('the URL', () => {
	it('keeps a query through the URL and leaves other parameters alone', () => {
		const query = q({
			words: ['diskmaskin'],
			area: 'Simrishamn',
			types: ['apartment', 'house'],
			roomsMin: 2,
			roomsMax: null,
			rentMax: 9000,
			sizeMin: 50,
			balcony: true,
			garden: false,
			firstHand: false,
			availableBy: '2027-03-31',
			sort: 'size'
		});
		const params = queryToUrl(new URLSearchParams('view=saved'), query, 'tvåa med balkong');
		expect(params.get('view')).toBe('saved');
		expect(params.get('q')).toBe('tvåa med balkong');
		expect(params.get('rooms')).toBe('2-');
		expect(queryFromUrl(params)).toEqual(query);
	});

	it('drops every search parameter for an empty query', () => {
		const params = queryToUrl(
			new URLSearchParams('q=x&rooms=2-2&max_rent=9000&view=saved'),
			EMPTY_QUERY,
			'x'
		);
		expect(params.toString()).toBe('view=saved');
	});

	it('keeps who read the search, what it could not use and the unstated toggle', () => {
		const meta = { by: 'ai' as const, unused: ['nära skolan', 'tyst'], showUnstated: true };
		const params = queryToUrl(new URLSearchParams(), q({ balcony: true }), 'balkong', meta);
		expect(metaFromUrl(params)).toEqual(meta);
		// Without a search the notes describe nothing, so they go too.
		expect(queryToUrl(params, EMPTY_QUERY, '', meta).toString()).toBe('');
		expect(metaFromUrl(new URLSearchParams('by=robot&unstated=yes'))).toEqual({
			by: null,
			unused: [],
			showUnstated: false
		});
	});

	it('reads a bare q with the rules, and ignores values out of range', () => {
		expect(queryFromUrl(new URLSearchParams('q=2 rum'))).toMatchObject({ roomsMin: 2 });
		expect(
			queryFromUrl(new URLSearchParams('rooms=x-&max_rent=-1&types=castle&sort=best'))
		).toEqual(EMPTY_QUERY);
	});
});

describe('matchesQuery', () => {
	it('matches when every filter holds', () => {
		const query = q({
			types: ['apartment'],
			roomsMin: 3,
			rentMax: 9000,
			sizeMin: 70,
			balcony: true,
			furnished: false,
			firstHand: true,
			availableBy: '2027-02-15',
			area: 'simrishamn'
		});
		expect(matchesQuery(listing, query, null)).toBe(true);
	});

	it('leaves out a listing that does not say', () => {
		expect(matchesQuery(listing, q({ garden: true }), null)).toBe(false);
		expect(matchesQuery({ ...listing, rent_sek: null }, q({ rentMax: 9000 }), null)).toBe(false);
	});

	it('keeps a listing with no move-in date', () => {
		expect(
			matchesQuery({ ...listing, available_from: null }, q({ availableBy: '2026-01-01' }), null)
		).toBe(true);
	});

	it('uses the matched ids for words, once there are any', () => {
		const query = q({ words: ['hiss'] });
		expect(matchesQuery(listing, query, null)).toBe(true);
		expect(matchesQuery(listing, query, new Set(['b']))).toBe(false);
		expect(matchesQuery(listing, query, new Set(['a']))).toBe(true);
	});
});

describe('queryMatch', () => {
	it('sets apart a listing that does not state a searched value', () => {
		expect(queryMatch(listing, q({ garden: true, balcony: true }), null)).toEqual({
			match: 'unstated',
			fields: ['garden']
		});
		expect(
			queryMatch(
				{ ...listing, rent_sek: null, rooms: null },
				q({ rentMax: 9000, roomsMin: 3 }),
				null
			)
		).toEqual({ match: 'unstated', fields: ['rooms', 'rent'] });
		expect(
			queryMatch({ ...listing, contract_type: 'unknown' }, q({ firstHand: true }), null)
		).toEqual({ match: 'unstated', fields: ['contract'] });
	});

	it('says no when a stated value fails, even if another is missing', () => {
		expect(
			queryMatch({ ...listing, garden: null }, q({ garden: true, rentMax: 5000 }), null)
		).toEqual({ match: 'no' });
	});
});

describe('chip values', () => {
	it('reads what an editable chip holds', () => {
		expect(chipText(q({ rentMax: 9000 }), 'rent')).toBe('9000');
		expect(chipText(q({ roomsMin: 3, roomsMax: 3 }), 'rooms')).toBe('3');
		expect(chipText(q({ roomsMin: 2, roomsMax: 3 }), 'rooms')).toBe('2–3');
		expect(chipText(q({ balcony: true }), 'balcony')).toBe('');
	});

	it('changes it, clamped, and keeps the kind of room filter', () => {
		expect(withChipText(q({ rentMax: 9000 }), 'rent', '8 500')?.rentMax).toBe(8500);
		expect(withChipText(q({ rentMax: 9000 }), 'rent', '-1')).toBeNull();
		expect(withChipText(q({ sizeMin: 50 }), 'size', 'x')).toBeNull();
		expect(withChipText(q({ roomsMin: 3, roomsMax: 3 }), 'rooms', '4')).toMatchObject({
			roomsMin: 4,
			roomsMax: 4
		});
		expect(withChipText(q({ roomsMin: 2 }), 'rooms', '3')).toMatchObject({
			roomsMin: 3,
			roomsMax: null
		});
		expect(withChipText(q({ roomsMax: 2 }), 'rooms', '3')).toMatchObject({
			roomsMin: null,
			roomsMax: 3
		});
	});

	it('keeps a room range a range', () => {
		expect(withChipText(q({ roomsMin: 2, roomsMax: 3 }), 'rooms', '3–4')).toMatchObject({
			roomsMin: 3,
			roomsMax: 4
		});
		expect(withChipText(q({ roomsMin: 2, roomsMax: 3 }), 'rooms', '5-2,5')).toMatchObject({
			roomsMin: 2.5,
			roomsMax: 5
		});
		expect(withChipText(q({ roomsMin: 2, roomsMax: 3 }), 'rooms', '2–x')).toBeNull();
	});
});

describe('chips', () => {
	it('lists a chip per filter and removes one at a time', () => {
		const query = q({ roomsMin: 2, roomsMax: 3, balcony: true, sort: 'rent' });
		expect(queryChips(query)).toEqual(['rooms', 'balcony', 'sort']);
		const fewer = withoutChip(query, 'rooms');
		expect(queryChips(fewer)).toEqual(['balcony', 'sort']);
		expect(hasQuery(withoutChip(withoutChip(fewer, 'balcony'), 'sort'))).toBe(false);
	});
});

describe('sortItems', () => {
	const item = (id: string, rent: number | null, size: number | null, seen: string) => ({
		id,
		listing: {
			id,
			rent_sek: rent,
			size_m2: size,
			first_seen_at: seen,
			status: 'new' as ListingStatusName
		}
	});
	const items = [
		item('a', 9000, 60, '2026-12-01'),
		item('b', null, 80, '2026-12-03'),
		item('c', 7000, null, '2026-12-02')
	];
	it('sorts by rent up, size and newest down, missing values last', () => {
		expect(sortItems(items, 'rent').map((i) => i.id)).toEqual(['c', 'a', 'b']);
		expect(sortItems(items, 'size').map((i) => i.id)).toEqual(['b', 'a', 'c']);
		expect(sortItems(items, 'newest').map((i) => i.id)).toEqual(['b', 'c', 'a']);
		expect(sortItems(items, 'score').map((i) => i.id)).toEqual(['a', 'b', 'c']);
	});
	it('keeps pinned listings first, whatever the order', () => {
		expect(sortItems(items, 'rent', new Set(['b'])).map((i) => i.id)).toEqual(['b', 'c', 'a']);
	});
});

describe('homes that ended', () => {
	it('come last in every order but the search’s own pins', () => {
		const item = (id: string, rent: number, status: ListingStatusName) => ({
			listing: { id, rent_sek: rent, size_m2: 50, first_seen_at: '2026-12-01', status }
		});
		const items = [
			item('no', 5000, 'declined'),
			item('a', 9000, 'new'),
			item('b', 7000, 'applied')
		];
		expect(sortItems(items, 'rent').map((i) => i.listing.id)).toEqual(['b', 'a', 'no']);
		expect(sortItems(items, 'rent', new Set(['no']))[0].listing.id).toBe('no');
	});
});

describe('guessWords', () => {
	it('tells words one letter apart', () => {
		for (const other of ['storgatn', 'storgattan', 'storgatin', 'storgatna', 'torgatan'])
			expect(oneLetterApart(other, 'storgatan'), other).toBe(true);
		for (const other of ['storgatan', 'storgat', 'stargatin'])
			expect(oneLetterApart(other, 'storgatan'), other).toBe(false);
	});

	const texts = ['Storgatan 3, Exempelstad, med hiss', 'Hamngatan 1', 'Hamngåtan 2'];
	const names = ['Storgatan 3', 'Hamngatan 1', 'Hamngåtan 2', null];

	it('reads a word no home mentions as the street it is close to', () => {
		expect(guessWords(['storgatn', 'hiss'], texts, names)).toEqual({
			words: ['storgatan', 'hiss'],
			guessed: [{ from: 'storgatn', to: 'storgatan' }]
		});
	});

	it('leaves words that match, short ones and those close to two names', () => {
		const words = ['storgatan', 'his', 'hamngitan', 'takterrass'];
		expect(guessWords(words, texts, names)).toEqual({ words, guessed: [] });
	});
});

describe('wordsMatch', () => {
	it('needs every word, in any case', () => {
		expect(wordsMatch('Ljus trea med DISKMASKIN och hiss', ['diskmaskin', 'hiss'])).toBe(true);
		expect(wordsMatch('Ljus trea med diskmaskin', ['diskmaskin', 'hiss'])).toBe(false);
	});
});
