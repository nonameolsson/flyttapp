import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '#lib/paraglide/runtime.js';
import {
	blankLabels,
	boxesAt,
	boxesCopy,
	boxesCopyKey,
	boxesEndKey,
	boxLabels,
	copiesWanted,
	dropKeptBoxes,
	dropOldBoxesCopies,
	hasKeptBoxes,
	keepBoxes,
	keepBoxesCopy,
	keptBoxesKey,
	labelsWanted,
	labelWaits,
	lostTexts,
	matchParts,
	nextNumber,
	noPendingBoxes,
	numberRanges,
	numbersAhead,
	openBox,
	parseBoxChange,
	parseKeptBoxes,
	roomBefore,
	roomChoices,
	searchBoxes,
	shownBoxes,
	withRooms,
	type BoxesCopy,
	type MovingBox,
	type PendingBoxes,
	withRows
} from './moving-boxes.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const box = (number: number, more: Partial<MovingBox> = {}): MovingBox => ({
	id: id(number),
	number,
	room: null,
	contents: null,
	fragile: false,
	heavy: false,
	open_first: false,
	updated_by: 'a',
	updated_at: '2027-02-08T10:00:00Z',
	out_at: null,
	out_by: null,
	in_at: null,
	in_by: null,
	done_as: null,
	done_at: null,
	done_by: null,
	damage: null,
	...more
});

const AT = '2027-03-01T10:00:00Z';
const shown = (rows: MovingBox[]) => shownBoxes(rows, noPendingBoxes());

function storage(entries: Record<string, string>) {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		removeItem: (key: string) => void map.delete(key)
	};
}

beforeEach(() => {
	void setLocale('sv', { reload: false });
});

describe('nextNumber', () => {
	it('goes on from the highest, never back to a removed box', () => {
		expect(nextNumber([])).toBe(1);
		expect(nextNumber([{ number: 1 }, { number: 7 }])).toBe(8);
	});

	it('takes the first gap when the highest is used', () => {
		expect(nextNumber([{ number: 1 }, { number: 3 }, { number: 999 }])).toBe(2);
	});
});

describe('roomChoices', () => {
	it('takes the floor plan’s rooms, and numbers those with one name', () => {
		expect(roomChoices([['Kök', 'Sovrum', 'sovrum', ' ']], 3)).toEqual({
			rooms: ['Kök', 'Sovrum 1', 'Sovrum 2', 'Förråd'],
			fromPlan: true
		});
	});

	it('counts a home drawn twice once, and storage once', () => {
		expect(roomChoices([['Kök', 'Förråd'], ['Kök']], 3).rooms).toEqual(['Kök', 'Förråd']);
	});

	it('has the rooms of a home of that size without a plan', () => {
		const { rooms, fromPlan } = roomChoices([[]], 2);
		expect(fromPlan).toBe(false);
		expect(rooms).toContain('Kök');
		expect(rooms.at(-1)).toBe('Förråd');
		expect(new Set(rooms).size).toBe(rooms.length);
	});
});

describe('withRooms', () => {
	it('adds what is missing, whatever the case', () => {
		expect(withRooms(['Kök'], ['kök', null, 'Garage', 'garage'])).toEqual(['Kök', 'Garage']);
	});
});

describe('searchBoxes', () => {
	const boxes = shown([
		box(1, { contents: 'Pärmar', heavy: true }),
		box(12, { room: 'Kök', contents: 'Vattenkokare\nmuggar' }),
		box(2, { room: 'Kök', contents: '12 glas', fragile: true })
	]);
	const numbers = (query: string) => searchBoxes(boxes, query).map((one) => one.number);

	it('finds a thing, a room and a mark', () => {
		expect(numbers('vattenkokare')).toEqual([12]);
		expect(numbers('kök')).toEqual([2, 12]);
		expect(numbers('kök ömtålig')).toEqual([2]);
		expect(numbers('cykelpump')).toEqual([]);
	});

	it('puts the box with that number first', () => {
		expect(numbers('12')).toEqual([12, 2]);
		expect(numbers('1')).toEqual([1, 2, 12]);
	});

	it('takes a box by the name the app gives it', () => {
		expect(numbers('låda 1')).toEqual([1]);
		expect(numbers('Låda 12')).toEqual([12]);
		expect(numbers('låda kök')).toEqual([2, 12]);
	});

	it('looks past a word’s ending when nothing has it', () => {
		expect(numbers('vattenkokaren')).toEqual([12]);
		expect(numbers('ömtåligt')).toEqual([2]);
	});

	it('finds books by one, without dots, and what became of a box', () => {
		const more = shown([
			box(3, { contents: 'Kokböcker' }),
			box(4, { damage: 'Glaset sprack', done_as: 'unpacked', done_at: AT, in_at: AT, out_at: AT })
		]);
		const found = (query: string) => searchBoxes(more, query).map((one) => one.number);
		expect(found('bok')).toEqual([3]);
		expect(found('kokbocker')).toEqual([3]);
		expect(found('trasig')).toEqual([4]);
		expect(found('sönder')).toEqual([4]);
		expect(found('uppackad')).toEqual([4]);
		expect(found('glaset')).toEqual([4]);
		expect(numbers('parmar')).toEqual([1]);
		expect(matchParts('Pärmar', 'parmar')).toEqual([{ text: 'Pärmar', hit: true }]);
	});

	it('shows all without a query', () => {
		expect(numbers('  ')).toEqual([1, 2, 12]);
	});
});

describe('parseBoxChange', () => {
	it('takes a new box with only its number', () => {
		expect(parseBoxChange({ type: 'box', id: id(1), number: 1 })).toEqual({
			ok: true,
			change: { type: 'box', id: id(1), number: 1 }
		});
	});

	it('clears empty text', () => {
		expect(parseBoxChange({ type: 'box', id: id(1), room: ' ', contents: '' })).toEqual({
			ok: true,
			change: { type: 'box', id: id(1), room: null, contents: null }
		});
	});

	it('refuses what is not a box', () => {
		for (const raw of [
			null,
			{ type: 'box', id: 'x' },
			{ type: 'other', id: id(1) },
			{ type: 'box', id: id(1), number: 0 },
			{ type: 'box', id: id(1), heavy: 'yes' },
			{ type: 'box', id: id(1), room: 'x'.repeat(61) }
		])
			expect(parseBoxChange(raw).ok).toBe(false);
	});

	it('never takes a personal identity number', () => {
		expect(parseBoxChange({ type: 'box', id: id(1), contents: 'Pärm 19811218-9876' })).toEqual({
			ok: false,
			problem: 'personnummer'
		});
	});
});

describe('parseBoxChange, ticks and tape', () => {
	const at = '2027-03-01T10:00:00.000Z';

	it('takes a tick, one taken back and a tape', () => {
		for (const change of [
			{ type: 'tick', what: 'box', id: id(1), end: 'out', at },
			{
				type: 'tick',
				what: 'piece',
				id: id(1),
				end: 'in',
				at: null,
				was: '2027-03-01T10:00:00.123456+00:00'
			},
			{ type: 'tape', id: id(1), tape: 'red' },
			{ type: 'tape', id: id(1), tape: null }
		])
			expect(parseBoxChange(change)).toEqual({ ok: true, change });
	});

	it('refuses what is not one', () => {
		for (const change of [
			{ type: 'tick', what: 'van', id: id(1), end: 'out', at },
			{ type: 'tick', what: 'box', id: id(1), end: 'up', at },
			{ type: 'tick', what: 'box', id: id(1), end: 'out' },
			{ type: 'tick', what: 'box', id: id(1), end: 'out', at: null, was: '2027",id.eq.1' },
			{ type: 'tape', id: id(1), tape: 'plaid' }
		])
			expect(parseBoxChange(change)).toEqual({ ok: false, problem: 'invalid' });
	});
});

describe('shownBoxes', () => {
	it('lays unsaved changes over the saved boxes, in order', () => {
		const boxes = shownBoxes([box(2, { room: 'Kök' }), box(1)], {
			boxes: {
				[id(2)]: { contents: 'Glas', fragile: true },
				[id(1)]: { remove: true },
				[id(3)]: { number: 3 },
				// The other member removed this one.
				[id(4)]: { heavy: true }
			},
			renumbered: {},
			lost: {},
			quick: {}
		});
		expect(
			boxes.map(({ number, room, contents, unsaved }) => [number, room, contents, unsaved])
		).toEqual([
			[2, 'Kök', 'Glas', true],
			[3, null, '', true]
		]);
	});
});

describe('openBox', () => {
	it('finds it by the id in a link or the number on a label', () => {
		const boxes = shown([box(1), box(12)]);
		expect(openBox(boxes, id(12))?.number).toBe(12);
		expect(openBox(boxes, '12')?.number).toBe(12);
		expect(openBox(boxes, '2')).toBeNull();
		expect(openBox(boxes, null)).toBeNull();
	});
});

describe('what is kept on the device', () => {
	const now = Date.parse('2027-02-08T10:00:00Z');
	const pending = {
		boxes: { [id(1)]: { number: 1 } },
		renumbered: { [id(2)]: 4 },
		lost: {},
		quick: {}
	};

	it('comes back until it is a month old', () => {
		const kept = keepBoxes(pending, now);
		expect(parseKeptBoxes(kept, now + 1000)).toEqual(pending);
		expect(parseKeptBoxes(kept, now + 31 * 24 * 60 * 60 * 1000)).toBeNull();
		expect(parseKeptBoxes('{', now)).toBeNull();
		expect(parseKeptBoxes(JSON.stringify({ at: now, boxes: [] }), now)).toBeNull();
	});

	it('is told per member and home, and dropped at sign-out', () => {
		const store = storage({
			[keptBoxesKey('a', 'l')]: keepBoxes(pending, now),
			[keptBoxesKey('b', 'l')]: keepBoxes(
				{ boxes: {}, renumbered: { x: 1 }, lost: {}, quick: {} },
				now
			),
			other: 'stays'
		});
		expect(hasKeptBoxes(store, 'a', 'l', now)).toBe(true);
		// Only a number to change on a box: nothing waits to be sent.
		expect(hasKeptBoxes(store, 'b', 'l', now)).toBe(false);
		dropKeptBoxes(store, 'old', now);
		expect(store.length).toBe(3);
		dropKeptBoxes(store, 'all', now);
		expect(store.length).toBe(1);
	});
});

describe('the copy on the phone', () => {
	const now = 1_800_000_000_000;
	const DAY = 24 * 60 * 60 * 1000;
	const copy = {
		listing: { id: 'home', title: 'Trea', address: null, type: null },
		boxes: {
			boxes: [box(1)],
			rooms: [],
			pieces: [],
			photos: [{ id: 'p', box_id: id(1), taken_at: AT, uploaded_by: null }]
		},
		moveOn: null,
		roomChoices: { rooms: ['Kök'], fromPlan: false },
		timeZone: 'Europe/Stockholm',
		members: { a: 'Alex', b: 'b@example.com' },
		userId: 'a'
	} as unknown as BoxesCopy;
	const key = boxesCopyKey('a', 'home');

	it('comes back without photos and email addresses', () => {
		const store = storage({ [key]: keepBoxesCopy(copy, now) });
		const kept = boxesCopy(store, 'home', now + DAY);
		expect(kept?.at).toBe(now);
		expect(kept?.copy.boxes.boxes).toEqual([box(1)]);
		expect(kept?.copy.boxes.photos).toEqual([]);
		expect(kept?.copy.members).toEqual({ a: 'Alex' });
		expect(boxesCopy(store, null, now)?.copy.listing.id).toBe('home');
		expect(boxesCopy(store, 'other', now)).toBeNull();
	});

	it('is not shown when it is too old or broken', () => {
		const text = keepBoxesCopy(copy, now);
		expect(boxesCopy(storage({ [key]: text }), 'home', now + 31 * DAY)).toBeNull();
		expect(boxesCopy(storage({ [key]: text.slice(0, 40) }), 'home', now)).toBeNull();
		const store = storage({ [key]: text });
		dropOldBoxesCopies(store, now + DAY);
		expect(store.length).toBe(1);
		dropOldBoxesCopies(store, now + 31 * DAY);
		expect(store.length).toBe(0);
	});

	it('goes at the sign-in page, and which home was ticked for at sign-out', () => {
		const store = storage({ [key]: keepBoxesCopy(copy, now), [boxesEndKey('a', 'home')]: 'in' });
		dropKeptBoxes(store, 'old', now);
		expect(store.length).toBe(1);
		dropKeptBoxes(store, 'all', now);
		expect(store.length).toBe(0);
	});

	it('is known by the address', () => {
		expect(boxesAt('/listings/home/move/boxes')).toBe('home');
		expect(boxesAt('/listings/home/move')).toBeNull();
	});
});

describe('labels', () => {
	it('say number, room and marks, never what is in the box', () => {
		const labels = boxLabels(
			[box(2, { room: 'Kök', contents: 'Vattenkokare', fragile: true }), box(1), box(9)],
			{
				wanted: (number) => number <= 2,
				locale: 'en',
				page: 'https://flyttapp.example/boxes',
				rooms: [{ id: id(1), name: 'kök', letter: 'K', tape: 'red' }],
				copies: 1
			}
		);
		expect(labels).toEqual([
			{
				number: 1,
				room: null,
				letter: null,
				tape: null,
				marks: [],
				url: 'https://flyttapp.example/boxes?box=1'
			},
			{
				number: 2,
				room: 'Kök',
				letter: 'K',
				tape: 'Red tape',
				marks: ['Fragile'],
				url: 'https://flyttapp.example/boxes?box=2'
			}
		]);
		expect(JSON.stringify(labels)).not.toContain('Vattenkokare');
	});

	it('wait for a room or a mark to be saved, not for the contents', () => {
		const waits = (change: object, box?: string) =>
			labelWaits({ boxes: { [id(1)]: change }, renumbered: {}, lost: {}, quick: {} }, box);
		expect(waits({ room: null })).toBe(true);
		expect(waits({ fragile: false }, id(1))).toBe(true);
		expect(waits({ number: 1 }, id(2))).toBe(false);
		expect(waits({ remove: true })).toBe(true);
		expect(waits({ contents: 'Glas', was: '' })).toBe(false);
	});

	it('are for the numbers in the fields, and never for all by a slip of the finger', () => {
		const numbers = (query: string) => {
			const asks = labelsWanted(new URLSearchParams(query));
			return 'wrong' in asks ? asks.wrong : [1, 5, 12, 14, 20].filter(asks.wanted);
		};
		expect(numbers('')).toEqual([1, 5, 12, 14, 20]);
		expect(numbers('from=12')).toEqual([12, 14, 20]);
		expect(numbers('from=14&to=5')).toEqual([5, 12, 14]);
		expect(numbers('from=5-12')).toEqual([5, 12]);
		expect(numbers('numbers=5,20')).toEqual([5, 20]);
		expect(numbers('from=12-')).toBe('from');
		expect(numbers('from=0')).toBe('from');
		expect(numbers('from=5-12&to=14')).toBe('from');
		expect(numbers('from=1&to=x')).toBe('to');
	});

	it('come twice, unless one is asked for', () => {
		expect(copiesWanted(new URLSearchParams(''))).toBe(2);
		expect(copiesWanted(new URLSearchParams('copies=1'))).toBe(1);
		const page = 'https://flyttapp.example/boxes';
		const numbers = blankLabels([4, 5], { page, copies: 2, locale: 'sv' }).map(
			(label) => label.number
		);
		expect(numbers).toEqual([4, 4, 5, 5]);
	});

	it('in advance skip the numbers that boxes have', () => {
		expect(numbersAhead('1', '3', [box(2)])).toEqual([1, 3, 4]);
		expect(numbersAhead('998', '5', [])).toEqual([998, 999]);
		for (const [from, count] of [
			['', '3'],
			['1', '0'],
			['1', '101'],
			['0', '3'],
			['1', 'x']
		])
			expect(numbersAhead(from, count, [])).toBeNull();
	});

	it('wait for a tape to be saved, not for a tick', () => {
		const tape = { ...noPendingBoxes(), quick: { a: { type: 'tape', id: id(1), tape: 'red' } } };
		const tick = {
			...noPendingBoxes(),
			quick: { a: { type: 'tick', what: 'box', id: id(1), end: 'out', at: null } }
		};
		expect(labelWaits(tape as PendingBoxes)).toBe(true);
		expect(labelWaits(tick as PendingBoxes)).toBe(false);
	});

	it('names many numbers in few words', () => {
		expect(numberRanges([3, 7, 8, 9, 12], 'sv')).toBe('3, 7–9 och 12');
	});
});

describe('roomBefore', () => {
	it('is the nearest box before with a room', () => {
		const boxes = [
			box(1, { room: 'Hall' }),
			box(4, { room: 'Kök' }),
			box(5),
			box(7, { room: 'Bad' })
		];
		expect(roomBefore(boxes, 6)).toEqual({ room: 'Kök', number: 4 });
		expect(roomBefore(boxes, 1)).toBeNull();
	});
});

describe('lostTexts', () => {
	const of = { number: 4, room: 'Kök', fragile: true, heavy: false, open_first: false };

	it('keeps a text whose box is gone, and nothing else', () => {
		const lost = lostTexts([box(1)], {
			boxes: {
				[id(1)]: { contents: 'Glas', was: '', of },
				[id(2)]: { contents: 'Böcker', was: '', of },
				[id(3)]: { number: 3, contents: 'Skor', was: '', of },
				[id(4)]: { remove: true },
				[id(5)]: { heavy: true },
				[id(6)]: { contents: ' ', was: 'Lampa', of }
			}
		});
		expect(lost).toEqual({ [id(2)]: { ...of, contents: 'Böcker' } });
	});
});

describe('matchParts', () => {
	const marked = (contents: string, query: string) =>
		matchParts(contents, query)
			.map(({ text, hit }) => (hit ? `[${text}]` : text))
			.join('');

	it('marks each match', () => {
		expect(marked('Kaffe\nkaffebryggare', 'kaffe')).toBe('[Kaffe] [kaffe]bryggare');
		expect(marked('Kaffebryggare', 'bryggaren')).toBe('Kaffe[bryggar]e');
		expect(marked('Glas', 'kök')).toBe('Glas');
	});

	it('starts just before a match that is far in', () => {
		const long = `${'Tallrikar och skålar i papper '.repeat(5)}vattenkokare och muggar`;
		expect(marked(long, 'vattenkokare')).toMatch(/^… .{5,30}\[vattenkokare\] och muggar$/);
	});
});

describe('what became of a box', () => {
	const id = '00000000-0000-4000-8000-000000000001';
	const at = '2027-03-02T10:00:00.000Z';

	it('is posted as one of the three, or opened again', () => {
		expect(parseBoxChange({ type: 'done', id, as: 'stored', at })).toEqual({
			ok: true,
			change: { type: 'done', id, as: 'stored', at }
		});
		expect(parseBoxChange({ type: 'done', id, as: null, at, was: at }).ok).toBe(true);
		expect(parseBoxChange({ type: 'done', id, as: 'lost', at }).ok).toBe(false);
		expect(parseBoxChange({ type: 'done', id, as: 'stored' }).ok).toBe(false);
	});

	it('has a note about what broke, without a personal identity number', () => {
		expect(parseBoxChange({ type: 'box', id, damage: ' Två glas ', damage_was: '' })).toEqual({
			ok: true,
			change: { type: 'box', id, damage: 'Två glas', damage_was: '' }
		});
		expect(parseBoxChange({ type: 'box', id, damage: '19900101-1239' })).toEqual({
			ok: false,
			problem: 'personnummer'
		});
	});
});

describe('withRows', () => {
	it('puts changed rows in place, and leaves the others and the order', () => {
		const shown = [
			{ id: 'a', n: 1 },
			{ id: 'b', n: 2 }
		];
		expect(
			withRows(shown, [
				{ id: 'b', n: 3 },
				{ id: 'c', n: 4 }
			])
		).toEqual([
			{ id: 'a', n: 1 },
			{ id: 'b', n: 3 }
		]);
		expect(withRows(shown)).toEqual(shown);
	});
});
