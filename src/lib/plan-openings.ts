import {
	byDrawing,
	DOOR_CM,
	isByDrawing,
	MAX_ROOMS,
	OUTSIDE,
	tidyRoom,
	type Point,
	type Room
} from '#lib/furniture.ts';
import {
	DOOR_M,
	isBalcony,
	standsAt,
	WALL_MAX_M,
	type Flat,
	type HomeModel,
	type Line
} from '#lib/plan-model.ts';

/**
 * Windows, doors and the balcony as a member corrects them on a floor plan (issue #399, spec
 * 7.21). All of them stand on a wall: this finds the walls there are, puts a thing on the nearest
 * one, and moves a balcony with what leads to it. Only arithmetic, on the ground in metres as
 * `homeModel()` has it, and in shares of the drawing where it is saved.
 */

/** As many as are kept of each; AI gives half of it. */
export const MAX_OPENINGS = MAX_ROOMS * 2;
export const WINDOW_CM = { min: 30, max: 1000 };
/** As wide as a new one is, until a member says otherwise. */
export const NEW_WINDOW_CM = 120;

/** What the household has saved over AI's reading; null for what it has not changed. */
export type OwnOpenings = { windows: Line[] | null; doors: Point[] | null };

const listOf = <T>(value: unknown, read: (item: Record<string, unknown>) => T | null) => {
	if (!Array.isArray(value) || value.length > MAX_OPENINGS) return null;
	const items = (value as unknown[]).map((item) =>
		typeof item === 'object' && item !== null ? read(item as Record<string, unknown>) : null
	);
	return items.every((item) => item !== null) ? (items as T[]) : null;
};

/** Windows as they are sent and kept; null when they are not. */
export const parseWindows = (value: unknown): Line[] | null =>
	listOf(value, ({ x1, y1, x2, y2 }) => {
		if (!isByDrawing(x1) || !isByDrawing(y1) || !isByDrawing(x2) || !isByDrawing(y2)) return null;
		const [a, b] = [byDrawing({ x: x1, y: y1 }), byDrawing({ x: x2, y: y2 })];
		return a.x === b.x && a.y === b.y ? null : { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
	});

/** Doors as they are kept; null when they are not. */
export const parseDoors = (value: unknown): Point[] | null =>
	listOf(value, ({ x, y }) => (isByDrawing(x) && isByDrawing(y) ? byDrawing({ x, y }) : null));

/** A corrected door, where it was before, and its width when that was changed too. */
export type DoorChange = Point & { was: Point | null; width_cm?: number | null };

export const parseDoorChanges = (value: unknown): DoorChange[] | null =>
	listOf(value, ({ x, y, was, width_cm }) => {
		const [at] = parseDoors([{ x, y }]) ?? [];
		const before = was === null ? null : parseDoors([was])?.[0];
		if (!at || before === undefined) return null;
		if (width_cm === undefined) return { ...at, was: before };
		const isWidth =
			width_cm === null ||
			(Number.isInteger(width_cm) &&
				(width_cm as number) >= DOOR_CM.min &&
				(width_cm as number) <= DOOR_CM.max);
		return isWidth ? { ...at, was: before, width_cm: width_cm as number | null } : null;
	});

/** A row of `plan_correction`, as far as it is about windows and doors. */
export const ownOpenings = (
	row: { windows: unknown; doors: unknown } | null | undefined
): OwnOpenings => ({
	windows: parseWindows(row?.windows),
	doors: parseDoors(row?.doors)
});

/** AI's reading with the household's own windows and doors in place of its own. */
export const withOwn = <T extends { windows: Line[] | null; doors: Point[] }>(
	reading: T,
	own: OwnOpenings
): T => ({
	...reading,
	windows: own.windows ?? reading.windows,
	doors: own.doors ?? reading.doors
});

// ---- Walls ----

type Side = 'x1' | 'x2' | 'z1' | 'z2';
export const SIDES: readonly Side[] = ['x1', 'z1', 'x2', 'z2'];
/** A stretch of a room's wall that something can be on. */
export type Wall = { room: number; side: Side; at: number; from: number; to: number };
type Spot = { x: number; z: number };
export type Drawing = { drawingCm: number; ratio: number };

const acrossOf = (side: Side): 'x' | 'z' => (side[0] === 'x' ? 'x' : 'z');
const alongOf = (side: Side): 'x' | 'z' => (side[0] === 'x' ? 'z' : 'x');
const outOf = (side: Side) => (side[1] === '1' ? -1 : 1);

/** How thick the wall between a room and a moved balcony may be. */
const GAP_M = { min: 0.1, max: 0.3 };
/** A shorter stretch has no space for a window or a door. */
const LEAST_M = 0.3;

/** What is left of a room's side where none of `behind` is right outside it. */
function freeParts(floor: Flat, side: Side, behind: Flat[], reach: number): [number, number][] {
	const [across, along, out] = [acrossOf(side), alongOf(side), outOf(side)];
	const near = `${across}${out > 0 ? 1 : 2}` as const;
	const end = floor[`${along}2`];
	let start = floor[`${along}1`];
	const parts: [number, number][] = [];
	const stops = behind
		.filter((other) => {
			const gap = (other[near] - floor[side]) * out;
			return gap > -0.1 && gap <= reach;
		})
		.map((other): [number, number] => [other[`${along}1`], other[`${along}2`]])
		.sort((a, b) => a[0] - b[0]);
	for (const [from, to] of [...stops, [end, end] as const]) {
		const until = Math.min(from, end);
		if (until - start >= LEAST_M) parts.push([start, until]);
		start = Math.max(start, to);
	}
	return parts;
}

/** The home's floor by room, and the wardrobes that stand outside the rooms' own rectangles. */
function areasOf({ floors, extras, wardrobes }: HomeModel) {
	const isCloset = (area: Flat) =>
		wardrobes.some((row) =>
			(['x1', 'x2', 'z1', 'z2'] as const).every((at) => row[at] === area[at])
		);
	return {
		open: [
			...floors.map(({ x1, x2, z1, z2 }, room) => ({ x1, x2, z1, z2, room })),
			...extras.filter((extra) => !isCloset(extra))
		],
		closets: extras.filter(isCloset)
	};
}

const wallsOf = (
	areas: (Flat & { room: number })[],
	behind: (room: number) => Flat[],
	reach: number
): Wall[] =>
	areas.flatMap((area) =>
		SIDES.flatMap((side) =>
			freeParts(area, side, behind(area.room), reach).map(([from, to]) => ({
				room: area.room,
				side,
				at: area[side],
				from,
				to
			}))
		)
	);

/** The walls that daylight can come through: nothing with a roof is behind them. */
export function windowWalls(home: HomeModel): Wall[] {
	const { open, closets } = areasOf(home);
	const isLit = (room: number) => home.floors[room].outside || home.floors[room].glazed;
	const dark = [...open, ...closets].filter(({ room }) => !isLit(room));
	return wallsOf(
		open.filter(({ room }) => !home.floors[room].outside),
		() => dark,
		WALL_MAX_M
	);
}

/** The walls that a door can be in: all but those with a wardrobe behind them. */
export function doorWalls(home: HomeModel): Wall[] {
	const { open, closets } = areasOf(home);
	return wallsOf(open, () => closets, WALL_MAX_M);
}

/** A balcony at the drawing's edge is at least this deep, or there is no space for it there. */
const LEAST_DEEP_M = 0.4;

/**
 * The outer walls that a balcony can be moved to: nothing else is as near outside them as it is
 * deep, and it is not farther out than things are kept (`OUTSIDE`).
 */
export function balconyWalls(home: HomeModel, balcony: number, drawing: Drawing): Wall[] {
	const { open, closets } = areasOf(home);
	const others = [...open, ...closets].filter(({ room }) => room !== balcony);
	const { x1, x2, z1, z2 } = home.floors[balcony];
	return wallsOf(
		others.filter(({ room }) => !isBalcony(home.floors[room].name)),
		() => others,
		Math.min(x2 - x1, z2 - z1)
	).filter(({ side, at }) => {
		const wide = drawing.drawingCm / 100;
		const end = side[0] === 'x' ? wide : wide / drawing.ratio;
		return (outOf(side) > 0 ? end - at : at) + OUTSIDE * end >= GAP_M.min + LEAST_DEEP_M;
	});
}

/** A new balcony, until a member has given it its size. */
export const NEW_BALCONY_M = { long: 3, deep: 1.5 };
/** Farther than any wall: it stands nowhere until it is moved to one. */
const NOWHERE_M = 1_000;

/** An opening this near a room's side is in that wall, which may be drawn thicker than it is. */
const IN_WALL_M = 0.35;

/**
 * The windows and doors as they are once a room has other sides: what is in an outer wall of its own
 * goes with that wall. What is in another room's wall too stays, as that wall has not moved.
 */
export function withRoomSides(
	rooms: Room[],
	i: number,
	next: Room,
	windows: Line[],
	doors: Point[],
	drawing: Drawing
): { windows: Line[]; doors: Point[] } {
	const m = { x: drawing.drawingCm / 100, y: drawing.drawingCm / 100 / drawing.ratio };
	const sides = [
		['x', 'x1', 'y', 'y1', 'y2'],
		['x', 'x2', 'y', 'y1', 'y2'],
		['y', 'y1', 'x', 'x1', 'x2'],
		['y', 'y2', 'x', 'x1', 'x2']
	] as const;
	const offOf = (room: Room, at: Point, [across, side, along, from, to]: (typeof sides)[number]) =>
		at[along] >= room[from] && at[along] <= room[to]
			? Math.abs(at[across] - room[side]) * m[across]
			: Infinity;
	const shiftOf = (at: Point, line: Line = { x1: at.x, y1: at.y, x2: at.x, y2: at.y }): Point => {
		const still = { x: 0, y: 0 };
		const isElsewhere = rooms.some(
			(room, n) => n !== i && sides.some((side) => offOf(room, at, side) < IN_WALL_M)
		);
		if (isElsewhere) return still;
		const near = sides
			.map((side) => ({ side, off: offOf(rooms[i], at, side) }))
			.reduce((a, b) => (b.off < a.off ? b : a));
		if (near.off >= IN_WALL_M) return still;
		const [across, side, along, from, to] = near.side;
		const [low, high] = [line[from], line[to]].toSorted((a, b) => a - b);
		const [start, end] = [next[from] - rooms[i][from], next[to] - rooms[i][to]];
		// A room that is moved takes them along; one that is shortened keeps them inside its wall.
		const moved = Math.abs(start - end) < 1e-6 ? start : 0;
		const inside = Math.max(
			start - moved > 1e-6 ? next[from] - low - moved : -Infinity,
			Math.min(0, end - moved < -1e-6 ? next[to] - high - moved : 0)
		);
		return { ...still, [across]: next[side] - rooms[i][side], [along]: moved + inside };
	};
	return {
		windows: windows.map((line) => {
			const by = shiftOf(middleOf(line), line);
			const [a, b] = [
				byDrawing({ x: line.x1 + by.x, y: line.y1 + by.y }),
				byDrawing({ x: line.x2 + by.x, y: line.y2 + by.y })
			];
			return by.x === 0 && by.y === 0 ? line : { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
		}),
		doors: doors.map((at) => {
			const by = shiftOf(at);
			return by.x === 0 && by.y === 0 ? at : byDrawing({ x: at.x + by.x, y: at.y + by.y });
		})
	};
}

/** The home with one more balcony, to be moved to a wall with `movedBalcony()`. */
export function withNewBalcony(
	rooms: Room[],
	home: HomeModel,
	name: string,
	{ drawingCm, ratio }: Drawing
): { rooms: Room[]; home: HomeModel; balcony: number } {
	const { long, deep } = NEW_BALCONY_M;
	const share = 100 / drawingCm;
	return {
		rooms: [...rooms, { name, x1: 0, y1: 0, x2: long * share, y2: deep * share * ratio }],
		home: {
			...home,
			floors: [
				...home.floors,
				{
					name,
					outside: true,
					glazed: false,
					x1: NOWHERE_M,
					x2: NOWHERE_M + long,
					z1: NOWHERE_M,
					z2: NOWHERE_M + deep
				}
			]
		},
		balcony: rooms.length
	};
}

/**
 * Where a new balcony most likely is: outside a door that leads out of the home and is not the
 * front one, else on the longest wall. Null when no wall has space outside it.
 */
export function balconySpot(
	home: HomeModel,
	walls: Wall[],
	front: number | null,
	drawing: Drawing
): { wall: Wall; at: Point } | null {
	for (const { door, rooms, x1, x2, z1, z2 } of home.passages) {
		if (door === front || !rooms.includes(null)) continue;
		const spot = { x: (x1 + x2) / 2, z: (z1 + z2) / 2 };
		const wall = nearestWall(walls, spot);
		if (wall && distanceTo(wall, spot) <= WALL_MAX_M) return { wall, at: sharesAt(spot, drawing) };
	}
	return freeSpot(walls, [], NEW_BALCONY_M.long * 100, drawing);
}

/** Whether a wall is no farther than this from a point on the drawing. */
export const isNearWall = (wall: Wall, at: Point, m: number, drawing: Drawing) =>
	distanceTo(wall, metresAt(at, drawing)) <= m;

/** Where on a wall something this wide is, as near a spot as the wall lets it. */
function centreOn(wall: Wall, at: number, wide: number): { centre: number; wide: number } {
	const size = Math.min(wide, wall.to - wall.from);
	return {
		centre: Math.min(wall.to - size / 2, Math.max(wall.from + size / 2, at)),
		wide: size
	};
}

const distanceTo = (wall: Wall, spot: Spot) => {
	const along = spot[alongOf(wall.side)];
	return Math.hypot(
		spot[acrossOf(wall.side)] - wall.at,
		along - Math.min(wall.to, Math.max(wall.from, along))
	);
};

/** The wall nearest a spot; null in a home without any. */
export const nearestWall = (walls: Wall[], spot: Spot): Wall | null =>
	walls.reduce<Wall | null>(
		(best, wall) => (best && distanceTo(best, spot) <= distanceTo(wall, spot) ? best : wall),
		null
	);

const metresAt = (at: Point, { drawingCm, ratio }: Drawing) => standsAt(at, drawingCm, ratio);
const sharesAt = ({ x, z }: Spot, { drawingCm, ratio }: Drawing): Point =>
	byDrawing({ x: (x * 100) / drawingCm, y: (z * 100 * ratio) / drawingCm });

/** A place on a wall, in shares of the drawing. */
const spotOn = (wall: Wall, along: number, drawing: Drawing): Point =>
	sharesAt(wall.side[0] === 'x' ? { x: wall.at, z: along } : { x: along, z: wall.at }, drawing);

/** How wide a window is, in cm. */
export const windowCm = ({ x1, y1, x2, y2 }: Line, { drawingCm, ratio }: Drawing) =>
	Math.round(Math.max(Math.abs(x2 - x1) * drawingCm, (Math.abs(y2 - y1) * drawingCm) / ratio));

export const middleOf = ({ x1, y1, x2, y2 }: Line): Point => ({
	x: (x1 + x2) / 2,
	y: (y1 + y2) / 2
});

/** A window of this width on a wall, as near a point as there is wall for it. */
export function windowOn(wall: Wall, at: Point, cm: number, drawing: Drawing): Line {
	const { centre, wide } = centreOn(wall, metresAt(at, drawing)[alongOf(wall.side)], cm / 100);
	const [a, b] = [centre - wide / 2, centre + wide / 2].map((along) =>
		spotOn(wall, along, drawing)
	);
	return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

/** The middle of a door on a wall. */
export function doorOn(wall: Wall, at: Point, cm: number | null, drawing: Drawing): Point {
	const along = metresAt(at, drawing)[alongOf(wall.side)];
	return spotOn(wall, centreOn(wall, along, cm ? cm / 100 : DOOR_M).centre, drawing);
}

/** The middle of a stretch of wall. */
export const middleOn = (wall: Wall, drawing: Drawing): Point =>
	spotOn(wall, (wall.from + wall.to) / 2, drawing);

/** The nearest wall to a point on the drawing. */
export const wallAt = (walls: Wall[], at: Point, drawing: Drawing): Wall | null =>
	nearestWall(walls, metresAt(at, drawing));

/** A step to the right, down, left or up on the drawing. */
export type Way = readonly [x: number, y: number];
export const runsAlong = (wall: Wall, way: Way) => (alongOf(wall.side) === 'x') === (way[0] !== 0);

/** A point this far from another one. */
export function stepped(at: Point, way: Way, cm: number, { drawingCm, ratio }: Drawing): Point {
	const by = cm / drawingCm;
	return byDrawing({ x: at.x + way[0] * by, y: at.y + way[1] * by * ratio });
}

/**
 * The next wall in a direction, and the place on it nearest `from`; null when there is none. The
 * other side of the same wall is no step.
 */
export function wallTowards(
	walls: Wall[],
	from: Point,
	way: Way,
	drawing: Drawing
): { wall: Wall; at: Point } | null {
	const spot = metresAt(from, drawing);
	let best: { wall: Wall; along: number; cost: number } | null = null;
	for (const wall of walls) {
		const along = Math.min(wall.to, Math.max(wall.from, spot[alongOf(wall.side)]));
		const at = wall.side[0] === 'x' ? { x: wall.at, z: along } : { x: along, z: wall.at };
		const [x, z] = [at.x - spot.x, at.z - spot.z];
		const ahead = x * way[0] + z * way[1];
		const aside = Math.abs(x * way[1]) + Math.abs(z * way[0]);
		// What is mostly to the side is the next wall in another direction.
		if (ahead <= WALL_MAX_M || aside > ahead) continue;
		const cost = ahead + 3 * aside;
		if (!best || cost < best.cost) best = { wall, along, cost };
	}
	return best && { wall: best.wall, at: spotOn(best.wall, best.along, drawing) };
}

/** Where a balcony meets its wall, or a window is on it. */
export const nearestOn = (wall: Wall, at: Point, drawing: Drawing): Point =>
	spotOn(
		wall,
		Math.min(wall.to, Math.max(wall.from, metresAt(at, drawing)[alongOf(wall.side)])),
		drawing
	);

/** What a door covers of the drawing, across the way through it. */
export function doorBox(
	at: Point,
	cm: number | null,
	across: 'x' | 'z' | undefined,
	{ drawingCm, ratio }: Drawing
): Line {
	const half = (cm ?? DOOR_M * 100) / 2 / drawingCm;
	const [x, y] = across === 'x' ? [0, half * ratio] : [half, 0];
	return { x1: at.x - x, y1: at.y - y, x2: at.x + x, y2: at.y + y };
}

/** Where a new one is put until a member says where: the longest wall with nothing on it yet. */
export function freeSpot(
	walls: Wall[],
	taken: Point[],
	cm: number,
	drawing: Drawing
): { wall: Wall; at: Point } | null {
	const spots = taken.map((at) => metresAt(at, drawing));
	const options = walls
		.toSorted((a, b) => b.to - b.from - (a.to - a.from))
		.flatMap((wall) =>
			[0.5, 0.25, 0.75].map((share) => {
				const { centre } = centreOn(wall, wall.from + share * (wall.to - wall.from), cm / 100);
				const at = spotOn(wall, centre, drawing);
				const here = metresAt(at, drawing);
				const free = Math.min(...spots.map(({ x, z }) => Math.hypot(x - here.x, z - here.z)));
				return { wall, at, free };
			})
		);
	const clear = options.find(({ free }) => free > cm / 100 + 0.5);
	return clear ?? options.toSorted((a, b) => b.free - a.free)[0] ?? null;
}

// ---- The balcony ----

/** The wall that a balcony is on: the one it shares most of with a room; null when it is on none. */
export function wallOfBalcony(
	floors: HomeModel['floors'],
	balcony: number
): { room: number; side: Side; gap: number } | null {
	const own = floors[balcony];
	let best: { room: number; side: Side; gap: number; shared: number } | null = null;
	for (const [room, floor] of floors.entries()) {
		if (isBalcony(floor.name)) continue;
		for (const side of SIDES) {
			const [across, along, out] = [acrossOf(side), alongOf(side), outOf(side)];
			const gap = (own[`${across}${out > 0 ? 1 : 2}`] - floor[side]) * out;
			const shared =
				Math.min(own[`${along}2`], floor[`${along}2`]) -
				Math.max(own[`${along}1`], floor[`${along}1`]);
			if (gap < -0.3 || gap > WALL_MAX_M || shared <= 0 || (best && best.shared >= shared))
				continue;
			best = { room, side, gap, shared };
		}
	}
	return best;
}

/**
 * The balcony outside another wall, as long and as deep as it was: its long side goes along the
 * new wall when it did along the old one. `rooms` are in shares of the drawing.
 */
export function movedBalcony(
	rooms: Room[],
	home: HomeModel,
	balcony: number,
	wall: Wall,
	at: Point,
	drawing: Drawing
): Room[] {
	const own = home.floors[balcony];
	const [w, d] = [own.x2 - own.x1, own.z2 - own.z1];
	const now = wallOfBalcony(home.floors, balcony);
	const isAcross = now ? acrossOf(now.side) === 'x' : d > w;
	const [long, deep] = isAcross ? [d, w] : [w, d];
	const gap = Math.min(GAP_M.max, Math.max(GAP_M.min, now?.gap ?? GAP_M.min));
	// The same wall as drawn, and not as measured: the rooms are corrected afterwards.
	const room = rooms[wall.room];
	const drawn = [
		metresAt({ x: room.x1, y: room.y1 }, drawing),
		metresAt({ x: room.x2, y: room.y2 }, drawing)
	];
	const [across, along, out] = [acrossOf(wall.side), alongOf(wall.side), outOf(wall.side)];
	const isOwn = Math.abs(home.floors[wall.room][wall.side] - wall.at) < 1e-6;
	const edge = isOwn ? drawn[out > 0 ? 1 : 0][across] : wall.at;
	const spot = metresAt(at, drawing)[along];
	// A balcony longer than the wall sticks out as far at both its ends.
	const centre =
		long >= wall.to - wall.from
			? (wall.from + wall.to) / 2
			: Math.min(wall.to - long / 2, Math.max(wall.from + long / 2, spot));
	const [near, far] = [edge + out * gap, edge + out * (gap + deep)].sort((a, b) => a - b);
	const corner = (acrossAt: number, alongAt: number) =>
		sharesAt(across === 'x' ? { x: acrossAt, z: alongAt } : { x: alongAt, z: acrossAt }, drawing);
	const [a, b] = [corner(near, centre - long / 2), corner(far, centre + long / 2)];
	const moved = tidyRoom({ name: rooms[balcony].name, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
	// Off the drawing's edge there is no space for it.
	return moved ? rooms.with(balcony, moved) : rooms;
}

/** Things along a wall, moved as little as keeps them on it and apart. */
function apart<T extends { centre: number; wide: number }>(items: T[], from: number, to: number) {
	const total = items.reduce((sum, { wide }) => sum + wide, 0);
	const scale = Math.min(1, (to - from) / total);
	const row = items
		.map((item) => ({ ...item, wide: item.wide * scale }))
		.sort((a, b) => a.centre - b.centre);
	let start = from;
	for (const item of row) {
		item.centre = Math.max(item.centre, start + item.wide / 2);
		start = item.centre + item.wide / 2;
	}
	let end = to;
	for (const item of row.toReversed()) {
		item.centre = Math.min(item.centre, end - item.wide / 2);
		end = item.centre - item.wide / 2;
	}
	return row;
}

/** A balcony's own ends: along the wall it is on, and out from it. */
function frameOf(floors: HomeModel['floors'], balcony: number) {
	const wall = wallOfBalcony(floors, balcony);
	if (!wall) return null;
	const { side, room } = wall;
	const [across, along, out] = [acrossOf(side), alongOf(side), outOf(side)];
	const own = floors[balcony];
	const middle = (own[`${along}1`] + own[`${along}2`]) / 2;
	// Seen from inside the home, so that left stays left whichever way the balcony faces.
	const way = across === 'x' ? out : -out;
	const edge = floors[room][side];
	return {
		into: ({ x, z }: Spot) => {
			const [off, at] = across === 'x' ? [x, z] : [z, x];
			return { along: (at - middle) * way, out: (off - edge) * out };
		},
		back: (at: { along: number; out: number }): Spot => {
			const [off, place] = [edge + at.out * out, middle + at.along * way];
			return across === 'x' ? { x: off, z: place } : { x: place, z: off };
		},
		/** The stretch of wall that the balcony and its room share. */
		shared: [
			Math.max(own[`${along}1`], floors[room][`${along}1`]),
			Math.min(own[`${along}2`], floors[room][`${along}2`])
		]
			.map((at) => (at - middle) * way)
			.sort((a, b) => a - b)
	};
}

/**
 * The windows and doors after a balcony has been moved: those between it and the home, and those
 * in its own glass, are as far along the new wall as they were along the old one. `after` are the
 * rooms as they are now, in metres.
 */
export function withBalcony(
	before: HomeModel,
	after: HomeModel,
	balcony: number,
	windows: Line[],
	doors: (Point & { width_cm?: number | null })[],
	drawing: Drawing
): { windows: Line[]; doors: Point[] } {
	const [old, now] = [frameOf(before.floors, balcony), frameOf(after.floors, balcony)];
	const places = { windows: [...windows], doors: doors.map(({ x, y }): Point => ({ x, y })) };
	if (!old || !now) return places;
	const isHome = (room: number | null) => room !== null && room !== balcony;
	type Item = { kind: 'window' | 'door'; i: number; centre: number; wide: number };
	const between: Item[] = [];
	const own: (Item & { out: number; ends: Spot[] })[] = [];
	const middle = ({ x1, x2, z1, z2 }: Flat): Spot => ({ x: (x1 + x2) / 2, z: (z1 + z2) / 2 });
	const ends = (line: Line) => [
		metresAt({ x: line.x1, y: line.y1 }, drawing),
		metresAt({ x: line.x2, y: line.y2 }, drawing)
	];

	for (const pane of before.panes) {
		const isBetween = pane.to === balcony && pane.room !== balcony;
		if (!isBetween && pane.room !== balcony) continue;
		const { along, out } = old.into(middle(pane));
		const wide = pane.across === 'x' ? pane.z2 - pane.z1 : pane.x2 - pane.x1;
		const item: Item = { kind: 'window', i: pane.window, centre: along, wide };
		if (isBetween) between.push(item);
		else own.push({ ...item, out, ends: ends(windows[pane.window]) });
	}
	for (const passage of before.passages) {
		if (!passage.rooms.includes(balcony)) continue;
		const { along, out } = old.into(middle(passage));
		const wide = passage.across === 'x' ? passage.z2 - passage.z1 : passage.x2 - passage.x1;
		const item: Item = { kind: 'door', i: passage.door, centre: along, wide };
		if (passage.rooms.some(isHome)) between.push(item);
		else own.push({ ...item, out, ends: [] });
	}

	const line = (a: Spot, b: Spot): Line => {
		const [one, two] = [sharesAt(a, drawing), sharesAt(b, drawing)];
		return { x1: one.x, y1: one.y, x2: two.x, y2: two.y };
	};
	for (const { kind, i, centre, wide } of apart(between, now.shared[0], now.shared[1])) {
		if (kind === 'door') places.doors[i] = sharesAt(now.back({ along: centre, out: 0 }), drawing);
		else
			places.windows[i] = line(
				now.back({ along: centre - wide / 2, out: 0 }),
				now.back({ along: centre + wide / 2, out: 0 })
			);
	}
	for (const { kind, i, centre, out, ends } of own) {
		if (kind === 'door') places.doors[i] = sharesAt(now.back({ along: centre, out }), drawing);
		else {
			const [a, b] = ends.map((end) => now.back(old.into(end)));
			places.windows[i] = line(a, b);
		}
	}
	return places;
}

// ---- What could not be placed ----

/** The windows and doors that no wall is near enough for, by their place in their lists. */
export function leftOut(
	home: HomeModel,
	windows: readonly unknown[],
	doors: readonly unknown[]
): { windows: number[]; doors: number[] } {
	const placed = new Set(home.panes.map(({ window }) => window));
	const led = new Set(home.passages.map(({ door }) => door));
	return {
		windows: [...windows.keys()].filter((i) => !placed.has(i)),
		doors: [...doors.keys()].filter((i) => !led.has(i))
	};
}

// ---- What the drawing itself does not show ----

/** A correction as it is shown on the landlord's drawing, or what is no longer true on it. */
export type Mark = {
	kind: 'window' | 'door' | 'balcony';
	box: Line;
	gone: boolean;
	/** What a photo suggests, while a member is asked about it. */
	asked?: boolean;
	/** A moved balcony's place among the rooms. */
	room?: number;
};

type Shown = { windows: Line[]; doors: Point[]; rooms: Room[] };
/** Nearer than this it is where the drawing has it. */
const SAME_M = 0.15;
/** Farther than this from every other one, what the drawing has is not there. */
const GONE_M = 0.5;

/**
 * What differs between the drawing, as AI read it, and the household's corrections: the landlord's
 * picture stays as it was, so this is drawn over it. Without a reading all of it is the household's.
 */
export function marksOf(
	read: Shown,
	now: Shown,
	passages: HomeModel['passages'],
	drawing: Drawing
): Mark[] {
	const apartM = (a: Point, b: Point) => {
		const [one, two] = [metresAt(a, drawing), metresAt(b, drawing)];
		return Math.hypot(one.x - two.x, one.z - two.z);
	};
	const isNear = (at: Point, all: Point[], m: number) => all.some((one) => apartM(at, one) < m);
	const middles = { read: read.windows.map(middleOf), now: now.windows.map(middleOf) };
	const windows = now.windows.flatMap((box, i): Mark[] =>
		read.windows.some(
			(line, n) =>
				apartM(middles.now[i], middles.read[n]) < SAME_M &&
				Math.abs(windowCm(line, drawing) - windowCm(box, drawing)) < SAME_M * 100
		)
			? []
			: [{ kind: 'window', box, gone: false }]
	);
	const noWindows = read.windows
		.filter((_, n) => !isNear(middles.read[n], middles.now, GONE_M))
		.map((box): Mark => ({ kind: 'window', box, gone: true }));
	const doors = now.doors.flatMap((at, i): Mark[] => {
		if (isNear(at, read.doors, SAME_M)) return [];
		const across = passages.find(({ door }) => door === i)?.across;
		return [{ kind: 'door', box: doorBox(at, null, across, drawing), gone: false }];
	});
	const noDoors = read.doors
		.filter((at) => !isNear(at, now.doors, GONE_M))
		.map(({ x, y }): Mark => ({ kind: 'door', box: { x1: x, y1: y, x2: x, y2: y }, gone: true }));

	/** How much of two balconies is the same floor. */
	const shared = (a: Room, b: Room) => {
		const size = ({ x1, y1, x2, y2 }: Line) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
		const both = size({
			x1: Math.max(a.x1, b.x1),
			y1: Math.max(a.y1, b.y1),
			x2: Math.min(a.x2, b.x2),
			y2: Math.min(a.y2, b.y2)
		});
		return both / (size(a) + size(b) - both);
	};
	const boxOf = ({ x1, y1, x2, y2 }: Room): Line => ({ x1, y1, x2, y2 });
	const old = read.rooms.filter(({ name }) => isBalcony(name));
	const balconies = now.rooms.flatMap((room, i): Mark[] =>
		// A room that AI read under another name is on the drawing already.
		isBalcony(room.name) &&
		read.rooms.length > 0 &&
		read.rooms.every((one) => shared(one, room) < 0.7)
			? [{ kind: 'balcony', box: boxOf(room), gone: false, room: i }]
			: []
	);
	const noBalconies =
		balconies.length > 0
			? old
					.filter((one) =>
						now.rooms.every((room) => !isBalcony(room.name) || shared(one, room) < 0.4)
					)
					.map((one): Mark => ({ kind: 'balcony', box: boxOf(one), gone: true }))
			: [];
	// What is gone lies under what there is.
	return [...noBalconies, ...noWindows, ...noDoors, ...balconies, ...windows, ...doors];
}
