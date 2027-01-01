import type { Flat, WallFace } from '#lib/plan-model.ts';

/**
 * Where the home in 3D is darker because little light gets there (spec 7.21): along the walls
 * and in the corners. Worked out once for the home and painted on, which a phone has no trouble
 * with. Pure; `plan-painted.ts` draws it.
 */

/** How far the dark edge reaches from where two surfaces meet. */
const REACH_M = { floor: 0.35, wall: 0.3, ceiling: 0.35, corner: 0.3 };
const EVEN = 1e-2;

/** One dark edge on a wall, or on the floor by it. */
export type Shade = {
	face: WallFace;
	/** `floor` lies on the ground; the others are on the wall, dark towards what they are named for. */
	on: 'floor' | 'low' | 'high' | 'start' | 'end';
	/** Along the wall, and from the floor up (or out from the wall, for the floor's). */
	from: number;
	to: number;
	low: number;
	high: number;
};

/** Whether another wall of the same room stands at that end of this one. */
function hasCorner(face: WallFace, end: 'from' | 'to', faces: WallFace[]): boolean {
	const into = end === 'from' ? 1 : -1;
	return faces.some(
		(other) =>
			other.room === face.room &&
			other.across !== face.across &&
			other.into === into &&
			Math.abs(other.at - face[end]) < EVEN &&
			face.at > other.from - EVEN &&
			face.at < other.to + EVEN
	);
}

/** `whole` is how high the walls are when one stands in a room; from above only the floor is darker. */
export function shadesOf(faces: WallFace[], whole: number | null): Shade[] {
	return faces.flatMap((face): Shade[] => {
		const { from, to, part } = face;
		const isLow = part === 'whole' || part === 'sill';
		const floor: Shade[] = isLow
			? [{ face, on: 'floor', from, to, low: 0, high: REACH_M.floor }]
			: [];
		if (whole === null) return floor;
		const shades = [...floor];
		if (isLow) shades.push({ face, on: 'low', from, to, low: 0, high: REACH_M.wall });
		if (part !== 'sill')
			shades.push({ face, on: 'high', from, to, low: whole - REACH_M.ceiling, high: whole });
		if (part !== 'whole') return shades;
		const wide = Math.min(REACH_M.corner, to - from);
		const upright = { face, low: 0, high: whole };
		if (hasCorner(face, 'from', faces))
			shades.push({ ...upright, on: 'start', from, to: from + wide });
		if (hasCorner(face, 'to', faces)) shades.push({ ...upright, on: 'end', from: to - wide, to });
		return shades;
	});
}

/** A skirting board's height and thickness. */
const SKIRTING_M = { high: 0.08, thick: 0.015 };
/** The skirting board along a wall, on the ground; `null` above a door. */
export function skirtingOf({
	across,
	at,
	from,
	to,
	into,
	part
}: WallFace): (Flat & { high: number }) | null {
	if (part !== 'whole' && part !== 'sill') return null;
	const along = across === 'x' ? 'z' : 'x';
	const off = at + into * SKIRTING_M.thick;
	return {
		[`${across}1`]: Math.min(at, off),
		[`${across}2`]: Math.max(at, off),
		[`${along}1`]: from,
		[`${along}2`]: to,
		high: SKIRTING_M.high
	} as Flat & { high: number };
}
