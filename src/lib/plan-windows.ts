import type { Flat, HomeModel } from '#lib/plan-model.ts';
import { PITCH } from '#lib/plan-model.ts';

/**
 * Whole windows in the home in 3D (spec 7.21): which outer walls can stand at full height when
 * the home is seen from above, and the parts of a window. Pure; `PlanModel.svelte` draws it.
 */

/** Which way a wall looks out of the home, along each axis; a corner looks out both ways. */
export type Away = { x: -1 | 0 | 1; z: -1 | 0 | 1 };

/** The walls of a home, or some of them. */
export type Walls = Pick<HomeModel, 'walls' | 'windows' | 'doors'>;
export type OuterWalls = Walls & { away: Away };

/** What stands against a wall is this close to it. */
const NEAR_M = 0.05;
/** A corner's room is around its corner, as far away as a wall is thick. */
const CORNER_M = 0.3;
const EVEN = 1e-3;

/** Whether two areas share more than an edge. */
const meets = (a: Flat, b: Flat) =>
	a.x1 < b.x2 - EVEN && a.x2 > b.x1 + EVEN && a.z1 < b.z2 - EVEN && a.z2 > b.z1 + EVEN;

/** The ground beside a wall, so many metres out; `around` also takes in what is past its ends. */
function beside(wall: Flat, axis: 'x' | 'z', way: 1 | -1, out: number, around = 0): Flat {
	const along = axis === 'x' ? 'z' : 'x';
	const edge = wall[`${axis}${way > 0 ? 2 : 1}`];
	return {
		[`${axis}1`]: way > 0 ? edge : edge - out,
		[`${axis}2`]: way > 0 ? edge + out : edge,
		[`${along}1`]: wall[`${along}1`] - around,
		[`${along}2`]: wall[`${along}2`] + around
	} as Flat;
}

/**
 * Which way a part of a wall looks out. `reach` is how much of the ground behind it a whole wall
 * would hide: with a balcony or another room there, it counts as a wall inside the home.
 * `solid` are all the walls: where two meet, one of them goes on behind the other.
 */
export function awayOf(wall: Flat, floors: Flat[], solid: Flat[], reach: number): Away {
	const isFloor = (area: Flat) => floors.some((floor) => meets(floor, area));
	const isWall = (axis: 'x' | 'z', way: 1 | -1) => {
		const { x1, x2, z1, z2 } = beside(wall, axis, way, NEAR_M);
		const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
		return solid.some((box) => x > box.x1 && x < box.x2 && z > box.z1 && z < box.z2);
	};
	const sides = (
		axis: 'x' | 'z',
		test: (way: 1 | -1) => { near: boolean; free: boolean }
	): -1 | 0 | 1 => {
		const [before, after] = [test(-1), test(1)];
		if (before.near && after.free) return 1;
		return after.near && before.free ? -1 : 0;
	};
	const direct = (axis: 'x' | 'z') =>
		sides(axis, (way) => ({
			near: isFloor(beside(wall, axis, way, NEAR_M)),
			free: !isWall(axis, way) && !isFloor(beside(wall, axis, way, reach))
		}));
	const away: Away = { x: direct('x'), z: direct('z') };
	const isBeside = (['x', 'z'] as const).some((axis) =>
		([1, -1] as const).some((way) => isFloor(beside(wall, axis, way, NEAR_M)))
	);
	if (isBeside) return away;
	// The end of a wall, and a corner, which no floor lies against.
	const corner = (axis: 'x' | 'z') =>
		sides(axis, (way) => ({
			near: isFloor(beside(wall, axis, way, CORNER_M, CORNER_M)),
			free: !isWall(axis, way) && !isFloor(beside(wall, axis, way, reach, CORNER_M))
		}));
	return { x: corner('x'), z: corner('z') };
}

/** A wall cut where a room beside it begins or ends, so that each part looks one way. */
function partsOf<T extends Flat>(wall: T, floors: Flat[]): T[] {
	const cuts = (axis: 'x' | 'z') => {
		const [from, to] = [wall[`${axis}1`], wall[`${axis}2`]];
		const inside = floors
			.flatMap((floor) => [floor[`${axis}1`], floor[`${axis}2`]])
			.filter((at) => at > from + EVEN && at < to - EVEN)
			.sort((a, b) => a - b)
			.filter((at, i, all) => i === 0 || at - all[i - 1] > EVEN);
		return [from, ...inside, to];
	};
	const [xs, zs] = [cuts('x'), cuts('z')];
	return xs
		.slice(1)
		.flatMap((x2, i) => zs.slice(1).map((z2, j) => ({ ...wall, x1: xs[i], x2, z1: zs[j], z2 })));
}

/**
 * The walls that always stay low from above, and the outer ones by which way they look out:
 * those can stand whole while they are on the far side of the home.
 */
export function splitWalls(home: HomeModel, high: number): { inner: Walls; outer: OuterWalls[] } {
	const floors: Flat[] = [...home.floors, ...home.extras];
	const solid: Flat[] = [...home.walls, ...home.windows, ...home.doors];
	const reach = high / Math.tan(PITCH);
	const inner: Walls = { walls: [], windows: [], doors: [] };
	const outer: OuterWalls[] = [];
	const setOf = (away: Away): Walls => {
		if (!away.x && !away.z) return inner;
		const found = outer.find((side) => side.away.x === away.x && side.away.z === away.z);
		if (found) return found;
		const side = { away, walls: [], windows: [], doors: [] };
		outer.push(side);
		return side;
	};
	for (const wall of home.walls) {
		const parts = wall.rail ? [] : partsOf(wall, floors);
		const ways = parts.map((part) => awayOf(part, floors, solid, reach));
		// In one piece where it can be, as every joint may show.
		if (ways.every(({ x, z }) => !x && !z)) inner.walls.push(wall);
		else for (const [i, part] of parts.entries()) setOf(ways[i]).walls.push(part);
	}
	for (const hole of home.windows) setOf(awayOf(hole, floors, solid, reach)).windows.push(hole);
	for (const door of home.doors) setOf(awayOf(door, floors, solid, reach)).doors.push(door);
	return { inner, outer };
}

/** A wall seen nearly from its end hides more than it shows. */
const FACING = 0.3;
/** Whether a wall is on the far side of the home, for someone who looks this way. */
export function isFarSide(away: Away, heading: number): boolean {
	const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
	return Math.max(away.x * dx, away.z * dz) > FACING;
}

/** A part of a window: where it is on the ground, and from what height to what. */
export type WindowPart = Flat & { from: number; to: number };

const FRAME_M = { wide: 0.07, deep: 0.09 };
/** A wide window has several sashes, each about this wide. */
const SASH_M = 0.8;
/** The inner sill, and how far it reaches into the room and past the window's sides. */
const BOARD_M = { thick: 0.035, out: 0.1, past: 0.05 };

type Hole = Flat & { across: 'x' | 'z' };
/** The frame around a window and the bars between its sashes. */
export function frameOf(hole: Hole, from: number, to: number): WindowPart[] {
	const { across } = hole;
	const along = across === 'x' ? 'z' : 'x';
	const middle = (hole[`${across}1`] + hole[`${across}2`]) / 2;
	const [start, end] = [hole[`${along}1`], hole[`${along}2`]];
	const { wide, deep } = FRAME_M;
	const bar = (a: number, b: number, low: number, high: number) =>
		({
			[`${across}1`]: middle - deep / 2,
			[`${across}2`]: middle + deep / 2,
			[`${along}1`]: a,
			[`${along}2`]: b,
			from: low,
			to: high
		}) as WindowPart;
	const sashes = Math.max(1, Math.round((end - start) / SASH_M));
	const between = Array.from({ length: sashes - 1 }, (_, i) => {
		const at = start + ((end - start) * (i + 1)) / sashes;
		return bar(at - wide / 2, at + wide / 2, from + wide, to - wide);
	});
	return [
		bar(start, end, from, from + wide),
		bar(start, end, to - wide, to),
		bar(start, start + wide, from + wide, to - wide),
		bar(end - wide, end, from + wide, to - wide),
		...between
	];
}

/** The sill on the inside of a window; `out` is the way out of the room. */
export function sillBoard(hole: Hole, out: 1 | -1, at: number): WindowPart {
	const { across } = hole;
	const along = across === 'x' ? 'z' : 'x';
	const middle = (hole[`${across}1`] + hole[`${across}2`]) / 2;
	const { thick, out: reach, past } = BOARD_M;
	return {
		[`${across}1`]: out > 0 ? hole[`${across}1`] - reach : middle,
		[`${across}2`]: out > 0 ? middle : hole[`${across}2`] + reach,
		[`${along}1`]: hole[`${along}1`] - past,
		[`${along}2`]: hole[`${along}2`] + past,
		from: at - thick / 2,
		to: at + thick / 2
	} as WindowPart;
}

/** What is left of a window under a cut through its wall. */
export const cutAt = (parts: WindowPart[], high: number): WindowPart[] =>
	parts.filter(({ from }) => from < high).map((part) => ({ ...part, to: Math.min(part.to, high) }));

const LEAF_M = { thick: 0.05, handle: { in: 0.08, long: 0.14, out: 0.05 } };
/** A closed door, in the middle of its opening. */
export function leafOf(hole: Hole): Hole {
	const { across } = hole;
	const middle = (hole[`${across}1`] + hole[`${across}2`]) / 2;
	return {
		...hole,
		[`${across}1`]: middle - LEAF_M.thick / 2,
		[`${across}2`]: middle + LEAF_M.thick / 2
	};
}
/** Its handle, which is on both sides. */
export function handleOf(leaf: Hole): Hole {
	const { across } = leaf;
	const along = across === 'x' ? 'z' : 'x';
	const { in: inside, long, out } = LEAF_M.handle;
	return {
		...leaf,
		[`${across}1`]: leaf[`${across}1`] - out,
		[`${across}2`]: leaf[`${across}2`] + out,
		[`${along}1`]: leaf[`${along}1`] + inside,
		[`${along}2`]: leaf[`${along}1`] + inside + long
	};
}
