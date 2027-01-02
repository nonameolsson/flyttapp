import { describe, expect, it } from 'vitest';
import type { Point, Room } from '#lib/furniture.ts';
import { homeModel, type HomeModel, type Line } from '#lib/plan-model.ts';
import { balconyWalls, doorWalls, windowWalls, withNewBalcony } from '#lib/plan-openings.ts';
import {
	comparedFrom,
	comparePrompt,
	isDeclined,
	parseCompared,
	parseDeclined,
	placeSuggestion,
	type ComparedAnswerOfAi,
	type Suggestion
} from './plan-photos.ts';

// A drawing of 10 × 10 metres: a kitchen to the left of a living room, and a balcony above that.
const drawing = { drawingCm: 1000, ratio: 1 };
const KITCHEN: Room = { name: 'Kök', x1: 0.2, y1: 0.3, x2: 0.49, y2: 0.8 };
const LIVING: Room = { name: 'Vardagsrum', x1: 0.5, y1: 0.3, x2: 0.9, y2: 0.8 };
const BALCONY: Room = { name: 'Balkong', x1: 0.6, y1: 0.1, x2: 0.9, y2: 0.29 };
const window: Line = { x1: 0.9, y1: 0.45, x2: 0.9, y2: 0.6 };
const door: Point = { x: 0.495, y: 0.5 };
const plan = { rooms: [KITCHEN, LIVING, BALCONY], windows: [window], doors: [door] };
const photos = [{ key: 'https://example.com/1.jpg' }, { key: 'https://example.com/2.jpg' }];

type Difference = ComparedAnswerOfAi['differences'][number];
const difference = (more: Partial<Difference>): Difference => ({
	kind: 'window_missing',
	photo: 1,
	room: 1,
	side: 'left',
	along: 0.5,
	opening: null,
	...more
});
const read = (...differences: Partial<Difference>[]) =>
	comparedFrom({ compared: true, differences: differences.map(difference) }, plan, photos);

describe('comparePrompt', () => {
	it('numbers what is on the plan, in the pixels of the picture', () => {
		const text = JSON.stringify(
			comparePrompt(
				{ picture: new Uint8Array(1), mediaType: 'image/png', size: { width: 1000, height: 1000 } },
				plan,
				photos.map(({ key }) => ({ key, data: new URL(key) }))
			)
		);
		expect(text).toContain('1. Kök (200,300 to 490,800)');
		expect(text).toContain('1. 900,450 to 900,600');
		expect(text).toContain('1. 495,500');
		expect(text).toContain('Photo 2:');
	});
});

describe('comparedFrom', () => {
	it('puts what is missing on the side of its room', () => {
		expect(read({})).toEqual({
			found: [
				{
					kind: 'window_missing',
					photo: photos[0].key,
					at: { x: 0.2, y: 0.55 },
					room: { x: 0.345, y: 0.55 }
				}
			],
			unsure: false
		});
		expect(read({ side: 'bottom', along: 0 }).found[0].at).toEqual({ x: 0.2, y: 0.8 });
	});

	it('leaves out what names a photo, a room or an opening that is not there', () => {
		const wrong = [
			{ photo: 3 },
			{ photo: 0 },
			{ room: 9 },
			{ room: null },
			{ side: null },
			{ along: 1.5 },
			{ along: null },
			{ kind: 'window_extra', opening: 2 },
			{ kind: 'door_extra', opening: null }
		] as const;
		for (const one of wrong) expect(read(one)).toEqual({ found: [], unsure: true });
		expect(read({ photo: 3 }, {}).found).toHaveLength(1);
	});

	it('tells nothing differs from could not be compared', () => {
		expect(read()).toEqual({ found: [], unsure: false });
		expect(comparedFrom({ compared: false, differences: [difference({})] }, plan, photos)).toEqual({
			found: [],
			unsure: true
		});
	});

	it('asks about a mirrored plan alone, as everything else follows from it', () => {
		expect(read({}, { kind: 'mirrored', photo: 2 }).found).toMatchObject([
			{ kind: 'mirrored', photo: photos[1].key }
		]);
	});
});

describe('what is sent and kept', () => {
	it('reads back a comparison', () => {
		const kept = read({}, { kind: 'door_extra', opening: 1 });
		expect(parseCompared(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
		for (const bad of [null, {}, { found: [{}], unsure: false }, { found: [], unsure: 1 }])
			expect(parseCompared(bad)).toBeNull();
	});
	it('takes a no for a known kind and place only', () => {
		expect(parseDeclined({ kind: 'balcony', x: 0.123456, y: 0, note: 'x' })).toEqual({
			kind: 'balcony',
			x: 0.1235,
			y: 0
		});
		for (const bad of [null, { kind: 'wall', x: 0, y: 0 }, { kind: 'balcony', x: 9, y: 0 }])
			expect(parseDeclined(bad)).toBeNull();
	});
});

describe('isDeclined', () => {
	const { found } = read({});
	it('is the same suggestion from another photo, and no other', () => {
		expect(isDeclined(found[0], [{ kind: 'window_missing', x: 0.2, y: 0.6 }], drawing)).toBe(true);
		expect(isDeclined(found[0], [{ kind: 'window_missing', x: 0.2, y: 0.75 }], drawing)).toBe(
			false
		);
		expect(isDeclined(found[0], [{ kind: 'door_missing', x: 0.2, y: 0.6 }], drawing)).toBe(false);
	});
});

describe('placeSuggestion', () => {
	const place = (suggestion: Suggestion, now = plan) => {
		const home = homeModel(now.rooms, now.doors, 1000, 1, [], now.windows) as HomeModel;
		return placeSuggestion(
			suggestion,
			now,
			home,
			{
				window: windowWalls(home),
				door: doorWalls(home),
				balcony: (i) => {
					if (i !== null) return balconyWalls(home, i, drawing);
					const fresh = withNewBalcony(now.rooms, home, '', drawing);
					return balconyWalls(fresh.home, fresh.balcony, drawing);
				}
			},
			drawing
		);
	};
	const one = (more: Partial<Difference>) => read(more).found[0];

	it('puts a window on the wall it was seen on', () => {
		expect(place(one({}))).toMatchObject({ kind: 'window_missing', wall: { room: 0, side: 'x1' } });
	});
	it('does not ask about one that the plan has, also a bit off', () => {
		expect(place(one({ room: 2, side: 'right', along: 0.6 }))).toBeNull();
		expect(
			place(one({}), { ...plan, windows: [{ x1: 0.2, y1: 0.45, x2: 0.2, y2: 0.57 }] })
		).toBeNull();
	});
	it('does not put a window between two rooms', () => {
		expect(place(one({ side: 'right' }))).toBeNull();
	});
	it('puts a door between two rooms, unless there is one', () => {
		expect(place(one({ kind: 'door_missing', side: 'right', along: 0.9 }))).toMatchObject({
			wall: { side: 'x2' }
		});
		expect(place(one({ kind: 'door_missing', side: 'right', along: 0.4 }))).toBeNull();
	});
	it('takes away only what is still there', () => {
		const extra = one({ kind: 'window_extra', opening: 1 });
		expect(place(extra)).toEqual({ kind: 'window_extra', index: 0 });
		expect(place(extra, { ...plan, windows: [] })).toBeNull();
	});
	it('moves the balcony to another wall, and not to the one it is on', () => {
		expect(place(one({ kind: 'balcony', room: 2, side: 'right' }))).toMatchObject({
			balcony: 2,
			wall: { room: 1, side: 'x2' }
		});
		expect(place(one({ kind: 'balcony', room: 2, side: 'top', along: 0.6 }))).toBeNull();
	});
	it('adds a balcony that the plan lacks', () => {
		const without = { ...plan, rooms: [KITCHEN, LIVING] };
		expect(place(one({ kind: 'balcony', room: 2, side: 'top' }), without)).toMatchObject({
			balcony: null,
			wall: { side: 'z1' }
		});
	});
	it('asks nothing about a room that is gone', () => {
		expect(place(one({}), { ...plan, rooms: [LIVING] })).toBeNull();
	});
});
