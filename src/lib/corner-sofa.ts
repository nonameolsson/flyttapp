import { gapsTo, type Furniture, type Place, type Room } from '#lib/furniture.ts';
import { shapeOf, type Part as Box3 } from '#lib/plan-model.ts';

/**
 * A corner sofa is an L and not a block (spec 7.21): a long part with its back up on the drawing
 * until it is turned, and a short one along one of its ends. The household gives only its whole
 * width and depth, so which end is not known: it is the one nearest a wall.
 */

type Size = Pick<Furniture, 'name' | 'width_cm' | 'depth_cm'>;

/** How deep a sofa's seat is with its back, at most. */
const SEAT_CM = 95;
/** A sofa that is this deep has a part that comes out into the room, whatever it is called. */
const DEEP_CM = 140;

export const isCornerSofa = ({ name, width_cm, depth_cm }: Size) =>
	shapeOf(name)[0] === 'sofa' &&
	Math.min(width_cm, depth_cm) >= DEEP_CM &&
	(/hörn|divan|schäslong|corner|chaise|sectional/i.test(name) || !/bädd|sofa ?bed/i.test(name));

/** The short part is at the piece's left end (-1) or its right (1), seen with its back up. */
export type Arm = -1 | 1;

type Part = { x: number; y: number; w: number; d: number };
/** The two parts in cm from the piece's middle, which do not overlap. */
export function cornerParts(
	{ width_cm: w, depth_cm: d }: Size,
	arm: Arm
): { long: Part; short: Part } {
	const [deep, wide] = [Math.min(SEAT_CM, d * 0.6), Math.min(SEAT_CM, w * 0.5)];
	return {
		long: { x: 0, y: (deep - d) / 2, w, d: deep },
		short: { x: (arm * (w - wide)) / 2, y: deep / 2, w: wide, d: d - deep }
	};
}

/** Which end has the short part where a sofa stands. */
export function armAt(
	piece: Size,
	place: Place,
	room: Room | null,
	drawingCm: number,
	ratio: number
): Arm {
	if (!room) return -1;
	const gaps = gapsTo(room, piece, place, drawingCm, ratio);
	const sides = [gaps.up, gaps.right, gaps.down, gaps.left];
	const quarter = Math.round(place.turn / 90);
	return sides[(quarter + 3) % 4] <= sides[(quarter + 1) % 4] ? -1 : 1;
}

/** The outline's corners in cm from the piece's upper left one: first its back, left to right. */
export function cornerPoints(piece: Size, arm: Arm): { x: number; y: number }[] {
	const { width_cm: w, depth_cm: d } = piece;
	const { long, short } = cornerParts(piece, arm);
	const flat: [number, number][] =
		arm < 0
			? [
					[0, 0],
					[w, 0],
					[w, long.d],
					[short.w, long.d],
					[short.w, d],
					[0, d]
				]
			: [
					[0, 0],
					[w, 0],
					[w, d],
					[w - short.w, d],
					[w - short.w, long.d],
					[0, long.d]
				];
	return flat.map(([x, y]) => ({ x, y }));
}

/** The outline as an SVG path, from the piece's upper left corner. */
export const cornerPath = (piece: Size, arm: Arm) =>
	`M${cornerPoints(piece, arm)
		.map(({ x, y }) => `${x} ${y}`)
		.join('L')}Z`;

/** The same in 3D: two seats, with backs along both walls. */
export function cornerBoxes(piece: Size, arm: Arm): Box3[] {
	const { long, short } = cornerParts(piece, arm);
	const [w, d] = [piece.width_cm / 100, piece.depth_cm / 100];
	const back = 0.2;
	const seat = ({ x, y, w, d }: Part): Box3 => ({
		x: x / 100,
		z: y / 100,
		width: w / 100,
		depth: d / 100,
		up: 0,
		height: 0.42
	});
	return [
		seat(long),
		seat(short),
		{ x: 0, z: (back - d) / 2, width: w, depth: back, up: 0, height: 0.8 },
		{ x: (arm * (w - back)) / 2, z: 0, width: back, depth: d, up: 0, height: 0.8 }
	];
}
