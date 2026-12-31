import { isCornerSofa, type Arm, cornerParts } from '#lib/corner-sofa.ts';
import type { Furniture, Place } from '#lib/furniture.ts';
import { shapeOf } from '#lib/plan-model.ts';

/** Where names stand on the drawing (spec 7.21), and which piece a finger is on. */

/** In pixels on the drawing. */
export type Patch = { x1: number; y1: number; x2: number; y2: number };
type Spot = { x: number; y: number };
export type Label = {
	key: string;
	w: number;
	h: number;
	/** Its upper left corner in each place it may stand, the best first. */
	spots: Spot[];
	/** It is shown even where it covers something. */
	must?: boolean;
};

const meets = (a: Patch, b: Patch) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const GAP = 4;

/** Beside a piece: under it, over it, and then to its sides. */
export function around({ x1, y1, x2, y2 }: Patch, w: number, h: number): Spot[] {
	const [x, y] = [(x1 + x2 - w) / 2, (y1 + y2 - h) / 2];
	const [over, under] = [y1 - GAP - h, y2 + GAP];
	return [
		{ x, y: under },
		{ x, y: over },
		{ x: x2 + GAP, y },
		{ x: x1 - GAP - w, y },
		{ x: x1, y: under },
		{ x: x2 - w, y: under },
		{ x: x1, y: over },
		{ x: x2 - w, y: over }
	];
}

/**
 * In a room: at its foot, in its corners and last at the middle of its top. Never over its
 * middle, where most drawings print the room's name, about `name` wide; others print it at the top.
 */
export function inside({ x1, y1, x2, y2 }: Patch, w: number, h: number, name = 0): Spot[] {
	if (x2 - x1 < w + 2 * GAP || y2 - y1 < h + 2 * GAP) return [];
	const [left, x, right] = [x1 + GAP, (x1 + x2 - w) / 2, x2 - GAP - w];
	const [top, foot] = [y1 + GAP, y2 - GAP - h];
	const [middleX, middleY] = [(x1 + x2) / 2, (y1 + y2) / 2];
	const printed = {
		x1: middleX - name / 2,
		x2: middleX + name / 2,
		y1: middleY - h / 2,
		y2: middleY + h / 2
	};
	return [
		{ x, y: foot },
		{ x: left, y: foot },
		{ x: right, y: foot },
		{ x: left, y: top },
		{ x: right, y: top },
		{ x, y: top }
	].filter(({ x, y }) => !meets(printed, { x1: x, y1: y, x2: x + w, y2: y + h }));
}

/**
 * Beside a piece, but only where its name does not seem to belong to another room: in the room
 * that the piece stands in, or outside all of them.
 */
export function besideInRoom(box: Patch, w: number, h: number, own: Patch | null, rooms: Patch[]) {
	const patchOf = ({ x, y }: Spot) => ({ x1: x, y1: y, x2: x + w, y2: y + h });
	const isOutside = (spot: Spot) => !rooms.some((room) => meets(room, patchOf(spot)));
	const spots = around(box, w, h);
	if (!own) return spots.filter(isOutside);
	const isIn = (spot: Spot) => {
		const { x1, y1, x2, y2 } = patchOf(spot);
		return x1 >= own.x1 && y1 >= own.y1 && x2 <= own.x2 && y2 <= own.y2;
	};
	/** Pushed away from the wall that the piece stands against. */
	const moved = spots.map(({ x, y }) => ({
		x: Math.min(Math.max(x, own.x1 + 2), own.x2 - w - 2),
		y
	}));
	return [...spots.filter(isIn), ...moved.filter(isIn), ...spots.filter(isOutside)];
}

/** Each label in the first of its places that is free; one that has none is left out. */
export function placeLabels(
	labels: Label[],
	taken: Patch[],
	/** Where they may stand. */
	frame: Patch
): Record<string, Spot> {
	const placed: Record<string, Spot> = {};
	const used = [...taken];
	const patchOf = ({ x, y }: Spot, { w, h }: Label) => ({ x1: x, y1: y, x2: x + w, y2: y + h });
	const isWithin = ({ x1, y1, x2, y2 }: Patch) =>
		x1 >= frame.x1 && y1 >= frame.y1 && x2 <= frame.x2 && y2 <= frame.y2;
	for (const label of labels.toSorted((a, b) => Number(!!b.must) - Number(!!a.must))) {
		const on = label.spots.filter((spot) => isWithin(patchOf(spot, label)));
		const free = on.find((spot) => !used.some((other) => meets(patchOf(spot, label), other)));
		const spot = free ?? (label.must ? on[0] : undefined);
		if (!spot) continue;
		placed[label.key] = spot;
		used.push(patchOf(spot, label));
	}
	return placed;
}

/** A name on two rows, as even as they can be; null for a single word. */
export function twoRows(name: string): [string, string] | null {
	const words = name.trim().split(/\s+/);
	let best: [string, string] | null = null;
	const longest = (rows: [string, string]) => Math.max(...rows.map((row) => row.length));
	for (let i = 1; i < words.length; i++) {
		const rows: [string, string] = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
		if (!best || longest(rows) < longest(best)) best = rows;
	}
	return best;
}

type Standing = { piece: Furniture; place: Place; arm: Arm };
/** Which piece a point is on, in cm on the drawing: the smallest, and a rug only by itself. */
export function pieceUnder(at: Spot, pieces: Standing[], drawingCm: number, ratio: number) {
	const isRug = ({ name }: Furniture) => shapeOf(name)[0] === 'rug';
	const area = ({ width_cm, depth_cm }: Furniture) => width_cm * depth_cm;
	return (
		pieces
			.filter(({ piece, place, arm }) => {
				const [dx, dy] = [at.x - place.x * drawingCm, at.y - (place.y * drawingCm) / ratio];
				const turn = (-place.turn * Math.PI) / 180;
				const x = dx * Math.cos(turn) - dy * Math.sin(turn);
				const y = dx * Math.sin(turn) + dy * Math.cos(turn);
				const parts = isCornerSofa(piece)
					? Object.values(cornerParts(piece, arm))
					: [{ x: 0, y: 0, w: piece.width_cm, d: piece.depth_cm }];
				return parts.some(
					(part) => Math.abs(x - part.x) <= part.w / 2 && Math.abs(y - part.y) <= part.d / 2
				);
			})
			.toSorted(
				(a, b) => Number(isRug(a.piece)) - Number(isRug(b.piece)) || area(a.piece) - area(b.piece)
			)[0]?.piece.id ?? null
	);
}
