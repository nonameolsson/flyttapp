import { describe, expect, it } from 'vitest';
import { helperPage, parseHelperLinkForm, suggestedUntil, whereTo } from './helper-link.ts';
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
			rooms: [
				{ name: 'Kök', x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.6 },
				{ name: 'Sovrum', x1: 0.4, y1: 0.2, x2: 0.6, y2: 0.4 },
				{ name: 'Sovrum', x1: 0.4, y1: 0.4, x2: 0.6, y2: 0.6 }
			],
			furniture: [
				{ name: 'Säng', x: 0.5, y: 0.3 },
				{ name: 'Skrivbord', x: 0.5, y: 0.5 },
				{ name: 'Cykel', x: 0.9, y: 0.9 }
			]
		},
		{ ratio: null, rooms: null, furniture: [] }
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
			['Sovrum 2', 'S2', [2], ['Skrivbord']],
			['Sovrum 1', null, [], ['Säng']]
		]);
		expect(page.rooms[0].tape).toBe('Röd tejp');
		expect(helperPage(payload, 'en').rooms[0].tape).toBe('Red tape');
		expect(page.loose.map(({ number }) => number)).toEqual([3]);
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

	it('works before anything is packed or drawn', () => {
		expect(helperPage({ boxes: [], rooms: [], plans: [] }, 'sv')).toEqual({
			rooms: [],
			loose: [],
			sketches: []
		});
	});
});

describe('whereTo', () => {
	const page = helperPage(payload, 'sv');

	it('gives a number its room', () => {
		expect(whereTo(page, ' 12 ')?.room?.name).toBe('Kök');
		expect(whereTo(page, 'Låda 2')?.room?.name).toBe('Sovrum 2');
		expect(whereTo(page, '3')).toMatchObject({ box: { heavy: true }, room: null });
	});

	it('knows a number without a box from no number', () => {
		expect(whereTo(page, '44')).toEqual({ number: 44, box: null, room: null });
		for (const typed of ['', ' ', 'köket', '1234']) expect(whereTo(page, typed)).toBeNull();
	});
});

describe('how long a link works', () => {
	it('suggests three days after the move, within what is allowed', () => {
		expect(suggestedUntil('2031-05-10', '2031-05-01')).toBe('2031-05-13');
		expect(suggestedUntil('2031-08-01', '2031-05-01')).toBe('2031-05-31');
		expect(suggestedUntil('2031-04-01', '2031-05-01')).toBe('2031-05-01');
		expect(suggestedUntil(null, '2031-05-01')).toBe('2031-05-31');
	});

	it('takes a day from today and 30 days on', () => {
		const ok = (until: string) => {
			const form = new FormData();
			form.set('until', until);
			form.set('language', 'de');
			const parsed = parseHelperLinkForm(form, '2031-05-01');
			expect(parsed.values).toEqual({ until, language: 'sv' });
			return parsed.ok;
		};
		expect(['2031-05-01', '2031-05-31'].map(ok)).toEqual([true, true]);
		expect(['2031-04-30', '2031-06-01', '', '2031-05-32', 'snart'].map(ok)).not.toContain(true);
	});
});
