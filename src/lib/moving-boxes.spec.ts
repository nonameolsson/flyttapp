import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '#lib/paraglide/runtime.js';
import {
	boxLabels,
	dropKeptBoxes,
	hasKeptBoxes,
	keepBoxes,
	keptBoxesKey,
	labelRange,
	labelWaits,
	nextNumber,
	noPendingBoxes,
	openBox,
	parseBoxChange,
	parseKeptBoxes,
	roomChoices,
	searchBoxes,
	shownBoxes,
	withRooms,
	type MovingBox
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
	...more
});

const shown = (rows: MovingBox[]) => shownBoxes(rows, noPendingBoxes());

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
			renumbered: {}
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
	const pending = { boxes: { [id(1)]: { number: 1 } }, renumbered: { [id(2)]: 4 } };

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
			[keptBoxesKey('b', 'l')]: keepBoxes({ boxes: {}, renumbered: { x: 1 } }, now),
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

describe('labels', () => {
	it('say number, room and marks, never what is in the box', () => {
		const labels = boxLabels(
			[box(2, { room: 'Kök', contents: 'Vattenkokare', fragile: true }), box(1), box(9)],
			{ from: 1, to: 2, locale: 'en', page: 'https://flyttapp.example/boxes' }
		);
		expect(labels).toEqual([
			{ number: 1, room: null, marks: [], url: 'https://flyttapp.example/boxes?box=1' },
			{ number: 2, room: 'Kök', marks: ['Fragile'], url: 'https://flyttapp.example/boxes?box=2' }
		]);
		expect(JSON.stringify(labels)).not.toContain('Vattenkokare');
	});

	it('wait for a room or a mark to be saved, not for the contents', () => {
		const waits = (change: object, box?: string) =>
			labelWaits({ boxes: { [id(1)]: change }, renumbered: {} }, box);
		expect(waits({ room: null })).toBe(true);
		expect(waits({ fragile: false }, id(1))).toBe(true);
		expect(waits({ number: 1 }, id(2))).toBe(false);
		expect(waits({ remove: true })).toBe(true);
		expect(waits({ contents: 'Glas', was: '' })).toBe(false);
	});

	it('are for all boxes unless the address says which', () => {
		const range = (query: string) => labelRange(new URLSearchParams(query));
		expect(range('')).toEqual({ from: 1, to: 999 });
		expect(range('from=9&to=3')).toEqual({ from: 3, to: 9 });
		expect(range('from=x&to=')).toEqual({ from: 1, to: 999 });
	});
});
