import type { Furniture } from '#lib/furniture.ts';
import {
	clearOf,
	DOOR_M,
	heightOf,
	type Flat,
	type HomeModel,
	type Passage
} from './plan-model.ts';

/**
 * Whether a piece of furniture looks able to be carried to its room (spec 7.21): the way there
 * from the front door, its narrowest place, and a search for how the piece can be moved and
 * turned along it. Only arithmetic, in metres like plan-model.ts, on a grid laid over the home.
 * The other furniture is not counted, nor anything outside the front door.
 */

/** The side of a square in the grid. Everything read off a drawing is less exact than this. */
const CELL_M = 0.05;
/** Less to spare than this on a drawing says nothing for sure. */
const SPARE_M = 0.05;
/** Doors are taken to be this high; a piece on its end must pass under. */
export const DOOR_HIGH_CM = 200;
/** Outside the front door is taken to be free this far: the stairwell is not on the drawing. */
const LANDING_M = 3.2;
/** A piece can be turned in so many steps in half a turn. */
const TURNS = 24;

const HALL = /hall|entr[eé]|tambur|farstu|vestibul|kapprum|groventré|entrance|hallway/i;

type Spot = { x: number; z: number };

/** The rooms' floor that is a hall, or -1. */
const hallOf = ({ floors }: HomeModel) => floors.findIndex(({ name }) => HALL.test(name));

/** Leads out of the home, and not to a balcony. */
const leadsOut = ({ rooms }: Passage) => (rooms[0] === null) !== (rooms[1] === null);

/**
 * The door that is most likely the front one, by its place in the list of doors: one that leads
 * out from a hall, else from any room that is not a balcony. Null when no door does.
 */
export function likelyFront(home: HomeModel): number | null {
	const out = home.passages.filter(leadsOut).flatMap((passage) => {
		const room = home.floors[(passage.rooms[0] ?? passage.rooms[1])!];
		return room.outside || room.glazed ? [] : [{ passage, hall: HALL.test(room.name) }];
	});
	return (out.find(({ hall }) => hall) ?? out[0])?.passage.door ?? null;
}

/** The balcony or patio that a door leads to, and which side of the door it is on. */
function outsideOf({ floors }: HomeModel, { rooms }: Passage, goal: number) {
	for (const [i, side] of [
		[0, -1],
		[1, 1]
	] as const) {
		const room = rooms[i];
		if (room === null || room === goal) continue;
		if (floors[room].outside || floors[room].glazed) return { room, side };
	}
	return null;
}

/** A door that furniture may come in through: out of the home, or to a balcony or patio. */
export const comesIn = (home: HomeModel, passage: Passage) =>
	leadsOut(passage) || outsideOf(home, passage, -1) !== null;

/**
 * How much of a door is free when a wardrobe stands just inside it, and which room the wardrobe
 * is in: what passes must get between the wardrobe and the far side of the opening.
 */
function besideWardrobe(home: HomeModel, passage: Passage): { cm: number; room: number } | null {
	const [long, wide] = passage.across === 'x' ? (['x', 'z'] as const) : (['z', 'x'] as const);
	const [from, to] = [passage[`${wide}1`], passage[`${wide}2`]];
	let least: { cm: number; room: number } | null = null;
	for (const box of home.wardrobes) {
		if (!passage.rooms.includes(box.room)) continue;
		if (box[`${wide}1`] >= to - 1e-3 || box[`${wide}2`] <= from + 1e-3) continue;
		const deep = Math.max(
			0,
			box[`${long}1`] - passage[`${long}2`],
			passage[`${long}1`] - box[`${long}2`]
		);
		const off = (at: number) => Math.max(0, box[`${wide}1`] - at, at - box[`${wide}2`]);
		const cm = Math.round(Math.hypot(Math.max(off(from), off(to)), deep) * 100);
		if (!least || cm < least.cm) least = { cm, room: box.room };
	}
	return least;
}

type Grid = {
	wide: number;
	high: number;
	x: number;
	z: number;
	/** Which room each square is in; -1 where there is none. */
	room: Int16Array;
	/** Which door each square is in; -1 where there is none. */
	door: Int16Array;
	free: Uint8Array;
};

const middleOf = (box: Flat): Spot => ({ x: (box.x1 + box.x2) / 2, z: (box.z1 + box.z2) / 2 });

/** `goal` is the only balcony that counts as floor; null when they all do. */
function gridOf(home: HomeModel, front: Passage | null, goal: number | null): Grid {
	const [x, z] = [home.bounds.x1 - LANDING_M, home.bounds.z1 - LANDING_M];
	const wide = Math.ceil((home.bounds.x2 + LANDING_M - x) / CELL_M);
	const high = Math.ceil((home.bounds.z2 + LANDING_M - z) / CELL_M);
	const room = new Int16Array(wide * high).fill(-1);
	const door = new Int16Array(wide * high).fill(-1);
	const free = new Uint8Array(wide * high);
	/** Every square whose middle is in a box. */
	const fill = (box: Flat, set: (cell: number) => void) => {
		// A hair more, so that nothing is left between rooms that touch.
		const [x1, x2] = [box.x1 - 1e-3, box.x2 + 1e-3].map((at) => Math.round((at - x) / CELL_M));
		const [z1, z2] = [box.z1 - 1e-3, box.z2 + 1e-3].map((at) => Math.round((at - z) / CELL_M));
		for (let j = Math.max(0, z1); j < Math.min(high, z2); j++)
			for (let i = Math.max(0, x1); i < Math.min(wide, x2); i++) set(j * wide + i);
	};
	/** Where the way comes in from a balcony or patio, its floor and what is beyond it. */
	const yard = front && !leadsOut(front) ? outsideOf(home, front, goal ?? -1) : null;
	if (front && leadsOut(front)) {
		const side = front.rooms[0] === null ? -1 : 1;
		const at = middleOf(front);
		const half = LANDING_M / 2;
		fill(
			front.across === 'x'
				? {
						x1: side < 0 ? front.x1 - LANDING_M : front.x2,
						x2: side < 0 ? front.x1 : front.x2 + LANDING_M,
						z1: at.z - half,
						z2: at.z + half
					}
				: {
						z1: side < 0 ? front.z1 - LANDING_M : front.z2,
						z2: side < 0 ? front.z1 : front.z2 + LANDING_M,
						x1: at.x - half,
						x2: at.x + half
					},
			(cell) => (free[cell] = 1)
		);
	}
	for (const box of [...home.walls, ...home.windows, ...home.doors])
		fill(box, (cell) => (free[cell] = 0));
	const areas = [...home.floors.map((floor, i) => ({ ...floor, room: i })), ...home.extras];
	for (const area of areas) {
		// Nobody carries a sofa over the balcony, unless it is to stand there.
		const isOpen = goal === null || !home.floors[area.room].outside || area.room === goal;
		fill(area, (cell) => {
			room[cell] = area.room;
			free[cell] = isOpen ? 1 : 0;
		});
	}
	for (const passage of home.passages) {
		const isOpen = passage === front || !leadsOut(passage);
		fill(passage, (cell) => {
			// A door reaches a little past a thin wall, into the room or out of the home.
			if (room[cell] < 0) door[cell] = passage.door;
			if (room[cell] < 0) free[cell] = isOpen ? 1 : 0;
		});
	}
	if (front && yard) {
		const at = middleOf(front);
		const [half, floor] = [LANDING_M / 2, home.floors[yard.room]];
		const [long, wide] = front.across === 'x' ? (['x', 'z'] as const) : (['z', 'x'] as const);
		const near = yard.side < 0 ? floor[`${long}2`] : floor[`${long}1`];
		const box = {
			[`${long}1`]: yard.side < 0 ? near - LANDING_M : near,
			[`${long}2`]: yard.side < 0 ? near : near + LANDING_M,
			[`${wide}1`]: Math.max(floor[`${wide}1`], at[wide] - half),
			[`${wide}2`]: Math.min(floor[`${wide}2`], at[wide] + half)
		} as Flat;
		fill(box, (cell) => {
			if (room[cell] < 0 || room[cell] === yard.room) free[cell] = 1;
		});
	}
	for (const wardrobe of home.wardrobes) fill(wardrobe, (cell) => (free[cell] = 0));
	return { wide, high, x, z, room, door, free };
}

const cellAt = ({ wide, x, z }: Grid, at: Spot) =>
	Math.floor((at.z - z) / CELL_M) * wide + Math.floor((at.x - x) / CELL_M);
const spotAt = ({ wide, x, z }: Grid, cell: number): Spot => ({
	x: x + ((cell % wide) + 0.5) * CELL_M,
	z: z + (Math.floor(cell / wide) + 0.5) * CELL_M
});

/** How far each square is from the nearest that is not free, in squares and up to `most`. */
function clearance({ wide, high, free }: Grid, most: number): Float32Array {
	const far = new Float32Array(wide * high);
	for (let i = 0; i < far.length; i++) far[i] = free[i] ? most : 0;
	const near = (i: number, from: number, by: number) => {
		if (far[from] + by < far[i]) far[i] = far[from] + by;
	};
	for (let j = 1; j < high - 1; j++)
		for (let i = j * wide + 1; i < (j + 1) * wide - 1; i++) {
			near(i, i - 1, 1);
			near(i, i - wide, 1);
			near(i, i - wide - 1, Math.SQRT2);
			near(i, i - wide + 1, Math.SQRT2);
		}
	for (let j = high - 2; j > 0; j--)
		for (let i = (j + 1) * wide - 2; i > j * wide; i--) {
			near(i, i + 1, 1);
			near(i, i + wide, 1);
			near(i, i + wide + 1, Math.SQRT2);
			near(i, i + wide - 1, Math.SQRT2);
		}
	return far;
}

/** The way someone would walk: short, but in the middle of a hall rather than along its wall. */
function walk(grid: Grid, from: number, to: number): number[] | null {
	const { wide, high, free } = grid;
	const ROOMY = 0.6 / CELL_M;
	const far = clearance(grid, ROOMY);
	const cost = new Float32Array(wide * high).fill(Infinity);
	const before = new Int32Array(wide * high).fill(-1);
	const steps = [-1, 1, -wide, wide, -wide - 1, -wide + 1, wide - 1, wide + 1];
	// A square is put in the pile of its cost; what is found cheaper later is skipped there.
	const PILE = 0.5;
	const piles: number[][] = [];
	const put = (cell: number, value: number) => (piles[Math.floor(value / PILE)] ??= []).push(cell);
	cost[from] = 0;
	put(from, 0);
	for (let level = 0; level < piles.length; level++) {
		const pile = piles[level];
		if (!pile) continue;
		for (let k = 0; k < pile.length; k++) {
			const cell = pile[k];
			if (Math.floor(cost[cell] / PILE) !== level) continue;
			if (cell === to) {
				const way = [cell];
				while (before[way[way.length - 1]] >= 0) way.push(before[way[way.length - 1]]);
				return way.reverse();
			}
			for (const [i, step] of steps.entries()) {
				const next = cell + step;
				if (!free[next]) continue;
				const value =
					cost[cell] + (i < 4 ? 1 : Math.SQRT2) * (1 + (4 * (ROOMY - far[next])) / ROOMY);
				if (value >= cost[next]) continue;
				cost[next] = value;
				before[next] = cell;
				put(next, value);
			}
		}
	}
	return null;
}

/**
 * The way someone walks from one spot in the home to another, through its open doors, or null
 * when the drawing shows none all the way. Spots by a wall are taken to be just beside it.
 */
export function stroll(home: HomeModel, from: Spot, to: Spot): Spot[] | null {
	const grid = gridOf(home, null, null);
	const nearest = (at: Spot) => {
		const reach = Math.ceil(0.5 / CELL_M);
		const middle = cellAt(grid, at);
		let [best, least] = [-1, Infinity];
		for (let j = -reach; j <= reach; j++)
			for (let i = -reach; i <= reach; i++) {
				const cell = middle + j * grid.wide + i;
				if (!grid.free[cell]) continue;
				const spot = spotAt(grid, cell);
				const off = Math.hypot(spot.x - at.x, spot.z - at.z);
				if (off < least) [best, least] = [cell, off];
			}
		return best;
	};
	const [start, end] = [nearest(from), nearest(to)];
	const cells = start < 0 || end < 0 ? null : walk(grid, start, end);
	return cells && cells.map((cell) => spotAt(grid, cell));
}

/** Fewer points for the same line, none of them further than this from it. */
const SMOOTH_M = 0.08;
function simplified(points: Spot[]): Spot[] {
	if (points.length < 3) return points;
	const [a, b] = [points[0], points[points.length - 1]];
	const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
	const off = points.map((at) =>
		Math.abs(((b.x - a.x) * (at.z - a.z) - (b.z - a.z) * (at.x - a.x)) / long)
	);
	const most = off.reduce((best, value, i) => (value > off[best] ? i : best), 0);
	if (off[most] <= SMOOTH_M) return [a, b];
	return [...simplified(points.slice(0, most + 1)).slice(0, -1), ...simplified(points.slice(most))];
}

export type Narrow =
	| {
			kind: 'door';
			door: number;
			/** Of the opening that is free. */
			cm: number;
			at: Spot;
			measured: boolean;
			/** The room of the wardrobe that stands in front of a part of it. */
			wardrobe: number | null;
	  }
	| { kind: 'room'; room: number; cm: number; at: Spot };

export type Way = {
	/** From the front door, or from the hall when the drawing shows no such door. */
	from: 'door' | 'hall';
	points: Spot[];
	/** The doors it goes through, in order, the front one first. */
	doors: {
		passage: Passage;
		/** Of the opening that is free. */
		cm: number;
		measured: boolean;
		at: Spot;
		wardrobe: number | null;
	}[];
	/** Null also when it is only one of several doors that nobody has measured. */
	narrowest: Narrow | null;
	/** For the search: the grid and the squares of the way. */
	grid: Grid;
	cells: number[];
	goal: number;
};

/**
 * The way to a room, or null when the drawing shows no doors all the way there. `widths` has the
 * doors that the household has measured, by their place in the list of doors. `least` keeps the
 * way from doors narrower than that when there is another way.
 */
export function wayTo(
	home: HomeModel,
	goal: number,
	front: number | null,
	widths: ReadonlyMap<number, number>,
	least = 0
): Way | null {
	const door = home.passages.find((passage) => passage.door === front) ?? null;
	const hall = hallOf(home);
	if (!home.floors[goal] || (!door && hall < 0)) return null;
	const grid = gridOf(home, door, goal);
	const freeOf = (passage: Passage) => {
		const cm = widths.get(passage.door) ?? Math.round(DOOR_M * 100);
		const beside = besideWardrobe(home, passage);
		return beside && beside.cm < cm
			? { cm: beside.cm, wardrobe: beside.room }
			: { cm, wardrobe: null };
	};
	const cmOf = (passage: Passage) => freeOf(passage).cm;

	/** The free square of a room nearest the middle of its floor. */
	const inside = (room: number) => {
		const at = middleOf(clearOf(home.floors[room], home.wardrobes));
		let [best, least] = [-1, Infinity];
		for (let cell = 0; cell < grid.free.length; cell++) {
			if (grid.room[cell] !== room || !grid.free[cell]) continue;
			const spot = spotAt(grid, cell);
			const off = Math.hypot(spot.x - at.x, spot.z - at.z);
			if (off < least) [best, least] = [cell, off];
		}
		return best;
	};
	const start = door ? cellAt(grid, middleOf(door)) : inside(hall);
	const end = inside(goal);
	if (start < 0 || end < 0) return null;

	const narrow = new Set(
		home.passages.filter((passage) => cmOf(passage) < least).map((passage) => passage.door)
	);
	const without = {
		...grid,
		free: grid.free.map((free, cell) =>
			narrow.has(grid.door[cell]) && grid.door[cell] !== front ? 0 : free
		)
	};
	const cells = (narrow.size > 0 && walk(without, start, end)) || walk(grid, start, end);
	if (!cells) return null;

	const ids = [...new Set([...(door ? [door.door] : []), ...cells.map((cell) => grid.door[cell])])];
	const doors = ids.flatMap((id) => {
		const passage = home.passages.find((one) => one.door === id);
		if (!passage) return [];
		const measured = widths.has(id);
		return [{ passage, ...freeOf(passage), measured, at: middleOf(passage) }];
	});
	let narrowest: Narrow | null = null;
	for (const door of doors) if (!narrowest || door.cm < narrowest.cm) narrowest = narrowOf(door);
	for (const cell of cells) {
		const room = grid.room[cell];
		if (room < 0 || room === goal) continue;
		const cm = Math.round(Math.min(acrossAt(grid, cell, 1), acrossAt(grid, cell, grid.wide)) * 100);
		if (!narrowest || cm < narrowest.cm)
			narrowest = { kind: 'room', room, cm, at: spotAt(grid, cell) };
	}
	// One guess is no narrower than another.
	const guesses = doors.filter(({ measured, wardrobe }) => !measured && wardrobe === null);
	if (
		narrowest?.kind === 'door' &&
		guesses.some(({ passage }) => narrowest?.kind === 'door' && passage.door === narrowest.door) &&
		(guesses.length > 1 || doors.length === 1)
	)
		narrowest = null;
	return {
		from: door ? 'door' : 'hall',
		points: simplified(cells.map((cell) => spotAt(grid, cell))),
		doors,
		narrowest,
		grid,
		cells,
		goal
	};
}

const narrowOf = ({ passage, cm, at, measured, wardrobe }: Way['doors'][number]): Narrow => ({
	kind: 'door',
	door: passage.door,
	cm,
	at,
	measured,
	wardrobe
});

/**
 * The way as it is drawn: to where the piece stands, not only to its room, and no further than
 * to its side. Turned as on the drawing, in degrees.
 */
export function lineTo(
	{ grid, cells, goal, doors, points }: Way,
	{ x, z, wide, deep, turn }: Spot & { wide: number; deep: number; turn: number }
): Spot[] {
	let [end, least] = [-1, Infinity];
	for (let cell = 0; cell < grid.free.length; cell++) {
		if (grid.room[cell] !== goal || !grid.free[cell]) continue;
		const at = spotAt(grid, cell);
		const off = Math.hypot(at.x - x, at.z - z);
		if (off < least) [end, least] = [cell, off];
	}
	const through = new Set([-1, ...doors.map(({ passage }) => passage.door)]);
	const free = grid.free.map((is, cell) => (through.has(grid.door[cell]) ? is : 0));
	const walked = end < 0 ? null : walk({ ...grid, free }, cells[0], end);
	if (!walked) return points;
	const angle = (turn * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const under = walked.findIndex((cell) => {
		if (grid.room[cell] !== goal) return false;
		const at = spotAt(grid, cell);
		const [dx, dz] = [at.x - x, at.z - z];
		return (
			Math.abs(dx * cos + dz * sin) <= wide / 2 + CELL_M &&
			Math.abs(dz * cos - dx * sin) <= deep / 2 + CELL_M
		);
	});
	const line = under < 0 ? walked : walked.slice(0, Math.max(2, under));
	return simplified(line.map((cell) => spotAt(grid, cell)));
}

/** How far it is between what is not free on both sides of a square, one way across it. */
function acrossAt({ free }: Grid, cell: number, step: number): number {
	let [from, to] = [cell, cell];
	while (free[from - step]) from -= step;
	while (free[to + step]) to += step;
	return ((to - from) / step + 1) * CELL_M;
}

/** How a piece is held: as it stands, on its side, on its end, or laid down when it is tall. */
export type Pose = 'stands' | 'side' | 'end' | 'lying';
export type Carried = {
	/** With room to spare, with hardly any, or not at all. */
	level: 'ok' | 'tight' | 'no';
	pose: Pose;
	/** Where it stops: at a door that is too narrow, or where it cannot be turned. */
	stop: Narrow | { kind: 'turn'; room: number; at: Spot } | null;
	/** It would pass the door when tipped, but is then higher than the door. */
	high: boolean;
};

type Held = { pose: Pose; long: number; short: number };

/** The ways to hold a piece that pass under a door, the easiest first. */
export function posesOf(
	piece: Pick<Furniture, 'name' | 'width_cm' | 'depth_cm' | 'height_cm'>
): Held[] {
	const [long, short] = [piece.width_cm, piece.depth_cm].sort((a, b) => b - a);
	const height = heightOf(piece);
	const isTall = height > long;
	const held = (pose: Pose, up: number, a: number, b: number) =>
		up <= DOOR_HIGH_CM ? [{ pose, long: Math.max(a, b) / 100, short: Math.min(a, b) / 100 }] : [];
	return [
		...held('stands', height, long, short),
		...held(isTall ? 'lying' : 'side', short, long, height),
		...held(isTall ? 'lying' : 'end', long, short, height)
	];
}

const thinnest = (piece: Parameters<typeof posesOf>[0]) =>
	Math.min(piece.width_cm, piece.depth_cm, heightOf(piece));

/** The least that a door must let through for the piece to pass it, held so that it passes under. */
export function leastSide(piece: Parameters<typeof posesOf>[0]): number {
	const poses = posesOf(piece);
	if (poses.length === 0) return thinnest(piece);
	return Math.round(Math.min(...poses.map(({ short }) => short)) * 100);
}

/** Whether a piece looks able to be carried along a way. */
export function carry(way: Way, piece: Parameters<typeof posesOf>[0]): Carried {
	const poses = posesOf(piece);
	/** How far along the way it comes, held as well as can be; null when no door lets it through. */
	let furthest: number | null = null;
	for (const [level, spare] of [
		['ok', SPARE_M],
		['tight', 0]
	] as const) {
		for (const { pose, long, short } of poses) {
			if (way.doors.some(({ cm }) => cm / 100 < short + spare - 1e-9)) continue;
			// The grid and the drawing are no more exact than what is taken off here.
			const off = SPARE_M - spare;
			const reached = moves(way, long - off, short - off);
			if (reached === true) return { level, pose, stop: null, high: false };
			if (level === 'tight') furthest = Math.max(furthest ?? 0, reached);
		}
	}
	const tightest = way.doors.reduce<Way['doors'][number] | null>(
		(least, door) => (!least || door.cm < least.cm ? door : least),
		null
	);
	const no = { level: 'no', pose: 'stands', high: false } as const;
	if (furthest === null && tightest)
		return { ...no, stop: narrowOf(tightest), high: thinnest(piece) <= tightest.cm };
	// In the room before the door where it stops, or the first one when it does not come in.
	const seen = way.cells.slice(0, (furthest ?? 0) + 1).filter((cell) => way.grid.room[cell] >= 0);
	const cell = seen.at(-1) ?? way.cells.find((one) => way.grid.room[one] >= 0) ?? way.cells[0];
	return {
		...no,
		stop: { kind: 'turn', room: way.grid.room[cell], at: spotAt(way.grid, cell) }
	};
}

/** The squares that a turned piece covers, row by row, from its middle. */
function rowsOf(long: number, short: number, turn: number, wide: number) {
	const angle = (turn * Math.PI) / TURNS;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const [a, b] = [long / 2 / CELL_M, short / 2 / CELL_M];
	const reach = Math.ceil(a + b);
	const rows: { from: number; to: number; off: number }[] = [];
	for (let j = -reach; j <= reach; j++) {
		let [from, to] = [Infinity, -Infinity];
		for (let i = -reach; i <= reach; i++) {
			const along = Math.abs(i * cos + j * sin);
			const across = Math.abs(j * cos - i * sin);
			if (along > a || across > b) continue;
			from = Math.min(from, i);
			to = Math.max(to, i);
		}
		if (from <= to) rows.push({ from: j * wide + from, to: j * wide + to, off: Math.abs(j) });
	}
	// What sticks out the most meets a wall first.
	return rows.sort((one, two) => two.off - one.off);
}

/**
 * Whether a piece this long and wide can be moved from the front door until all of it is in the
 * room: every place and turn it can reach, one small step at a time. Otherwise how far along
 * the way it came.
 */
function moves(way: Way, long: number, short: number): true | number {
	const { grid, cells, goal } = way;
	const { wide, high, room, door } = grid;
	const least = short;
	const shut = new Set(way.doors.filter(({ cm }) => cm / 100 < least).map((d) => d.passage.door));
	/** How many squares to the left on the same row are not free, and are a door or outside. */
	const blocked = new Int32Array(wide * high + 1);
	const beyond = new Int32Array(wide * high + 1);
	for (let i = 0; i < wide * high; i++) {
		blocked[i + 1] = blocked[i] + (grid.free[i] && !shut.has(door[i]) ? 0 : 1);
		beyond[i + 1] = beyond[i] + (room[i] < 0 ? 1 : 0);
	}
	const shapes = Array.from({ length: TURNS }, (_, turn) => rowsOf(long, short, turn, wide));
	const margin = Math.ceil(long / 2 / CELL_M) + 1;
	const stands = (cell: number, turn: number) => {
		const [i, j] = [cell % wide, Math.floor(cell / wide)];
		if (i < margin || j < margin || i >= wide - margin || j >= high - margin) return false;
		for (const { from, to } of shapes[turn])
			if (blocked[cell + to + 1] !== blocked[cell + from]) return false;
		return true;
	};
	const arrived = (cell: number, turn: number) =>
		room[cell] === goal &&
		shapes[turn].every(({ from, to }) => beyond[cell + to + 1] === beyond[cell + from]);

	const seen = new Uint8Array(wide * high * TURNS);
	const reached = new Uint8Array(wide * high);
	const queue: number[] = [];
	const visit = (cell: number, turn: number) => {
		const state = cell * TURNS + turn;
		if (seen[state]) return;
		seen[state] = 1;
		if (!stands(cell, turn)) return;
		reached[cell] = 1;
		queue.push(state);
	};
	// It comes straight in through the front door. Without one it is somewhere in the hall.
	const first = way.doors[0]?.passage;
	if (way.from === 'door' && first) visit(cells[0], first.across === 'x' ? 0 : TURNS / 2);
	else for (let turn = 0; turn < TURNS; turn++) visit(cells[0], turn);
	for (let k = 0; k < queue.length; k++) {
		const turn = queue[k] % TURNS;
		const cell = (queue[k] - turn) / TURNS;
		if (arrived(cell, turn)) return true;
		visit(cell - 1, turn);
		visit(cell + 1, turn);
		visit(cell - wide, turn);
		visit(cell + wide, turn);
		visit(cell, (turn + 1) % TURNS);
		visit(cell, (turn + TURNS - 1) % TURNS);
	}
	let furthest = 0;
	for (const [i, cell] of cells.entries()) if (reached[cell]) furthest = i;
	return furthest;
}
