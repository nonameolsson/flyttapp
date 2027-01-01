import { describe, expect, it } from 'vitest';
import type { Point, Room } from '#lib/furniture.ts';
import { homeModel, type HomeModel, type Line } from '#lib/plan-model.ts';
import {
	balconySpot,
	balconyWalls,
	doorOn,
	doorWalls,
	freeSpot,
	leftOut,
	marksOf,
	middleOf,
	middleOn,
	movedBalcony,
	parseDoorChanges,
	parseDoors,
	parseWindows,
	runsAlong,
	stepped,
	wallAt,
	wallOfBalcony,
	wallTowards,
	windowCm,
	windowOn,
	windowWalls,
	withBalcony,
	withNewBalcony,
	withRoomSides
} from './plan-openings.ts';

// A drawing of 10 × 10 metres, so that a share of 0.1 is a metre.
const drawing = { drawingCm: 1000, ratio: 1 };
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
const line = (x1: number, y1: number, x2: number, y2: number): Line => ({
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
const point = (x: number, y: number): Point => ({ x: x / 10, y: y / 10 });
const model = (rooms: Room[], doors: Point[] = [], windows: Line[] = [], closets: Room[] = []) =>
	homeModel(rooms, doors, 1000, 1, closets, windows) as HomeModel;
const sides = (walls: { room: number; side: string }[]) =>
	walls.map(({ room, side }) => `${room} ${side}`).sort();

/** A living room with a bedroom right of it, and a balcony left of the living room. */
const ROOMS = [
	room('Vardagsrum', 3, 3, 6, 7),
	room('Sovrum', 6.1, 3, 8, 7),
	room('Balkong', 1.5, 4, 2.9, 6)
];

describe('windowWalls', () => {
	it('has the walls with nothing, or a balcony, behind them', () => {
		expect(sides(windowWalls(model(ROOMS)))).toEqual(
			['0 x1', '0 z1', '0 z2', '1 x2', '1 z1', '1 z2'].sort()
		);
	});

	it('has only the part of a wall that no room is behind', () => {
		const home = model([room('Kök', 1, 1, 4, 7), room('Hall', 4.1, 1, 6, 3)]);
		expect(windowWalls(home).find(({ room, side }) => room === 0 && side === 'x2')).toMatchObject({
			from: 3,
			to: 7
		});
	});
});

describe('a window on a wall', () => {
	const home = model(ROOMS);
	const walls = windowWalls(home);

	it('snaps to the nearest wall, keeps its width and shows in 3D', () => {
		const at = point(4.4, 2.6);
		const wall = wallAt(walls, at, drawing)!;
		const made = windowOn(wall, at, 120, drawing);
		expect(made).toEqual(line(3.8, 3, 5, 3));
		expect(windowCm(made, drawing)).toBe(120);
		expect(model(ROOMS, [], [made]).panes).toMatchObject([{ window: 0, room: 0 }]);
	});

	it('stops at the end of the wall, and is never wider than it', () => {
		const wall = wallAt(walls, point(5.9, 2.8), drawing)!;
		expect(windowOn(wall, point(5.9, 2.8), 120, drawing)).toEqual(line(4.8, 3, 6, 3));
		expect(windowCm(windowOn(wall, point(5, 3), 900, drawing), drawing)).toBe(300);
	});

	it('shows wherever a wall is offered', () => {
		for (const wall of walls) {
			const made = windowOn(wall, middleOn(wall, drawing), 120, drawing);
			expect(model(ROOMS, [], [made]).panes, JSON.stringify(wall)).toHaveLength(1);
		}
	});

	it('is first put where nothing stands', () => {
		const spot = freeSpot(walls, [], 120, drawing)!;
		const next = freeSpot(walls, [spot.at], 120, drawing)!;
		expect(Math.hypot(next.at.x - spot.at.x, next.at.y - spot.at.y)).toBeGreaterThan(0.12);
	});
});

describe('a new balcony', () => {
	const rooms = ROOMS.slice(0, 2);
	const added = (doors: Point[], front: number | null, own = rooms) => {
		const home = model(own, doors);
		const made = withNewBalcony(own, home, 'Balkong', drawing);
		const spot = balconySpot(home, balconyWalls(made.home, made.balcony, drawing), front, drawing)!;
		return movedBalcony(made.rooms, made.home, made.balcony, spot.wall, spot.at, drawing);
	};

	it('comes outside the door that nothing is outside, and not the front one', () => {
		const made = added([point(7, 7.05), point(2.95, 5)], 0);
		expect(made.slice(0, 2)).toEqual(rooms);
		expect(made[2]).toMatchObject({ name: 'Balkong', x1: 0.14, y1: 0.35, x2: 0.29, y2: 0.65 });
	});

	it('comes on the longest free wall without such a door', () => {
		expect(added([point(7, 7.05)], 0)[2].name).toBe('Balkong');
	});

	it('is as deep outside the edge of the drawing as anywhere', () => {
		const atEdge = [room('Vardagsrum', 1, 3, 6, 7)];
		expect(added([point(0.95, 5)], null, atEdge)[1]).toEqual(room('Balkong', -0.6, 3.5, 0.9, 6.5));
		// The picture ends right at the wall.
		const cut = [room('Vardagsrum', 0.1, 3, 6, 7)];
		expect(added([point(0.05, 5)], null, cut)[1]).toEqual(room('Balkong', -1.5, 3.5, 0, 6.5));
	});
});

describe('a window towards a glazed room', () => {
	it.each(['Uterum', 'Inglasad balkong'])('shows towards "%s"', (name) => {
		const rooms = [ROOMS[0], room(name, 1.5, 4, 2.9, 6)];
		const home = model(rooms, [], [line(3, 4.5, 3, 5.5)]);
		expect(home.panes).toMatchObject([{ window: 0, room: 0, to: 1 }]);
	});
});

describe('a door on a wall', () => {
	it('can be between two rooms, and leads through it', () => {
		const wall = wallAt(doorWalls(model(ROOMS)), point(6.02, 5), drawing)!;
		const at = doorOn(wall, point(6.02, 5), 80, drawing);
		expect(model(ROOMS, [at]).passages).toMatchObject([{ door: 0, rooms: [0, 1] }]);
	});
});

describe('moving the balcony', () => {
	// Its door and a window beside it, and the bedroom's own window.
	const doors = [point(2.95, 4.5), point(6.05, 5)];
	const windows = [line(2.95, 5, 2.95, 5.8), line(8.1, 4, 8.1, 5)];
	const before = model(ROOMS, doors, windows);
	const moveTo = (to: string, at: Point) => {
		const wall = balconyWalls(before, 2, drawing).find(
			({ room, side }) => `${room} ${side}` === to
		)!;
		const rooms = movedBalcony(ROOMS, before, 2, wall, at, drawing);
		const after = model(rooms);
		const moved = withBalcony(before, after, 2, windows, doors, drawing);
		return { rooms, ...moved, home: model(rooms, moved.doors, moved.windows) };
	};

	it('offers the outer walls, also where the picture ends', () => {
		expect(sides(balconyWalls(before, 2, drawing))).toEqual(
			['0 x1', '0 z1', '0 z2', '1 x2', '1 z1', '1 z2'].sort()
		);
		const atEdge = [room('Kök', 0.2, 3, 5, 7), room('Balkong', 5.1, 4, 6, 6)];
		expect(sides(balconyWalls(model(atEdge), 1, drawing))).toContain('0 x1');
	});

	it.each(['1 x2', '0 z1', '0 z2', '1 z1', '1 z2', '0 x1'])(
		'takes its door and window along to %s',
		(to) => {
			const { rooms, doors: now, windows: panes, home } = moveTo(to, point(7, 5));
			const on = wallOfBalcony(home.floors, 2)!;
			expect(`${on.room} ${on.side}`).toBe(to);
			// As long along the new wall as it was along the old one.
			const { x1, x2, y1, y2 } = rooms[2];
			const [w, d] = [x2 - x1, y2 - y1];
			expect(to[2] === 'x' ? d : w).toBeCloseTo(0.2, 3);
			expect(to[2] === 'x' ? w : d).toBeCloseTo(0.14, 3);
			expect(home.passages.find(({ door }) => door === 0)?.rooms).toContain(2);
			expect(home.panes.find(({ window }) => window === 0)?.to).toBe(2);
			// What has nothing to do with the balcony stays.
			expect(now[1]).toEqual(doors[1]);
			expect(panes[1]).toEqual(windows[1]);
			expect(leftOut(home, panes, now)).toEqual({ windows: [], doors: [] });
		}
	);

	it('leaves nothing on the old wall', () => {
		const { home } = moveTo('1 x2', point(8, 5));
		for (const hole of [...home.passages, ...home.panes]) {
			expect(Math.abs(hole.x1 - 3)).toBeGreaterThan(0.2);
		}
	});

	it('takes the windows in a glazed balcony’s own front along', () => {
		const glazed = ROOMS.with(2, { ...ROOMS[2], name: 'Inglasad balkong' });
		const front = [line(1.45, 4.5, 1.45, 5.5)];
		const old = model(glazed, [], front);
		expect(old.panes).toMatchObject([{ room: 2 }]);
		const wall = balconyWalls(old, 2, drawing).find(
			({ side, room }) => side === 'z2' && room === 0
		)!;
		const rooms = movedBalcony(glazed, old, 2, wall, point(4.5, 7), drawing);
		const moved = withBalcony(old, model(rooms), 2, front, [], drawing);
		expect(middleOf(moved.windows[0]).y).toBeGreaterThan(0.84);
		expect(model(rooms, [], moved.windows).panes).toMatchObject([{ room: 2 }]);
	});
});

describe('leftOut', () => {
	it('names the windows and doors that are on no wall', () => {
		const windows = [line(3, 4, 3, 5), line(4, 5, 5, 5), line(6.05, 4, 6.05, 5)];
		const doors = [point(6.05, 5), point(4.5, 5)];
		expect(leftOut(model(ROOMS, doors, windows), windows, doors)).toEqual({
			windows: [1, 2],
			doors: [1]
		});
	});
});

describe('what is sent and kept', () => {
	it('reads windows and doors, and refuses what is none', () => {
		expect(parseWindows([line(1, 1, 2, 1)])).toEqual([line(1, 1, 2, 1)]);
		expect(parseWindows([line(1, 1, 1, 1)])).toBeNull();
		expect(parseWindows([{ x1: 0, y1: 0, x2: 2, y2: 0 }])).toBeNull();
		expect(parseWindows(null)).toBeNull();
		expect(parseDoors([])).toEqual([]);
		expect(parseDoors([{ x: 0.5 }])).toBeNull();
	});

	it('reads where a door was, and a width only when it was changed', () => {
		const was = point(1, 1);
		expect(parseDoorChanges([{ ...point(2, 2), was }])).toEqual([{ ...point(2, 2), was }]);
		expect(parseDoorChanges([{ ...point(2, 2), was: null, width_cm: 90 }])).toEqual([
			{ ...point(2, 2), was: null, width_cm: 90 }
		]);
		expect(parseDoorChanges([{ ...point(2, 2), was: null, width_cm: 5 }])).toBeNull();
		expect(parseDoorChanges([point(2, 2)])).toBeNull();
	});
});

describe('an arrow', () => {
	const home = model(ROOMS);
	const walls = windowWalls(home);
	const on = (wall: string) =>
		walls.find(({ room, side }) => `${room} ${side}` === wall) as (typeof walls)[number];

	it('runs along a wall, or across it', () => {
		expect(runsAlong(on('1 x2'), [0, 1])).toBe(true);
		expect(runsAlong(on('1 x2'), [-1, 0])).toBe(false);
		expect(runsAlong(on('0 z1'), [1, 0])).toBe(true);
	});
	it('goes to the next wall in its direction', () => {
		const from = point(8, 5);
		const left = wallTowards(walls, from, [-1, 0], drawing);
		expect(left && left.at.x < from.x).toBe(true);
		expect(wallTowards(walls, from, [1, 0], drawing)).toBeNull();
		const up = wallTowards(walls, from, [0, -1], drawing);
		expect(up && `${up.wall.room} ${up.wall.side}`).toBe('1 z1');
	});
	it('does not stop at the other side of the same wall', () => {
		const doors = doorWalls(home);
		const next = wallTowards(doors, point(6, 5), [1, 0], drawing);
		expect(next?.wall).toMatchObject({ room: 1, side: 'x2' });
	});
	it('moves as far on a drawing of any shape', () => {
		const moved = stepped({ x: 0.5, y: 0.5 }, [0, 1], 100, { drawingCm: 1000, ratio: 2 });
		expect(moved).toEqual({ x: 0.5, y: 0.7 });
	});
});

describe('marksOf', () => {
	const read = { windows: [line(8, 4, 8, 5)], doors: [point(3, 5)], rooms: ROOMS };
	const marks = (now: Partial<typeof read>, from = read) =>
		marksOf(from, { ...read, ...now }, model(ROOMS, read.doors).passages, drawing).map(
			({ kind, gone }) => `${kind}${gone ? ' gone' : ''}`
		);

	it('has nothing to say about a drawing that is right', () => {
		expect(marks({})).toEqual([]);
		expect(marks({ windows: [line(8, 4.05, 8, 5.05)] })).toEqual([]);
	});
	it('shows what is added, and crosses out what is removed', () => {
		expect(marks({ windows: [...read.windows, line(4, 3, 5, 3)] })).toEqual(['window']);
		expect(marks({ windows: [], doors: [] })).toEqual(['window gone', 'door gone']);
	});
	it('shows what is moved where it is, and where it is not', () => {
		expect(marks({ windows: [line(8, 5.5, 8, 6.5)] })).toEqual(['window gone', 'window']);
		// A little to the side it covers the old one.
		expect(marks({ windows: [line(8, 4.3, 8, 5.3)] })).toEqual(['window']);
		expect(marks({ windows: [line(8, 3.5, 8, 5.5)] })).toEqual(['window']);
	});
	it('shows a moved balcony, with its place among the rooms', () => {
		const rooms = ROOMS.with(2, room('Balkong', 8.1, 4, 9.5, 6));
		expect(marks({ rooms })).toEqual(['balcony gone', 'balcony']);
		expect(marksOf(read, { ...read, rooms }, [], drawing).at(-1)).toMatchObject({ room: 2 });
	});
	it('shows a balcony that AI did not read', () => {
		expect(marks({}, { ...read, rooms: ROOMS.slice(0, 2) })).toEqual(['balcony']);
	});
	it('leaves one alone that AI read under another name', () => {
		const rooms = ROOMS.with(2, { ...ROOMS[2], name: 'Uterum' });
		expect(marks({}, { ...read, rooms })).toEqual([]);
	});
	it('counts everything as the household’s without a reading', () => {
		expect(marks({}, { windows: [], doors: [], rooms: [] })).toEqual(['window', 'door']);
	});
});

describe('withRoomSides', () => {
	// Two rooms side by side with a door between them.
	const rooms = [room('Kök', 2, 2, 4.9, 5), room('Sovrum', 5.1, 2, 8, 5)];
	const windows = [line(8, 3, 8, 4), line(3, 2, 4, 2)];
	const doors = [point(5, 3), point(7, 5)];
	const after = (next: Room) => withRoomSides(rooms, 1, next, windows, doors, drawing);

	it('takes what is in an outer wall along with the wall', () => {
		const { windows: moved, doors: ways } = after(room('Sovrum', 5.1, 2, 7.5, 4));
		expect(moved[0]).toEqual(line(7.5, 3, 7.5, 4));
		expect(ways[1]).toEqual(point(7, 4));
	});
	it('leaves another room’s wall alone, and a door that two rooms share', () => {
		const { windows: moved, doors: ways } = after(room('Sovrum', 5.4, 2, 8, 5));
		expect(moved[1]).toBe(windows[1]);
		expect(ways[0]).toBe(doors[0]);
	});
	it('keeps a window inside a wall that is shortened', () => {
		expect(after(room('Sovrum', 5.1, 2, 8, 3.5)).windows[0]).toEqual(line(8, 2.5, 8, 3.5));
	});
	it('takes everything along with a room that is moved', () => {
		expect(after(room('Sovrum', 5.6, 3, 8.5, 6)).windows[0]).toEqual(line(8.5, 4, 8.5, 5));
	});
});
