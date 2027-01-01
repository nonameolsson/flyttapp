import { describe, expect, it } from 'vitest';
import {
	endsTooEarly,
	hasBoxes,
	helperPage,
	helperRow,
	longerUntil,
	parseHelperLinkForm,
	suggestedUntil,
	whereTo
} from './helper-link.ts';
import type { HelperPayload } from './supabase/database.types.ts';

const box = (number: number, room: string | null, marks = {}) => ({
	number,
	room,
	fragile: false,
	heavy: false,
	...marks
});
const payload: HelperPayload = {
	boxes: [
		box(1, 'Kök', { fragile: true }),
		box(2, 'Sovrum 2'),
		box(3, null, { heavy: true }),
		box(12, 'kök')
	],
	rooms: [
		{ name: 'Kök', letter: 'K', tape: 'red' },
		{ name: 'Sovrum 2', letter: 'S2', tape: null }
	],
	plans: [
		{
			ratio: 2,
			// In the kitchen's outer wall, a little beside it.
			front: { x: 0.195, y: 0.3 },
			mirrored: false,
			rooms: [
				{ name: 'Kök', x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.6 },
				{ name: 'Sovrum', x1: 0.4, y1: 0.2, x2: 0.6, y2: 0.4 },
				{ name: 'Sovrum', x1: 0.4, y1: 0.4, x2: 0.6, y2: 0.6 }
			],
			furniture: [
				{ name: 'Säng', x: 0.5, y: 0.3 },
				{ name: 'Skrivbord', x: 0.5, y: 0.5 },
				{ name: 'Pall', x: 0.45, y: 0.5 },
				{ name: 'Pall', x: 0.55, y: 0.5 },
				{ name: 'Cykel', x: 0.9, y: 0.9 }
			]
		},
		{ ratio: null, front: null, mirrored: false, rooms: null, furniture: [] }
	]
};

describe('helperPage', () => {
	const page = helperPage(payload, 'sv');

	it('puts boxes and furniture in their rooms, those with a letter first', () => {
		expect(
			page.rooms.map(({ name, letter, boxes, furniture }) => [
				name,
				letter,
				boxes.map(({ number }) => number),
				furniture
			])
		).toEqual([
			['Kök', 'K', [1, 12], []],
			['Sovrum 2', 'S2', [2], ['Skrivbord', 'Pall', 'Pall']],
			['Sovrum 1', null, [], ['Säng']]
		]);
		expect(page.rooms[0].tape).toBe('Röd tejp');
		expect(helperPage(payload, 'en').rooms[0].tape).toBe('Red tape');
		expect(page.loose.map(({ number }) => number)).toEqual([3]);
	});

	it('lists the furniture by name with its room', () => {
		expect(page.furniture.map(({ name, count, room }) => [name, count, room.name])).toEqual([
			['Pall', 2, 'Sovrum 2'],
			['Skrivbord', 1, 'Sovrum 2'],
			['Säng', 1, 'Sovrum 1']
		]);
	});

	it('draws the rooms without the paper around them, with the labels’ letters', () => {
		expect(page.sketches).toHaveLength(1);
		const [{ ratio, rooms }] = page.sketches;
		expect(ratio).toBeCloseTo(2);
		expect(rooms.map(({ name, letter }) => [name, letter])).toEqual([
			['Kök', 'K'],
			['Sovrum 1', null],
			['Sovrum 2', 'S2']
		]);
		expect(rooms[0]).toMatchObject({ x1: 0, y1: 0, y2: 1 });
		expect(rooms[0].x2).toBeCloseTo(0.5);
	});

	it('marks the front door in the wall it is in', () => {
		const front = (at: { x: number; y: number } | null) =>
			helperPage({ ...payload, plans: [{ ...payload.plans[0], front: at }] }, 'sv').sketches[0]
				.front;
		expect(front({ x: 0.195, y: 0.3 })).toMatchObject({ x: 0, to: 'right', room: 'Kök' });
		expect(front({ x: 0.3, y: 0.61 })).toMatchObject({ y: 1, to: 'up', room: 'Kök' });
		expect(front({ x: 0.5, y: 0.2 })).toMatchObject({ y: 0, to: 'down', room: 'Sovrum 1' });
		// Beside an inner wall, but at the outer one.
		expect(front({ x: 0.6, y: 0.42 })).toMatchObject({ x: 1, to: 'left', room: 'Sovrum 2' });
		expect(front({ x: 0.9, y: 0.9 })).toBeNull();
		expect(front(null)).toBeNull();
	});

	it('asks for a number only when there are boxes', () => {
		expect(hasBoxes(page)).toBe(true);
		expect(hasBoxes(helperPage({ ...payload, boxes: [] }, 'sv'))).toBe(false);
		expect(hasBoxes(helperPage({ ...payload, boxes: [box(3, null)] }, 'sv'))).toBe(true);
	});

	it('works before anything is packed or drawn', () => {
		expect(helperPage({ boxes: [], rooms: [], plans: [] }, 'sv')).toEqual({
			rooms: [],
			loose: [],
			furniture: [],
			sketches: []
		});
	});
});

describe('a mirrored plan', () => {
	it('is drawn left to right, with the same things in the same rooms', () => {
		const plans = payload.plans.map((plan) => ({ ...plan, mirrored: true }));
		const [one, other] = [helperPage(payload, 'sv'), helperPage({ ...payload, plans }, 'sv')];
		expect(other.furniture.map(({ name, room }) => `${name} ${room.name}`).sort()).toEqual(
			one.furniture.map(({ name, room }) => `${name} ${room.name}`).sort()
		);
		const [kitchen] = one.sketches[0].rooms;
		const [flipped] = other.sketches[0].rooms;
		expect(flipped.x1).toBeCloseTo(1 - kitchen.x2, 5);
		expect(flipped.y1).toBeCloseTo(kitchen.y1, 5);
		// The front door is in the kitchen's outer wall, which is now to the right.
		expect(one.sketches[0].front).toMatchObject({ x: 0, to: 'right', room: 'Kök' });
		expect(other.sketches[0].front).toMatchObject({ x: 1, to: 'left', room: 'Kök' });
	});
});

describe('whereTo', () => {
	const page = helperPage(payload, 'sv');

	it('gives a number its room', () => {
		expect(whereTo(page, ' 12 ')?.room?.name).toBe('Kök');
		for (const typed of ['Låda 2', '#2', '2.', '2 kök', '002'])
			expect(whereTo(page, typed)?.room?.name).toBe('Sovrum 2');
		expect(whereTo(page, '3')).toMatchObject({ box: { heavy: true }, room: null });
	});

	it('knows a number without a box from no number', () => {
		for (const number of ['44', '1234'])
			expect(whereTo(page, number)).toEqual({ number, box: null, room: null });
		expect(whereTo(page, 'köket')).toEqual({ number: null, box: null, room: null });
		for (const typed of ['', ' ']) expect(whereTo(page, typed)).toBeNull();
	});
});

describe('how long a link works', () => {
	it('can be extended in its last days, once the move has come', () => {
		expect(longerUntil('2027-02-04', '2027-02-01', '2027-02-02')).toBe('2027-02-11');
		expect(longerUntil('2027-02-04', '2027-02-01', '2027-02-04')).toBe('2027-02-11');
		expect(longerUntil('2027-02-04', null, '2027-02-04')).toBe('2027-02-11');
		expect(longerUntil('2027-02-04', '2027-02-01', '2027-02-01')).toBeNull();
		expect(longerUntil('2027-02-04', '2027-02-05', '2027-02-04')).toBeNull();
		expect(longerUntil('2027-02-04', '2027-02-01', '2027-02-05')).toBeNull();
	});

	it('suggests three days after the move, within what is allowed', () => {
		expect(suggestedUntil('2031-05-10', '2031-05-01')).toBe('2031-05-13');
		expect(suggestedUntil('2031-08-01', '2031-05-01')).toBe('2031-05-31');
		expect(suggestedUntil('2031-04-01', '2031-05-01')).toBe('2031-05-01');
		expect(suggestedUntil(null, '2031-05-01')).toBe('2031-05-31');
	});

	it('says when a link stops before the move, and how far it can go', () => {
		const today = '2031-05-01';
		expect(endsTooEarly('2031-05-13', '2031-05-20', today)).toEqual({ extendTo: '2031-05-23' });
		expect(endsTooEarly('2031-05-13', '2031-08-01', today)).toEqual({ extendTo: null });
		expect(endsTooEarly('2031-05-13', '2031-05-13', today)).toBeUndefined();
		expect(endsTooEarly('2031-05-13', null, today)).toBeUndefined();
	});

	it('has a row on Flytten when a link works, or is of use', () => {
		const today = '2031-05-01';
		const row = (lastDays: string[], moveOn: string | null, toCarry = 3) =>
			helperRow(lastDays, { moveOn, toCarry, today });
		expect(row(['2031-05-04', '2031-05-13', '2031-04-30'], '2031-05-10')).toEqual({
			until: '2031-05-13',
			early: false
		});
		expect(row(['2031-05-01'], '2031-05-10', 0)).toEqual({ until: today, early: true });
		for (const near of ['2031-05-15', '2031-05-01', '2031-04-28'])
			expect(row(['2031-04-30'], near)).toBe('suggest');
		for (const far of ['2031-05-16', '2031-04-27', null]) expect(row([], far)).toBeNull();
		expect(row([], '2031-05-10', 0)).toBeNull();
	});

	it('takes a day from today and 30 days on', () => {
		const ok = (until: string) => {
			const form = new FormData();
			form.set('until', until);
			form.set('language', 'de');
			form.set('label', ' Kusinerna ');
			const parsed = parseHelperLinkForm(form, '2031-05-01');
			expect(parsed.values).toEqual({ until, language: 'sv', label: 'Kusinerna' });
			return parsed.ok;
		};
		expect(['2031-05-01', '2031-05-31'].map(ok)).toEqual([true, true]);
		expect(['2031-04-30', '2031-06-01', '', '2031-05-32', 'snart'].map(ok)).not.toContain(true);
	});
});
