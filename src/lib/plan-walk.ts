import { EYE_M, type Flat, type HomeModel } from './plan-model.ts';
import { stroll } from './plan-way.ts';

/**
 * Walking around in the home in 3D (spec 7.21): where one can stand, a step that stops at the
 * walls, the way to another room through the doors, and what is seen along it. Only arithmetic,
 * in metres and radians like plan-model.ts; `PlanModel.svelte` draws it.
 */

export type Spot = { x: number; z: number };

/** Nobody's eyes come closer to a wall than this, and a door of 60 cm still has room. */
const BODY_M = 0.2;
/** A tap by a wall leads to where there is a little space. */
const STAND_M = 0.5;

const gapTo = (box: Flat, { x, z }: Spot) =>
	Math.hypot(Math.max(box.x1 - x, 0, x - box.x2), Math.max(box.z1 - z, 0, z - box.z2));
/** A hair more, or there is nothing to stand on between a room and its door. */
const isOn = (box: Flat, at: Spot) => gapTo(box, at) < 0.02;

/** The room whose floor is under a spot; null in a door, in a wall and outside the home. */
export function roomUnder({ floors, extras }: HomeModel, at: Spot): number | null {
	const room = floors.findIndex((floor) => gapTo(floor, at) === 0);
	return room >= 0 ? room : (extras.find((extra) => gapTo(extra, at) === 0)?.room ?? null);
}

/** The walker is nearer a doorway than this when the next room's light begins to be theirs. */
const DOORWAY_M = 1.2;
/**
 * How much of the light around someone who stands at a spot is each room's: all of it their own
 * room's, but for near a doorway, in which it is half of each. So it is the same on both sides.
 */
export function sharesOfLight(
	home: HomeModel,
	room: number,
	at: Spot | null
): { room: number; share: number }[] {
	const next = new Map<number, number>();
	for (const passage of at ? home.passages : []) {
		const [a, b] = passage.rooms;
		if (a === null || b === null || (a !== room && b !== room)) continue;
		const share = Math.max(0, 1 - gapTo(passage, at!) / DOORWAY_M) / 2;
		const to = a === room ? b : a;
		next.set(to, Math.max(share, next.get(to) ?? 0));
	}
	const others = [...next].map(([to, share]) => ({ room: to, share }));
	const given = others.reduce((sum, { share }) => sum + share, 0);
	// Between two doorways the room keeps half of its own.
	const fit = Math.min(1, 0.5 / (given || 1));
	return [
		{ room, share: 1 - given * fit },
		...others.map((other) => ({ ...other, share: other.share * fit }))
	];
}

/** How far it is to the nearest thing one cannot walk through; 0 where one cannot be. */
export function clearance(home: HomeModel, at: Spot): number {
	const isShut = ({ rooms }: HomeModel['passages'][number]) => rooms.includes(null);
	const doors = home.passages.filter((passage) => !isShut(passage));
	if (![...home.floors, ...home.extras, ...doors].some((area) => isOn(area, at))) return 0;
	const solid = [
		...home.walls,
		...home.windows,
		...home.wardrobes,
		// The front door is shut: nothing is drawn outside it.
		...home.passages.filter(isShut)
	];
	return Math.min(...solid.map((box) => gapTo(box, at)), Infinity);
}

/** A step on the floor. What a wall stops goes on along the wall, if it can. */
export function slide(home: HomeModel, from: Spot, x: number, z: number): Spot {
	const now = clearance(home, from);
	for (const [dx, dz] of [
		[x, z],
		[x, 0],
		[0, z]
	]) {
		if (dx === 0 && dz === 0) continue;
		const to = { x: from.x + dx, z: from.z + dz };
		const next = clearance(home, to);
		// Whoever already stands close to a wall can always go away from it.
		if (next >= BODY_M || (next > 0 && next > now)) return to;
	}
	return from;
}

/** Closer than this, a wall is all that is seen. */
const SIGHT_M = 0.5;
/** Whether a wall is right in front, and not the edge of an opening that one can go on through. */
export function facesWall(home: HomeModel, { x, z }: Spot, heading: number): boolean {
	const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
	return [-0.25, 0, 0.25].every(
		(aside) =>
			clearance(home, {
				x: x + dx * SIGHT_M - dz * aside,
				z: z + dz * SIGHT_M + dx * aside
			}) === 0
	);
}

/** Where one ends up after walking so far in a direction, or at the wall in the way. */
export function ahead(home: HomeModel, from: Spot, heading: number, metres: number): Spot {
	const STEP_M = 0.05;
	let at = from;
	for (let left = Math.round(Math.abs(metres) / STEP_M); left > 0; left--) {
		const by = Math.sign(metres) * STEP_M;
		if (by > 0 && facesWall(home, at, heading)) break;
		const next = slide(home, at, Math.sin(heading) * by, -Math.cos(heading) * by);
		if (next === at) break;
		at = next;
	}
	return at;
}

/** The spot nearest to one on the floor where there is space to stand, in the same room. */
export function standNear(home: HomeModel, at: Spot): Spot | null {
	const room = roomUnder(home, at);
	let [best, most] = [null as Spot | null, 0];
	for (let out = 0; out <= 1; out += 0.1) {
		for (let way = 0; way < (out ? 16 : 1); way++) {
			const angle = (way * Math.PI) / 8;
			const spot = { x: at.x + Math.sin(angle) * out, z: at.z + Math.cos(angle) * out };
			if (room !== null && roomUnder(home, spot) !== room) continue;
			const free = clearance(home, spot);
			if (free >= STAND_M) return spot;
			// In a narrow room, the middle of it.
			if (free > most) [best, most] = [spot, free];
		}
	}
	return most >= BODY_M / 2 ? best : null;
}

const STEP_M = 0.05;
const between = (a: number, b: number, share: number) => a * (1 - share) + b * share;
/** Slow at both ends. */
export const ease = (share: number) => {
	const t = Math.min(1, Math.max(0, share));
	return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
};
/** The shortest way around from one direction to another. */
export const turnFrom = (from: number, to: number) => {
	const turn = (to - from) % (2 * Math.PI);
	return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
};

/** Points a step apart along a line with corners. */
function evenly(points: Spot[]): Spot[] {
	const even = [points[0]];
	let left = STEP_M;
	for (let i = 1; i < points.length; i++) {
		let from = points[i - 1];
		for (;;) {
			const far = Math.hypot(points[i].x - from.x, points[i].z - from.z);
			if (far < left) {
				left -= far;
				break;
			}
			from = {
				x: between(from.x, points[i].x, left / far),
				z: between(from.z, points[i].z, left / far)
			};
			even.push(from);
			left = STEP_M;
		}
	}
	return [...even, points[points.length - 1]];
}

/** Without corners, but for the ends, which stay where they are. */
function rounded(points: Spot[], reach: number): Spot[] {
	const last = points.length - 1;
	return points.map((_, i) => {
		const near = Math.min(reach, i, last - i);
		const part = points.slice(i - near, i + near + 1);
		const mean = (of: 'x' | 'z') => part.reduce((sum, at) => sum + at[of], 0) / part.length;
		return { x: mean('x'), z: mean('z') };
	});
}

/**
 * The way from one spot to another, through a door that was chosen (`via`) when there is one, as
 * points a step apart. Null when the drawing shows no doors all the way.
 */
export function routeTo(home: HomeModel, from: Spot, to: Spot, via?: Spot): Spot[] | null {
	const one = stroll(home, from, via ?? to);
	const two = via ? stroll(home, via, to) : [];
	if (!one || !two) return null;
	const way = evenly([from, ...one, ...two, to]);
	// As round as the walls allow.
	for (const reach of [10, 6, 3]) {
		const round = rounded(rounded(way, reach), reach);
		const isFree = round.every(
			(at, i) => clearance(home, at) >= Math.min(BODY_M * 0.75, clearance(home, way[i]))
		);
		if (isFree) return evenly(round);
	}
	return way;
}

export const lengthOf = (way: Spot[]) =>
	way.reduce(
		(sum, at, i) => (i ? sum + Math.hypot(at.x - way[i - 1].x, at.z - way[i - 1].z) : 0),
		0
	);

/** As fast as one walks, but nobody waits long for the other end of the home. */
export const walkMs = (way: Spot[]) => Math.min(2800, Math.max(450, 350 + lengthOf(way) * 330));

/** Whoever walks sees where they are going, this far from straight ahead at most. */
const ASIDE = (25 * Math.PI) / 180;
/** They look this many steps ahead. */
const LOOK_STEPS = 12;
/** And turn there, and back, over so many. */
const TURN_STEPS = 24;

/** Where one is at a share of the way, and which way one looks there. */
export function alongWay(
	way: Spot[],
	share: number,
	from: number,
	to: number
): Spot & { heading: number } {
	const last = way.length - 1;
	const at = Math.min(1, Math.max(0, share)) * last;
	const spotOn = (step: number): Spot => {
		const before = Math.min(last, Math.max(0, Math.floor(step)));
		const [a, b] = [way[before], way[Math.min(last, before + 1)]];
		const part = Math.min(1, Math.max(0, step - before));
		return { x: between(a.x, b.x, part), z: between(a.z, b.z, part) };
	};
	const here = spotOn(at);
	const heading = from + turnFrom(from, to) * ease(share);
	const next = spotOn(Math.min(last, at + LOOK_STEPS));
	const before = spotOn(Math.max(0, Math.min(last, at + LOOK_STEPS) - LOOK_STEPS));
	const [x, z] = [next.x - before.x, next.z - before.z];
	if (Math.hypot(x, z) < STEP_M) return { ...here, heading };
	const off = turnFrom(heading, Math.atan2(x, -z));
	const turn = Math.sign(off) * Math.max(0, Math.abs(off) - ASIDE);
	// A short walk is over before one has turned.
	const much = Math.min(1, at / TURN_STEPS, (last - at) / TURN_STEPS);
	return { ...here, heading: heading + turn * (much * much * (3 - 2 * much)) };
}

/** How far up and down one can look, from a little below straight ahead. */
const TILT = { up: 0.5, down: -0.7 };
export const tiltWithin = (tilt: number) => Math.min(TILT.up, Math.max(TILT.down, tilt));
/** Inside, one looks a little down, as more of the room is there. */
export const LOOK = -Math.atan(0.22);

/** What the camera sees from: where, which way, and how much of it. */
export type Pose = Spot & {
	y: number;
	heading: number;
	pitch: number;
	fov: number;
	/** 1 inside a room, where the walls are whole, and 0 from above. */
	in: number;
};

export const standing = (at: Spot, heading: number, tilt: number, fov: number): Pose => ({
	x: at.x,
	y: EYE_M,
	z: at.z,
	heading,
	pitch: LOOK + tiltWithin(tilt),
	fov,
	in: 1
});

/** Which way a view looks, as a line one metre long. */
const lineOf = ({ heading, pitch }: Pick<Pose, 'heading' | 'pitch'>) => ({
	x: Math.sin(heading) * Math.cos(pitch),
	y: Math.sin(pitch),
	z: -Math.cos(heading) * Math.cos(pitch)
});

/** From one view to one close by, as when the home is turned a little. */
export function glide(a: Pose, b: Pose, share: number): Pose {
	const t = ease(share);
	return {
		x: between(a.x, b.x, t),
		y: between(a.y, b.y, t),
		z: between(a.z, b.z, t),
		heading: a.heading + turnFrom(a.heading, b.heading) * t,
		pitch: between(a.pitch, b.pitch, t),
		fov: between(a.fov, b.fov, t),
		in: between(a.in, b.in, t)
	};
}

/** Inside a room, one looks at what is so far away. */
const AHEAD_M = 2;
/** How far it is to what is looked at: from above, the floor in the middle of the picture. */
const reachOf = (view: Pose) =>
	between(view.y / Math.max(0.1, Math.sin(-view.pitch)), AHEAD_M, view.in);

/**
 * In from above, and out again. The camera goes around what is looked at, so that the home is
 * never out of the picture, and is over the room before it goes down between the walls.
 */
export function fly(a: Pose, b: Pose, share: number): Pose {
	const isDown = b.in > a.in;
	const t = isDown ? share : 1 - share;
	const [near, low] = [ease(t / 0.75), ease((t - 0.3) / 0.7)];
	const [flat, high] = isDown ? [near, low] : [1 - near, 1 - low];
	const ways = [a, b].map((view) => ({ line: lineOf(view), reach: reachOf(view), view }));
	const focus = (of: 'x' | 'y' | 'z') => {
		const [from, to] = ways.map(({ line, reach, view }) => view[of] + line[of] * reach);
		return between(from, to, flat);
	};
	const way = {
		heading: a.heading + turnFrom(a.heading, b.heading) * flat,
		pitch: between(a.pitch, b.pitch, high)
	};
	const line = lineOf(way);
	const reach = between(ways[0].reach, ways[1].reach, flat);
	return {
		...way,
		x: focus('x') - line.x * reach,
		y: focus('y') - line.y * reach,
		z: focus('z') - line.z * reach,
		fov: between(a.fov, b.fov, high),
		in: between(a.in, b.in, high)
	};
}
