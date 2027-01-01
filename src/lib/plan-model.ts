import { roomAt, type Furniture, type Place, type Point, type Room } from '#lib/furniture.ts';

/**
 * A home in 3D from the rooms on its floor plan (spec 7.21): where its floors, walls and
 * door openings are, how high each piece of furniture is likely to be, and where to look
 * from. Only arithmetic, in metres, with x to the right on the drawing and z down it;
 * `PlanModel.svelte` draws it.
 */

/** Something that lies flat on the ground, seen from above. */
export type Flat = { x1: number; z1: number; x2: number; z2: number };

export type Wardrobe = Flat & { room: number; front: 'x1' | 'x2' | 'z1' | 'z2' };

export type HomeModel = {
	/** One per room, in the same order. */
	floors: (Flat & { name: string; outside: boolean; glazed: boolean })[];
	/**
	 * Floor that belongs to a room (its place in the list) outside its rectangle: wardrobes
	 * along a wall, or the rest of a room that is not a rectangle.
	 */
	extras: (Flat & { room: number })[];
	/** Rows of built-in wardrobes, the room they open into and the side their doors are on. */
	wardrobes: Wardrobe[];
	/** `rail`: around a balcony or a patio, and so low. */
	walls: (Flat & { rail: boolean })[];
	/** Glass in the walls, with wall below and above it: windows, and around a glazed balcony. */
	windows: (Flat & { across: 'x' | 'z' })[];
	/** The floor in the door openings, with wall above it, and which way they lead through it. */
	doors: (Flat & { across: 'x' | 'z' })[];
	/** Where daylight comes in: windows, and doors to a balcony or a patio, which are of glass. */
	lights: Light[];
	/** Where one room leads to another: through a door, or where there is no wall. */
	ways: { x: number; z: number; rooms: [number, number] }[];
	/** Each door that is in a wall: its place in the list of doors, and the rooms before and after it. */
	passages: Passage[];
	/** Each window that has a place in a wall: its place in the list of windows. */
	panes: Pane[];
	bounds: Flat;
};

export type Passage = Flat & {
	across: 'x' | 'z';
	door: number;
	/** Null where it leads out of the home. */
	rooms: [number | null, number | null];
};

export type Pane = Flat & {
	across: 'x' | 'z';
	window: number;
	/** The room it lights, and the balcony or patio it looks out on, if any. */
	room: number;
	to: number | null;
};

export type Light = Flat & {
	across: 'x' | 'z';
	/** The rooms it lights, and which way out of each it is. */
	into: { room: number; out: 1 | -1 }[];
	/** The balcony or patio that it leads to, or looks out on. */
	to: number | null;
};
/** A straight line on the drawing, in shares of it. */
export type Line = { x1: number; y1: number; x2: number; y2: number };

/** An outer wall, which the drawing's rooms say nothing about. */
const OUTER_M = 0.15;
/** Rooms further apart than this have something else between them. */
export const WALL_MAX_M = 0.5;
/** Rooms closer than this are open to each other: AI lets their sides meet where there is no wall. */
const OPEN_M = 0.02;
/** As wide as every door is taken to be until a member has measured it. */
export const DOOR_M = 0.8;
/** The wall that is left where a room is made larger to reach the next. */
const INNER_M = 0.1;
/** Space no wider than this between two rooms is part of the home: wardrobes and a wall fit in it. */
const SPACE_MAX_M = 1;
/** So is wider space that a door leads to, but not a stairwell. */
const DOOR_SPACE_MAX_M = 2;
/** A door further than this from every wall belongs to none. */
const DOOR_REACH_M = 0.6;

const OUTSIDE = /balkong|uteplats|altan|terrass|loggia|veranda|balcony|patio|terrace/i;
/** A glazed balcony has walls up to its roof. */
const GLAZED = /inglas|glasad|glasver|glazed/i;
/** Rooms of glass that are called something else. */
const GLASS_ROOM = /uterum|vinterträdgård|conservatory|sun ?room/i;

/** A glazed balcony or an "uterum": daylight comes through it to the rooms behind it. */
export const isGlazed = (name: string) =>
	GLASS_ROOM.test(name) || (OUTSIDE.test(name) && GLAZED.test(name));
/** A balcony or a patio, which is open to the air. */
export const isOutside = (name: string) => OUTSIDE.test(name) && !isGlazed(name);
/** Any of them: what stands outside the home's outer wall. */
export const isBalcony = (name: string) => isOutside(name) || isGlazed(name);
const WET = /\b(bad|wc|dusch|toalett|tvätt|bath|shower|toilet)/i;
/** A bathroom, a toilet or a laundry, whose floor and walls differ from the rest of the home. */
export const isWetRoom = (name: string) => WET.test(name);

const inside = (box: Flat, x: number, z: number) =>
	x > box.x1 && x < box.x2 && z > box.z1 && z < box.z2;

const overlap = (a: Flat, b: Flat) =>
	a.x1 < b.x2 - 1e-6 && b.x1 < a.x2 - 1e-6 && a.z1 < b.z2 - 1e-6 && b.z1 < a.z2 - 1e-6;

/** The wall that fills the space between two rooms, where they are beside each other. */
function between(a: Flat, b: Flat): Flat | null {
	const x = [Math.max(a.x1, b.x1), Math.min(a.x2, b.x2)];
	const z = [Math.max(a.z1, b.z1), Math.min(a.z2, b.z2)];
	const isWall = (from: number, to: number) => from - to > OPEN_M && from - to <= WALL_MAX_M;
	if (z[1] > z[0] && isWall(x[0], x[1])) return { x1: x[1], x2: x[0], z1: z[0], z2: z[1] };
	if (x[1] > x[0] && isWall(z[0], z[1])) return { x1: x[0], x2: x[1], z1: z[1], z2: z[0] };
	return null;
}

/** `closed`: a wardrobe stands on all of it, so nobody walks there and it never grows. */
type Area = Flat & { room: number; closed?: boolean };

/**
 * What the rooms' rectangles leave out between them. A room is one rectangle, so the wardrobes
 * along its wall and the rest of an L-shaped room belong to none, and the home would fall apart
 * into pieces. Each such space goes to one of the rooms beside it, up to a wall by the other: a
 * door shows which side the wall is on, and without one the larger room gets it. Never a
 * bathroom, which is a rectangle more often than what is around it.
 */
function extrasOf(
	floors: HomeModel['floors'],
	doors: { x: number; z: number }[],
	closets: Area[]
): Area[] {
	const extras: Area[] = [];
	const areas: Area[] = [
		...floors.map(({ x1, x2, z1, z2 }, room) => ({ x1, x2, z1, z2, room })),
		...closets
	];
	const size = (room: number) =>
		(floors[room].x2 - floors[room].x1) * (floors[room].z2 - floors[room].z1);
	const isWet = ({ room }: Area) => isWetRoom(floors[room].name);

	/** The space from `a` on to `b`, right of it or below, and which of them gets it. */
	function space(a: Area, b: Area, across: 'x' | 'z') {
		const along = across === 'x' ? 'z' : 'x';
		const [near, far] = [a[`${across}2`], b[`${across}1`]];
		const gap = far - near;
		if (a.room === b.room || (a.closed && b.closed) || gap <= WALL_MAX_M || gap > DOOR_SPACE_MAX_M)
			return null;
		if (floors[a.room].outside && floors[b.room].outside) return null;
		const flat = (one: number, two: number, start: number, end: number): Flat =>
			across === 'x'
				? { x1: one, x2: two, z1: start, z2: end }
				: { z1: one, z2: two, x1: start, x2: end };
		// The widest part of it where nothing else stands between them.
		let [from, to] = [0, 0];
		let start = Math.max(a[`${along}1`], b[`${along}1`]);
		const last = Math.min(a[`${along}2`], b[`${along}2`]);
		const others = areas
			.filter((other) => start < last && overlap(other, flat(near, far, start, last)))
			.map((other) => [other[`${along}1`] - INNER_M, other[`${along}2`] + INNER_M])
			.sort((one, two) => one[0] - two[0]);
		for (const [stops, goesOn] of [...others, [last, last]]) {
			if (stops - start > to - from) [from, to] = [start, stops];
			start = Math.max(start, goesOn);
		}
		if (to - from < DOOR_M / 2) return null;
		const door = doors.find(
			(at) =>
				at[along] > from && at[along] < to && at[across] > near - 0.3 && at[across] < far + 0.3
		);
		if (!door && gap > SPACE_MAX_M) return null;
		const beside = (area: Area) => extras.some((extra) => extra.room === area.room);
		const order = (area: Area) => [
			Number(!area.closed),
			Number(!floors[area.room].outside),
			Number(!isWet(area)),
			Number(beside(area)),
			size(area.room)
		];
		const [ofA, ofB] = [order(a), order(b)];
		const differs = ofA.findIndex((value, i) => value !== ofB[i]);
		const first =
			door && !a.closed && !b.closed
				? door[across] - near > far - door[across]
				: differs < 0 || ofA[differs] > ofB[differs];
		const grows = first ? a : b;
		// What is outside a bathroom's door is another room's.
		if (isWet(grows)) return null;
		const [one, two] = first ? [near, far - INNER_M] : [near + INNER_M, far];
		// To the room's own corner when that is close, or a small notch is left there.
		const reach = (corner: number, end: number) =>
			Math.abs(corner - end) <= WALL_MAX_M &&
			!areas.some((other) =>
				overlap(other, flat(one, two, Math.min(corner, end), Math.max(corner, end)))
			)
				? corner
				: end;
		const box = flat(one, two, reach(grows[`${along}1`], from), reach(grows[`${along}2`], to));
		return { gap, door: !!door, extra: { ...box, room: grows.room } };
	}

	// One at a time, as each one is a neighbour to the next. A door is the surest, so it goes first.
	for (let left = floors.length * 4; left > 0; left--) {
		const [next] = areas
			.flatMap((a) => areas.flatMap((b) => [space(a, b, 'x') ?? [], space(a, b, 'z') ?? []].flat()))
			.sort((a, b) => Number(b.door) - Number(a.door) || a.gap - b.gap);
		if (!next) break;
		extras.push(next.extra);
		areas.push(next.extra);
	}
	return extras;
}

/** A wardrobe further than this from a room does not open into it. */
const CLOSET_REACH_M = 1;
/** A single wardrobe is about as wide as it is deep, so its sides say nothing. */
const SQUARE_M = 0.15;

/**
 * The rows of wardrobes as they stand: which room each opens into and which way it faces. One
 * that is drawn outside every room's rectangle also gets the floor it stands on (`ground`), as
 * that would be a hole in the home otherwise.
 */
function closetsOf(
	rows: (Flat & { name: string })[],
	floors: HomeModel['floors']
): { wardrobes: Wardrobe[]; ground: Area[] } {
	const wardrobes: Wardrobe[] = [];
	const ground: Area[] = [];
	const middleOf = (box: Flat) => [(box.x1 + box.x2) / 2, (box.z1 + box.z2) / 2] as const;
	const within = rows.map((row) => floors.findIndex((floor) => inside(floor, ...middleOf(row))));
	for (const [i, { name, ...row }] of rows.entries()) {
		const box: Flat = { ...row };
		if (within[i] >= 0) {
			// Its back is to the nearest wall along its depth, or to any when it is about square.
			const room = floors[within[i]];
			const longer = box.x2 - box.x1 - (box.z2 - box.z1);
			const [front] = (
				[
					['x2', box.x1 - room.x1, longer < SQUARE_M],
					['x1', room.x2 - box.x2, longer < SQUARE_M],
					['z2', box.z1 - room.z1, longer > -SQUARE_M],
					['z1', room.z2 - box.z2, longer > -SQUARE_M]
				] as const
			)
				.filter(([, , possible]) => possible)
				.reduce((nearest, side) => (side[1] < nearest[1] ? side : nearest));
			wardrobes.push({
				x1: Math.max(box.x1, room.x1),
				x2: Math.min(box.x2, room.x2),
				z1: Math.max(box.z1, room.z1),
				z2: Math.min(box.z2, room.z2),
				room: within[i],
				front
			});
			continue;
		}
		// The room it is said to open into, when that is beside it, else the nearest that is.
		const beside = floors.flatMap((floor, room) =>
			(['x', 'z'] as const).flatMap((across) => {
				const along = across === 'x' ? 'z' : 'x';
				const shared =
					Math.min(box[`${along}2`], floor[`${along}2`]) -
					Math.max(box[`${along}1`], floor[`${along}1`]);
				if (shared < (box[`${along}2`] - box[`${along}1`]) / 2) return [];
				const [before, after] = [
					box[`${across}1`] - floor[`${across}2`],
					floor[`${across}1`] - box[`${across}2`]
				];
				const gap = Math.max(before, after);
				if (gap > CLOSET_REACH_M) return [];
				const side: 1 | 2 = before > after ? 1 : 2;
				return [{ room, across, side, gap, named: floor.name === name }];
			})
		);
		const [to] = beside.sort((a, b) => Number(b.named) - Number(a.named) || a.gap - b.gap);
		if (!to) continue;
		// Up to its room, so that no wall is put between them, and clear of all other floors.
		const front: Wardrobe['front'] = `${to.across}${to.side}`;
		const edge = floors[to.room][`${to.across}${to.side === 1 ? 2 : 1}`];
		if (to.gap <= WALL_MAX_M) box[front] = edge;
		for (const other of [...floors, ...ground]) trim(box, other);
		if (box.x2 - box.x1 < INNER_M || box.z2 - box.z1 < INNER_M) continue;
		wardrobes.push({ ...box, room: to.room, front });
		ground.push({ ...box, room: to.room, closed: true });
	}
	return { wardrobes, ground };
}

/** Takes from a box what another one covers, from the side where that is least. */
function trim(box: Flat, other: Flat) {
	if (!overlap(box, other)) return;
	const cuts = [
		['x1', other.x2, other.x2 - box.x1],
		['x2', other.x1, box.x2 - other.x1],
		['z1', other.z2, other.z2 - box.z1],
		['z2', other.z1, box.z2 - other.z1]
	] as const;
	const [side, to] = cuts.reduce((least, cut) => (cut[2] < least[2] ? cut : least));
	box[side] = to;
}

/** The opening through the wall nearest a door or a window, or null when no wall is near. */
function opening(
	at: { x: number; z: number },
	rooms: Flat[],
	closets: Flat[],
	wide = DOOR_M,
	through?: 'x' | 'z'
): HomeModel['doors'][number] | null {
	let best: { off: number; hole: HomeModel['doors'][number] } | null = null;
	for (const room of rooms) {
		for (const side of ['x1', 'x2', 'z1', 'z2'] as const) {
			const across = side[0] as 'x' | 'z';
			if (through && through !== across) continue;
			const along = across === 'x' ? 'z' : 'x';
			const [from, to] = [room[`${along}1`], room[`${along}2`]];
			const middle = Math.min(to, Math.max(from, at[along]));
			const off = Math.hypot(at[across] - room[side], at[along] - middle);
			if (off > DOOR_REACH_M || (best && best.off <= off)) continue;
			const out = side[1] === '1' ? -1 : 1;
			// Through to the room behind, or through an outer wall.
			const depth = rooms.reduce((least, other) => {
				const gap = (other[`${across}${out < 0 ? 2 : 1}`] - room[side]) * out;
				const behind = middle >= other[`${along}1`] && middle <= other[`${along}2`];
				return other !== room && behind && gap >= 0 && gap <= WALL_MAX_M
					? Math.min(least, gap)
					: least;
			}, OUTER_M * 2);
			const half = Math.min(wide, to - from) / 2;
			const centre = Math.min(to - half, Math.max(from + half, middle));
			// A door never leads into a wardrobe, so it is in another wall.
			const isBlocked = [0.15, 0.3].some((past) => {
				const behind = room[side] + out * past;
				const spot = across === 'x' ? ([behind, centre] as const) : ([centre, behind] as const);
				return closets.some((closet) => inside(closet, ...spot));
			});
			if (isBlocked) continue;
			const [near, far] = [room[side], room[side] + out * depth].sort((a, b) => a - b);
			best = {
				off,
				hole:
					across === 'x'
						? { across, x1: near, x2: far, z1: centre - half, z2: centre + half }
						: { across, x1: centre - half, x2: centre + half, z1: near, z2: far }
			};
		}
	}
	return best && best.hole;
}

/** The room on one side of an opening: before it, or after it. */
function beside(hole: HomeModel['doors'][number], side: 1 | -1, rooms: Area[]): number | null {
	const PAST_M = 0.1;
	const [x, z] = [(hole.x1 + hole.x2) / 2, (hole.z1 + hole.z2) / 2];
	const found = rooms.find((room) =>
		hole.across === 'x'
			? inside(room, x + side * ((hole.x2 - hole.x1) / 2 + PAST_M), z)
			: inside(room, x, z + side * ((hole.z2 - hole.z1) / 2 + PAST_M))
	);
	return found?.room ?? null;
}

/** The rooms on both sides of an opening, or of the line where two rooms meet. */
function waysBetween(rooms: Area[], holes: HomeModel['doors']): HomeModel['ways'] {
	const ways: HomeModel['ways'] = [];
	for (const hole of holes) {
		const [from, to] = [beside(hole, -1, rooms), beside(hole, 1, rooms)];
		if (from === null || to === null || from === to) continue;
		const [x, z] = [(hole.x1 + hole.x2) / 2, (hole.z1 + hole.z2) / 2];
		ways.push({ x, z, rooms: [from, to] });
	}
	for (const [i, a] of rooms.entries()) {
		for (const [j, b] of rooms.entries()) {
			if (j <= i || a.room === b.room) continue;
			const x = [Math.max(a.x1, b.x1), Math.min(a.x2, b.x2)];
			const z = [Math.max(a.z1, b.z1), Math.min(a.z2, b.z2)];
			// Side by side for more than a wall's end, with nothing between them.
			const meet = (gap: number, along: number) => gap < 1e-3 && along > DOOR_M / 2;
			if (meet(x[0] - x[1], z[1] - z[0]) || meet(z[0] - z[1], x[1] - x[0])) {
				ways.push({ x: (x[0] + x[1]) / 2, z: (z[0] + z[1]) / 2, rooms: [a.room, b.room] });
			}
		}
	}
	return ways;
}

/** What an opening lets daylight into, or null when there is a room behind it that has a roof. */
function lightOf(
	hole: HomeModel['doors'][number],
	areas: Area[],
	floors: HomeModel['floors'],
	isDoor: boolean
): Light | null {
	const sides = [-1, 1] as const;
	const rooms = sides.map((side) => beside(hole, side, areas));
	const isOpen = (room: number | null) =>
		room !== null && (floors[room].outside || floors[room].glazed);
	const into = sides.flatMap((side, i) => {
		const room = rooms[i];
		// Behind the window is nothing that is drawn, or a balcony. A front door is no window.
		const out = rooms[1 - i];
		const lit = out === null ? !isDoor : isOpen(out);
		return room !== null && !floors[room].outside && lit ? [{ room, out: -side as 1 | -1 }] : [];
	});
	return into.length > 0 ? { ...hole, into, to: rooms.find(isOpen) ?? null } : null;
}

/** A wall as it is seen from inside a room, or what is left of it at a door or a window. */
export type WallFace = {
	room: number;
	/** Across which way the wall is, and where. */
	across: 'x' | 'z';
	at: number;
	from: number;
	to: number;
	/** Which way it looks: into the room. */
	into: 1 | -1;
	/** All of its height, or above a door, or below or above a window. */
	part: 'whole' | 'door' | 'sill' | 'head';
};

/** Every room's own side of its walls, so that each room can have its own colour. */
export function wallFaces({ floors, extras, walls, doors, windows }: HomeModel): WallFace[] {
	const areas: Area[] = [...floors.map((floor, room) => ({ ...floor, room })), ...extras];
	const parts = [
		...walls.filter(({ rail }) => !rail).map((box) => ({ ...box, part: 'whole' as const })),
		...doors.map((box) => ({ ...box, part: 'door' as const })),
		...windows.flatMap((box) => [
			{ ...box, part: 'sill' as const },
			{ ...box, part: 'head' as const }
		])
	];
	return areas.flatMap(({ room, ...floor }) =>
		(['x', 'z'] as const).flatMap((across) => {
			const along = across === 'x' ? 'z' : 'x';
			return ([1, -1] as const).flatMap((into) => {
				const at = floor[`${across}${into > 0 ? 1 : 2}`];
				return parts.flatMap((box) => {
					// The edges are rounded where the floors are not.
					if (Math.abs(box[`${across}${into > 0 ? 2 : 1}`] - at) > 1e-3) return [];
					const from = Math.max(floor[`${along}1`], box[`${along}1`]);
					const to = Math.min(floor[`${along}2`], box[`${along}2`]);
					return to - from > 1e-3 ? [{ room, across, at, from, to, into, part: box.part }] : [];
				});
			});
		})
	);
}

const UNIT_M = { least: 0.3, deepest: 1.3 };
/**
 * The kitchen's worktops on the ground (shares of the drawing), each kept inside its room.
 * One that is no worktop's size was misread and is left out.
 */
export function kitchenUnits(
	units: { x1: number; y1: number; x2: number; y2: number }[],
	{ floors }: HomeModel,
	drawingCm: number,
	ratio: number
): (Flat & { room: number })[] {
	return units.flatMap((unit) => {
		const [a, b] = [
			standsAt({ x: unit.x1, y: unit.y1 }, drawingCm, ratio),
			standsAt({ x: unit.x2, y: unit.y2 }, drawingCm, ratio)
		];
		const room = floors.findIndex((floor) => inside(floor, (a.x + b.x) / 2, (a.z + b.z) / 2));
		if (room < 0 || floors[room].outside) return [];
		const floor = floors[room];
		const box = {
			x1: Math.max(a.x, floor.x1),
			x2: Math.min(b.x, floor.x2),
			z1: Math.max(a.z, floor.z1),
			z2: Math.min(b.z, floor.z2)
		};
		const [w, d] = [box.x2 - box.x1, box.z2 - box.z1];
		const fits = Math.min(w, d) >= UNIT_M.least && Math.min(w, d) <= UNIT_M.deepest;
		return fits ? [{ ...box, room }] : [];
	});
}

const edges = (values: number[]) =>
	[...new Set(values.map((value) => Math.round(value * 1e4) / 1e4))].sort((a, b) => a - b);

/** The home as boxes, or null while it has no rooms. */
export function homeModel(
	rooms: Room[],
	doors: (Point & { width_cm?: number | null })[],
	drawingCm: number,
	ratio: number,
	closets: Room[] = [],
	glass: Line[] = []
): HomeModel | null {
	if (rooms.length === 0) return null;
	const wide = drawingCm / 100;
	const high = wide / ratio;
	const inMetres = ({ name, x1, y1, x2, y2 }: Room) => ({
		name,
		x1: x1 * wide,
		x2: x2 * wide,
		z1: y1 * high,
		z2: y2 * high
	});
	const floors = rooms.map((room) => ({
		...inMetres(room),
		outside: isOutside(room.name),
		glazed: isGlazed(room.name)
	}));
	const { wardrobes, ground } = closetsOf(closets.map(inMetres), floors);
	const at = doors.map(({ x, y }) => ({ x: x * wide, z: y * high }));
	const extras = extrasOf(floors, at, ground);
	/** Where one can walk, and so where a door can lead. */
	const open: Area[] = [...floors.map((floor, room) => ({ ...floor, room })), ...extras];
	const areas: Area[] = [...open, ...ground];
	const around = areas.map((room) => ({
		rail: floors[room.room].outside,
		glazed: floors[room.room].glazed,
		x1: room.x1 - OUTER_M,
		x2: room.x2 + OUTER_M,
		z1: room.z1 - OUTER_M,
		z2: room.z2 + OUTER_M
	}));
	const solid: (Flat & { rail: boolean; glazed?: boolean })[] = [...around];
	for (const [i, a] of areas.entries()) {
		for (const b of areas.slice(i + 1)) {
			const wall = between(a, b);
			const rail = floors[a.room].outside && floors[b.room].outside;
			if (wall) solid.push({ ...wall, rail });
		}
	}
	const passages = at.flatMap((door, i): Passage[] => {
		const { width_cm } = doors[i];
		const hole = opening(door, open, ground, width_cm ? width_cm / 100 : DOOR_M);
		return hole
			? [{ ...hole, door: i, rooms: [beside(hole, -1, open), beside(hole, 1, open)] }]
			: [];
	});
	const holes = passages.map(({ across, x1, x2, z1, z2 }) => ({ across, x1, x2, z1, z2 }));
	const shown = glass.flatMap((line, window) => {
		const [w, d] = [Math.abs(line.x2 - line.x1) * wide, Math.abs(line.y2 - line.y1) * high];
		const middle = { x: ((line.x1 + line.x2) / 2) * wide, z: ((line.y1 + line.y2) / 2) * high };
		const hole = opening(middle, open, [], Math.max(w, d), w > d ? 'z' : 'x');
		const light = hole && lightOf(hole, areas, floors, false);
		return light ? [{ light, window }] : [];
	});
	const panes = shown.map(({ light }) => light);

	// Every edge cuts the ground into cells, and each cell is one thing all over.
	const all = [...areas, ...solid, ...holes, ...panes];
	const xs = edges(all.flatMap((box) => [box.x1, box.x2]));
	const zs = edges(all.flatMap((box) => [box.z1, box.z2]));
	type Cell = 'wall' | 'rail' | 'door' | 'window' | null;
	const cellAt = (x: number, z: number): Cell => {
		if (areas.some((box) => inside(box, x, z))) return null;
		const here = solid.filter((box) => inside(box, x, z));
		if (here.length === 0) return null;
		if (holes.some((box) => inside(box, x, z))) return 'door';
		if (here.every((box) => box.rail)) return 'rail';
		const isGlass = here.every((box) => box.glazed) || panes.some((box) => inside(box, x, z));
		return isGlass ? 'window' : 'wall';
	};
	const rows = zs
		.slice(1)
		.map((z2, j) => xs.slice(1).map((x2, i) => cellAt((xs[i] + x2) / 2, (zs[j] + z2) / 2)));

	// As few boxes as easily found: each grows to the right, then down.
	const walls: HomeModel['walls'] = [];
	const windows: HomeModel['windows'] = [];
	const openings: HomeModel['doors'] = [];
	for (const [j, row] of rows.entries()) {
		for (let i = 0; i < row.length; i++) {
			const kind = row[i];
			if (!kind) continue;
			let right = i + 1;
			while (row[right] === kind) right++;
			let down = j + 1;
			while (rows[down]?.slice(i, right).every((cell) => cell === kind)) down++;
			for (const used of rows.slice(j, down)) used.fill(null, i, right);
			const box = { x1: xs[i], x2: xs[right], z1: zs[j], z2: zs[down] };
			if (kind === 'door') {
				const [x, z] = [(box.x1 + box.x2) / 2, (box.z1 + box.z2) / 2];
				const across = holes.find((hole) => inside(hole, x, z))?.across ?? 'x';
				openings.push({ ...box, across });
			} else if (kind === 'window') {
				windows.push({ ...box, across: box.x2 - box.x1 < box.z2 - box.z1 ? 'x' : 'z' });
			} else walls.push({ ...box, rail: kind === 'rail' });
		}
	}
	return {
		floors,
		extras: [...extras, ...ground.map(({ x1, x2, z1, z2, room }) => ({ x1, x2, z1, z2, room }))],
		wardrobes,
		walls,
		windows,
		lights: [...panes, ...holes.flatMap((hole) => lightOf(hole, areas, floors, true) ?? [])],
		doors: openings,
		ways: waysBetween(open, holes),
		passages,
		panes: shown.map(({ light: { across, x1, x2, z1, z2, into, to }, window }) => ({
			...{ across, x1, x2, z1, z2, window, to },
			room: into[0].room
		})),
		bounds: { x1: xs[0], x2: xs[xs.length - 1], z1: zs[0], z2: zs[zs.length - 1] }
	};
}

/** A box of a piece, with its middle from the piece's own and `up` from the floor to its underside. */
export type Part = {
	width: number;
	height: number;
	depth: number;
	x: number;
	up: number;
	z: number;
};

type Shape = 'rug' | 'bed' | 'sofa' | 'chair' | 'table' | 'lamp' | 'box';
/**
 * The first that a name matches, so a coffee table is not a sofa, nor a desk chair a desk.
 * Heights are the usual ones.
 */
const SHAPES: [RegExp, Shape, number][] = [
	[/matta|\brug\b|carpet/i, 'rug', 0.02],
	[/soffbord|coffee table/i, 'table', 0.45],
	[/nattduk|nattygs|sängbord|sidobord|bedside|nightstand|side table/i, 'box', 0.5],
	[/bordslamp|table lamp|desk lamp/i, 'box', 0.5],
	[/lampa|\blamp\b/i, 'lamp', 1.5],
	[/fåtölj|armchair/i, 'sofa', 0.8],
	[/stol(ar|en)?\b|chairs?\b/i, 'chair', 0.85],
	[/tvättmaskin|torktumlare|diskmaskin|washing machine|washer|dryer/i, 'box', 0.85],
	[/(köks|arbets|disk)bänk|workbench|counter/i, 'box', 0.9],
	[/\btv(?![a-zåäö])|bänk|bench|pall|stool|puff/i, 'box', 0.5],
	[/skåp|garderob|hylla|vitrin|kyl|frys|wardrobe|shel(f|ves)|bookcase|cabinet|fridge/i, 'box', 1.9],
	[/byrå|sideboard|skänk|drawers|dresser/i, 'box', 0.85],
	[/spegel|mirror/i, 'box', 1.7],
	[/bord|table|desk/i, 'table', 0.74],
	[/säng|\bbed\b|bäddmadrass/i, 'bed', 0.5],
	[/soffa|divan|sofa|couch/i, 'sofa', 0.8]
];
const ANY_HEIGHT_M = 0.75;
/** What a piece looks like and how high it is, by its name. */
export const shapeOf = (name: string): [Shape, number] => {
	const [, shape, height] = SHAPES.find(([words]) => words.test(name)) ?? [];
	return [shape ?? 'box', height ?? ANY_HEIGHT_M];
};

/** A rug is rolled up when it is carried. */
export const isRug = (name: string) => shapeOf(name)[0] === 'rug';
/** A piece's height in cm: as a member wrote it, else guessed from its name. */
export const heightOf = ({ name, height_cm }: Pick<Furniture, 'name' | 'height_cm'>) =>
	height_cm ?? Math.round(shapeOf(name)[1] * 100);

/** Whether 3D gives a piece a back, which is up on the drawing until the piece is turned. */
export const hasBack = (name: string) => ['bed', 'sofa', 'chair'].includes(shapeOf(name)[0]);

/**
 * A piece as a few boxes that look like what its name says, as high as the household has
 * written or as such a piece usually is. The back of a sofa, a chair and a bed is up on the drawing until it is turned.
 */
export function partsOf(
	piece: Pick<Furniture, 'name' | 'width_cm' | 'depth_cm' | 'height_cm'>
): Part[] {
	const [w, d] = [piece.width_cm / 100, piece.depth_cm / 100];
	const [shape, usual] = shapeOf(piece.name);
	const h = piece.height_cm ? piece.height_cm / 100 : usual;
	const whole = { width: w, depth: d, x: 0, z: 0 };
	const back = (height: number, thick: number): Part => ({
		width: w,
		height,
		depth: thick,
		x: 0,
		up: 0,
		z: (thick - d) / 2
	});
	const legs = (height: number, thick: number): Part[] =>
		[-1, 1].flatMap((x) =>
			[-1, 1].map((z) => ({
				width: thick,
				depth: thick,
				height,
				up: 0,
				x: (x * (w - thick)) / 2,
				z: (z * (d - thick)) / 2
			}))
		);
	const thin = Math.min(0.05, w / 4, d / 4);
	const [seat, top, shade] = [Math.min(0.42, h * 0.6), Math.min(0.04, h / 2), Math.min(0.3, h / 2)];
	switch (shape) {
		case 'bed': {
			// A bed that is written to be higher than this has a headboard.
			const mattress = Math.min(h, 0.6);
			const headboard = piece.height_cm ? h : 0.95;
			return [
				{ ...whole, height: mattress, up: 0 },
				...(headboard > mattress ? [back(headboard, Math.min(0.06, d / 4))] : []),
				{
					width: w * 0.85,
					depth: Math.min(0.45, d / 4),
					height: 0.1,
					up: mattress,
					x: 0,
					z: -d * 0.33
				}
			];
		}
		case 'sofa': {
			const arm = Math.min(0.15, w / 6);
			return [
				{ ...whole, height: Math.min(0.42, h * 0.6), up: 0 },
				back(h, Math.min(0.2, d / 3)),
				...[-1, 1].map((side) => ({
					width: arm,
					depth: d,
					height: Math.min(0.58, h * 0.8),
					up: 0,
					x: (side * (w - arm)) / 2,
					z: 0
				}))
			];
		}
		case 'chair':
			return [{ ...whole, height: 0.05, up: seat }, back(h, thin), ...legs(seat, thin)];
		case 'table':
			return [{ ...whole, height: top, up: h - top }, ...legs(h - top, thin)];
		case 'lamp': {
			const [foot, pole] = [0.7, 0.1].map((share) => ({
				...whole,
				width: Math.min(0.3, w) * share,
				depth: Math.min(0.3, d) * share
			}));
			return [
				{ ...foot, height: 0.03, up: 0 },
				{ ...pole, height: h - shade, up: 0 },
				{ ...whole, height: shade, up: h - shade }
			];
		}
		default:
			return [{ ...whole, height: h, up: 0 }];
	}
}

/** Where the middle of a piece is on the ground. */
export function standsAt({ x, y }: Point, drawingCm: number, ratio: number) {
	return { x: (x * drawingCm) / 100, z: (y * drawingCm) / 100 / ratio };
}

/** A piece shows while standing in a room only when it is in that room, or in what belongs to it. */
export function inRoom(
	place: Place,
	where: number,
	rooms: Room[],
	extras: HomeModel['extras'],
	drawingCm: number,
	ratio: number
): boolean {
	const room = roomAt(place, rooms);
	if (room) return room === rooms[where];
	const { x, z } = standsAt(place, drawingCm, ratio);
	return extras.some((extra) => extra.room === where && inside(extra, x, z));
}

/** How high the eyes of someone standing are. */
export const EYE_M = 1.6;
/** How far from the wall behind it the eye is. */
const BACK_M = 0.2;

export type Eye = { x: number; y: number; z: number };

/**
 * Where someone stands in a room to look a way (radians, 0 is up on the drawing and it grows
 * to the right): with their back to the wall, so that as much as possible is in front of them.
 */
export function eyeIn(room: Flat, heading: number): Eye {
	const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
	const half = (from: number, to: number) => Math.max(0, (to - from) / 2 - BACK_M);
	const reach = Math.min(
		half(room.x1, room.x2) / Math.max(Math.abs(dx), 1e-6),
		half(room.z1, room.z2) / Math.max(Math.abs(dz), 1e-6)
	);
	return {
		x: (room.x1 + room.x2) / 2 - dx * reach,
		y: EYE_M,
		z: (room.z1 + room.z2) / 2 - dz * reach
	};
}

/** The part of a room that no wardrobe along its walls stands on, to stand in. */
export function clearOf(room: Flat, wardrobes: Wardrobe[]): Flat {
	const clear = { x1: room.x1, x2: room.x2, z1: room.z1, z2: room.z2 };
	for (const wardrobe of wardrobes) {
		if (!overlap(clear, wardrobe)) continue;
		const { front } = wardrobe;
		const cut = {
			...clear,
			[front.endsWith('1') ? `${front[0]}2` : `${front[0]}1`]: wardrobe[front]
		};
		// Never so much that there is nowhere to stand.
		if (cut.x2 - cut.x1 > BACK_M * 3 && cut.z2 - cut.z1 > BACK_M * 3) Object.assign(clear, cut);
	}
	return clear;
}

/** A wardrobe's doors are about this wide. */
const LEAF_M = 0.5;
/** The lines between the doors of a wardrobe, on its front. */
export function leavesOf({ front, ...box }: Wardrobe): Flat[] {
	const across = front[0] as 'x' | 'z';
	const along = across === 'x' ? 'z' : 'x';
	const [from, to] = [box[`${along}1`], box[`${along}2`]];
	const count = Math.max(1, Math.round((to - from) / LEAF_M));
	const at = box[front];
	const [thick, wide] = [0.01, 0.015];
	return Array.from({ length: count - 1 }, (_, i) => {
		const middle = from + ((to - from) * (i + 1)) / count;
		return {
			[`${across}1`]: at - thick,
			[`${across}2`]: at + thick,
			[`${along}1`]: middle - wide / 2,
			[`${along}2`]: middle + wide / 2
		} as Flat;
	});
}

/** A piece that is to be seen: where it is, how far out it reaches and its share of them all. */
export type Seen = { x: number; z: number; reach: number; share: number };
/**
 * The way to look when stepping into a room: one with an opening in view, then the most of the
 * furniture, then the most openings, and else along its longest side. `wide` is how far to each side is seen, per metre ahead.
 * Whoever comes `through` a door goes on as they walked in, if that shows another opening.
 */
export function firstHeading(
	room: Flat,
	openings: { x: number; z: number }[] = [],
	wide = 1,
	isHidden: (eye: Eye, opening: { x: number; z: number }) => boolean = () => false,
	through: { x: number; z: number } | null = null,
	pieces: Seen[] = []
): number {
	const onward = through && openings.filter(({ x, z }) => x !== through.x || z !== through.z);
	const into = through && {
		x: (room.x1 + room.x2) / 2 - through.x,
		z: (room.z1 + room.z2) / 2 - through.z
	};
	const along = room.x2 - room.x1 > room.z2 - room.z1 ? Math.PI / 2 : 0;
	let [best, most] = [along, -Infinity];
	// The buttons turn by as much.
	for (let step = 0; step < 12; step++) {
		const heading = along + (step * Math.PI) / 6;
		const eye = eyeIn(room, heading);
		const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
		let [seen, centred] = [0, 0];
		// 0 in the middle of the picture and 1 at its edge, where a name has no room.
		const asideOf = (at: { x: number; z: number }, near: number) => {
			const [x, z] = [at.x - eye.x, at.z - eye.z];
			const ahead = x * dx + z * dz;
			return ahead < near ? Infinity : Math.abs(z * dx - x * dz) / (ahead * wide);
		};
		for (const opening of onward ?? openings) {
			const aside = asideOf(opening, 0.3);
			if (aside > 0.85 || isHidden(eye, opening)) continue;
			seen += 1;
			centred += 1 - aside;
		}
		// Of ways that show as many, one along the room, and then the one that shows them best.
		// One that fills the picture from right in front says nothing of the room.
		const shown = pieces.reduce(
			(sum, piece) => sum + (asideOf(piece, piece.reach + 0.4) > 0.85 ? 0 : piece.share),
			0
		);
		let score =
			(seen ? 1000 : 0) + shown * 250 + seen * 100 + (seen && step % 6 === 0 ? 10 : 0) + centred;
		if (into) {
			const turn = Math.acos(
				Math.min(1, Math.max(-1, (into.x * dx + into.z * dz) / (Math.hypot(into.x, into.z) || 1)))
			);
			score = (seen ? 10 : 0) + shown + centred - turn * 2;
		}
		if (score > most) [best, most] = [heading, score];
	}
	return best;
}

/** Where the member looks from, kept while they are at the drawing. */
export type HomeView = {
	/** Which room they stand in; null from above. */
	where: number | null;
	/** Which way they look, 0 is up on the drawing; `above` is kept while in a room. */
	heading: number;
	above: number;
	zoom: number;
	/** What an enlarged home is looked at around, in metres; null for its middle. */
	at: { x: number; z: number } | null;
	/** Where in the room the member has walked; null where the most of it is seen. */
	spot: { x: number; z: number } | null;
	/** How much higher than straight ahead they look, in radians. */
	tilt: number;
};
export const firstView = (): HomeView => ({
	where: null,
	heading: -0.3,
	above: -0.3,
	zoom: 1,
	at: null,
	spot: null,
	tilt: 0
});

/** How steeply the home is seen from above. */
export const PITCH = 0.95;
/** A little air around the home. */
const FILLS = 0.94;
const half = (degrees: number) => Math.tan((degrees * Math.PI) / 360);

/**
 * How far from its middle the whole home is in view from above, whichever way it is turned.
 * `share` is how much of the picture's height is free, and `tall` how high the far side of the
 * home is. It grows as a corner turns away, so that the home keeps its size while it is turned.
 */
export function distanceTo(
	bounds: Flat,
	heading: number,
	high: number,
	fov: number,
	aspect: number,
	share = 1,
	tall = high
): number {
	const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
	const [middleX, middleZ] = [(bounds.x1 + bounds.x2) / 2, (bounds.z1 + bounds.z2) / 2];
	const [across, up] = [half(fov) * aspect * FILLS, half(fov) * share * FILLS];
	const radius = Math.hypot(bounds.x2 - middleX, bounds.z2 - middleZ);
	let far = 0;
	for (const x of [bounds.x1 - middleX, bounds.x2 - middleX]) {
		for (const z of [bounds.z1 - middleZ, bounds.z2 - middleZ]) {
			const ahead = x * dx + z * dz;
			const away = Math.min(1, Math.max(0, (2 * ahead) / radius));
			for (const y of [0, high + (tall - high) * away]) {
				const right = z * dx - x * dz;
				const deep = ahead * Math.cos(PITCH) - y * Math.sin(PITCH);
				const rises = ahead * Math.sin(PITCH) + y * Math.cos(PITCH);
				far = Math.max(far, Math.abs(right) / across - deep, Math.abs(rises) / up - deep);
			}
		}
	}
	return far;
}

/** Up and down in a room; sideways never so much that the room looks far larger than it is. */
const INSIDE = { high: 68, wide: 82 };
export const fovInside = (aspect: number) =>
	Math.min(INSIDE.high, (Math.atan(half(INSIDE.wide) / aspect) * 360) / Math.PI);

/** Whether something `high` metres high stands between an eye and a point on the ground. */
export function hides(box: Flat, high: number, eye: Eye, at: { x: number; z: number }): boolean {
	// How far along the way in and out of the box is, one direction at a time.
	let [enters, leaves] = [0, 1];
	for (const [from, to, low, top] of [
		[eye.x, at.x, box.x1, box.x2],
		[eye.z, at.z, box.z1, box.z2],
		[eye.y, 0, 0, high]
	]) {
		const step = to - from;
		if (step === 0) {
			if (from < low || from > top) return false;
			continue;
		}
		const [one, two] = [(low - from) / step, (top - from) / step];
		enters = Math.max(enters, Math.min(one, two));
		leaves = Math.min(leaves, Math.max(one, two));
	}
	return enters < leaves - 1e-6;
}

const SHARES = [0.5, 0.35, 0.65, 0.2, 0.8];
/** Where a room's name could be on its floor, nearest the middle first. */
export const spotsIn = (room: Flat) =>
	SHARES.flatMap((x) => SHARES.map((z) => ({ x, z })))
		.sort((a, b) => Math.hypot(a.x - 0.5, a.z - 0.5) - Math.hypot(b.x - 0.5, b.z - 0.5))
		.map(({ x, z }) => ({
			x: room.x1 + (room.x2 - room.x1) * x,
			z: room.z1 + (room.z2 - room.z1) * z
		}));

/**
 * Where the name of a room too small for it could be: outside the home, straight out from the
 * room's middle or its corners. Those beside the room itself come first, and `isNearest`; by
 * the others the name could be taken for another room's.
 */
export function spotsBeside(room: Flat, floors: Flat[]) {
	const along = (from: number, to: number, share: number) => from + (to - from) * share;
	const around = (share: number) =>
		[0.4, 0.7, 1, 1.4, 1.8, 2.3]
			.flatMap((out) => [
				{ x: along(room.x1, room.x2, share), z: room.z1 - out },
				{ x: along(room.x1, room.x2, share), z: room.z2 + out },
				{ x: room.x1 - out, z: along(room.z1, room.z2, share) },
				{ x: room.x2 + out, z: along(room.z1, room.z2, share) }
			])
			.filter((at) => !floors.some((floor) => inside(floor, at.x, at.z)));
	const far = (area: Flat, { x, z }: { x: number; z: number }) =>
		Math.hypot(Math.max(area.x1 - x, 0, x - area.x2), Math.max(area.z1 - z, 0, z - area.z2));
	const isNearest = (at: { x: number; z: number }) =>
		floors.every((floor) => far(floor, at) >= far(room, at) - 1e-6);
	const straight = around(0.5).map((at) => ({ ...at, isNearest: isNearest(at) }));
	const corners = [0.15, 0.85, 0, 1].flatMap(around).filter(isNearest);
	return [
		...straight.filter((at) => at.isNearest),
		...corners.map((at) => ({ ...at, isNearest: true })),
		...straight.filter((at) => !at.isNearest)
	];
}
