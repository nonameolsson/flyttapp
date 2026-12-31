import type { Furniture, Place, Point } from '#lib/furniture.ts';
import type { Flat } from '#lib/plan-model.ts';

/**
 * Where a photo of a room was taken from (spec 7.21), so that furniture can be drawn on it in
 * its real size. A member marks the corners of the wall furthest away and, where they show, a
 * point on the floor's edge along each side wall; the floor plan says how wide that wall is.
 * Only arithmetic; `RoomPhoto.svelte` draws it.
 *
 * Distances are metres from the middle of the marked wall, at the floor: x to the right in the
 * photo, y up and z towards the camera.
 */

/** Which side of the room the wall is on, on the drawing. */
export const SIDES = ['up', 'right', 'down', 'left'] as const;
export type Side = (typeof SIDES)[number];

/** Shares of the photo's width and height. */
export type PhotoMarks = {
	/** The wall's corners: at the floor left and right, then at the ceiling left and right. */
	corners: [Point, Point, Point, Point];
	/** On the floor's edge, left and right; null for one that does not show. */
	edges: [Point | null, Point | null];
};

export type PhotoCamera = {
	/** How far the lens is from the picture, in lengths of the photo's longest side. */
	lens: number;
	/** How the camera is turned to the left, up and to its side, in radians. */
	yaw: number;
	pitch: number;
	roll: number;
	x: number;
	y: number;
	z: number;
	/** From the floor to the ceiling. */
	ceiling: number;
};

type Spot = { x: number; y: number; z: number };

const HEADING: Record<Side, number> = {
	up: 0,
	right: Math.PI / 2,
	down: Math.PI,
	left: (3 * Math.PI) / 2
};

const sideways = (side: Side) => side === 'left' || side === 'right';
/** How wide the marked wall is, and how far the room reaches from it. */
export function wallOf(room: Flat, side: Side): { width: number; depth: number } {
	const [across, along] = [room.x2 - room.x1, room.z2 - room.z1];
	return sideways(side) ? { width: along, depth: across } : { width: across, depth: along };
}

/** Where a piece on the floor plan is from the marked wall, and its turn in radians. */
export function fromWall(at: { x: number; z: number }, turn: number, room: Flat, side: Side) {
	const heading = HEADING[side];
	// The way that the camera looks on the drawing, and its right.
	const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
	const { depth } = wallOf(room, side);
	const [x, z] = [
		at.x - (room.x1 + room.x2) / 2 - (dx * depth) / 2,
		at.z - (room.z1 + room.z2) / 2 - (dz * depth) / 2
	];
	return { x: -x * dz + z * dx, z: -(x * dx + z * dz), turn: heading - (turn * Math.PI) / 180 };
}

/** How wide and high the photo is, in lengths of its longest side. */
const sizeOf = (ratio: number) =>
	ratio >= 1 ? { wide: 1, high: 1 / ratio } : { wide: ratio, high: 1 };

/** The camera's angle of view from top to bottom, in degrees. */
export const fovOf = ({ lens }: PhotoCamera, ratio: number) =>
	(Math.atan(sizeOf(ratio).high / 2 / lens) * 360) / Math.PI;

/** From the middle of the photo, right and down, in lengths of its longest side; `ahead` in metres. */
function project(camera: PhotoCamera, spot: Spot) {
	const [x, y, z] = [spot.x - camera.x, spot.y - camera.y, spot.z - camera.z];
	const [cy, sy] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
	const [cp, sp] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
	const [cr, sr] = [Math.cos(camera.roll), Math.sin(camera.roll)];
	// The turns taken back in order: yaw, pitch, roll.
	const [x1, z1] = [cy * x - sy * z, sy * x + cy * z];
	const [y2, z2] = [cp * y + sp * z1, -sp * y + cp * z1];
	const [x3, y3] = [cr * x1 + sr * y2, -sr * x1 + cr * y2];
	const ahead = -z2;
	return { x: (camera.lens * x3) / ahead, y: (-camera.lens * y3) / ahead, ahead };
}

const NEAR_M = 0.1;
/** Where something is on the photo, as shares of it, or null behind the camera. */
export function seenAt(camera: PhotoCamera, spot: Spot, ratio: number): Point | null {
	const { x, y, ahead } = project(camera, spot);
	if (ahead < NEAR_M) return null;
	const { wide, high } = sizeOf(ratio);
	return { x: x / wide + 0.5, y: y / high + 0.5 };
}

/** The numbers sought, in the order they are solved in. */
const KEYS = ['lens', 'yaw', 'pitch', 'roll', 'x', 'y', 'z', 'ceiling'] as const;
const toCamera = (v: number[]) =>
	Object.fromEntries(KEYS.map((key, i) => [key, v[i]])) as PhotoCamera;

/** Solves a small set of equations, or null when they have no one answer. */
function solve(matrix: number[][], right: number[]): number[] | null {
	const rows = matrix.map((row, i) => [...row, right[i]]);
	const n = rows.length;
	for (let i = 0; i < n; i++) {
		let best = i;
		for (let j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[best][i])) best = j;
		if (Math.abs(rows[best][i]) < 1e-14) return null;
		[rows[i], rows[best]] = [rows[best], rows[i]];
		for (let j = i + 1; j < n; j++) {
			const times = rows[j][i] / rows[i][i];
			for (let k = i; k <= n; k++) rows[j][k] -= times * rows[i][k];
		}
	}
	const answer = new Array<number>(n).fill(0);
	for (let i = n - 1; i >= 0; i--) {
		let sum = rows[i][n];
		for (let j = i + 1; j < n; j++) sum -= rows[i][j] * answer[j];
		answer[i] = sum / rows[i][i];
	}
	return answer;
}

const squares = (values: number[]) => values.reduce((sum, value) => sum + value * value, 0);

/** The numbers that make what `off` returns as small as possible (Levenberg-Marquardt). */
function least(off: (v: number[]) => number[], start: number[]) {
	let [at, damping] = [start, 1e-3];
	let now = off(at);
	let cost = squares(now);
	for (let round = 0; round < 60 && damping < 1e8; round++) {
		const slopes = at.map((value, i) => {
			const step = 1e-6;
			const next = off(at.with(i, value + step));
			return next.map((one, k) => (one - now[k]) / step);
		});
		const dot = (a: number[], b: number[]) => a.reduce((sum, value, k) => sum + value * b[k], 0);
		const matrix = slopes.map((a, i) =>
			slopes.map((b, j) => dot(a, b) * (i === j ? 1 + damping : 1) + (i === j ? 1e-12 : 0))
		);
		const step = solve(
			matrix,
			slopes.map((a) => -dot(a, now))
		);
		const to = step && at.map((value, i) => value + step[i]);
		const next = to && off(to);
		const costs = next ? squares(next) : NaN;
		if (!to || !next || !(costs < cost)) {
			damping *= 6;
			continue;
		}
		const done = cost - costs < 1e-14;
		[at, now, cost] = [to, next, costs];
		damping = Math.max(1e-9, damping / 6);
		if (done) break;
	}
	return { at, cost };
}

/** What is usual, and how much it counts beside the marks: only where they leave it open. */
const USUAL = { lens: 0.75, eye: 1.5, ceiling: 2.5 };
const TRUST = { lens: 0.01, eye: 0.01, ceiling: 0.02 };

/** Whether the corners are where corners can be: left of, right of, over and under each other. */
export function inOrder({ corners: [a, b, c, d] }: PhotoMarks): boolean {
	const apart = 0.02;
	return b.x - a.x > apart && d.x - c.x > apart && a.y - c.y > apart && b.y - d.y > apart;
}

export type PhotoFit = {
	camera: PhotoCamera;
	/** The marks do not look like this wall: another wall, or corners in the wrong place. */
	unlikely: boolean;
};

/** Where the camera was, or null when the marks cannot be a wall. */
export function cameraFrom(
	marks: PhotoMarks,
	wall: { width: number; depth: number },
	ratio: number
): PhotoFit | null {
	if (!inOrder(marks) || !(wall.width > 0)) return null;
	const { wide, high } = sizeOf(ratio);
	const flat = ({ x, y }: Point) => ({ x: (x - 0.5) * wide, y: (y - 0.5) * high });
	const corners = marks.corners.map(flat);
	const edges = marks.edges.map((edge) => edge && flat(edge));
	const half = wall.width / 2;
	const places = (ceiling: number): Spot[] => [
		{ x: -half, y: 0, z: 0 },
		{ x: half, y: 0, z: 0 },
		{ x: -half, y: ceiling, z: 0 },
		{ x: half, y: ceiling, z: 0 }
	];
	/** How far each mark is from where this camera would see it. */
	const missed = (camera: PhotoCamera) => {
		const off = places(camera.ceiling).flatMap((spot, i) => {
			const seen = project(camera, spot);
			return [seen.x - corners[i].x, seen.y - corners[i].y];
		});
		for (const [i, edge] of edges.entries()) {
			if (!edge) continue;
			const x = i === 0 ? -half : half;
			// From the line that the floor's edge is on the photo, wherever along it the mark is.
			const from = project(camera, { x, y: 0, z: 0 });
			const to = project(camera, { x, y: 0, z: Math.min(1, Math.max(0.1, camera.z / 2)) });
			const [dx, dy] = [to.x - from.x, to.y - from.y];
			const long = Math.max(1e-9, Math.hypot(dx, dy));
			off.push((dx * (edge.y - from.y) - dy * (edge.x - from.x)) / long);
		}
		return off;
	};
	const off = (v: number[]) => {
		const camera = toCamera(v);
		return [
			...missed(camera),
			(camera.lens - USUAL.lens) * TRUST.lens,
			(camera.y - USUAL.eye) * TRUST.eye,
			(camera.ceiling - USUAL.ceiling) * TRUST.ceiling
		];
	};
	const across = (corners[1].x - corners[0].x + corners[3].x - corners[2].x) / 2;
	const away = (USUAL.lens * wall.width) / across;
	let best: { at: number[]; cost: number } | null = null;
	// A wall seen from the left can look much like one seen from the right.
	for (const yaw of [0, 0.35, -0.35]) {
		const start = [USUAL.lens, yaw, 0, 0, away * Math.sin(yaw), USUAL.eye, away, USUAL.ceiling];
		const found = least(off, start);
		if (found.at.every(Number.isFinite) && (!best || found.cost < best.cost)) best = found;
	}
	if (!best) return null;
	const camera = toCamera(best.at);
	if (camera.lens <= 0.05 || camera.z <= NEAR_M) return null;
	const worst = Math.max(...missed(camera).map(Math.abs));
	return { camera, unlikely: worst > 0.02 || !isLikely(camera, wall.depth) };
}

/** Whether a person could have taken it, in a room like others. A door may let them step back. */
function isLikely({ lens, y, z, ceiling }: PhotoCamera, depth: number): boolean {
	return (
		lens > 0.3 &&
		lens < 2 &&
		y > 0.4 &&
		y < 2.4 &&
		z < depth + 1.5 &&
		ceiling > 2.1 &&
		ceiling < 3.4
	);
}

/** The lines where the walls, the floor and the ceiling meet, as they would be on the photo. */
export function roomLines(
	camera: PhotoCamera,
	{ width }: { width: number },
	ratio: number
): [Point, Point][] {
	const [half, high] = [width / 2, camera.ceiling];
	const near = Math.max(0, camera.z - 0.3);
	const at = (x: number, y: number, z: number): Spot => ({ x, y, z });
	const lines: [Spot, Spot][] = [
		[at(-half, 0, 0), at(half, 0, 0)],
		[at(-half, high, 0), at(half, high, 0)],
		...[-half, half].flatMap((x): [Spot, Spot][] => [
			[at(x, 0, 0), at(x, high, 0)],
			[at(x, 0, 0), at(x, 0, near)],
			[at(x, high, 0), at(x, high, near)]
		])
	];
	return lines.flatMap(([from, to]) => {
		const [a, b] = [seenAt(camera, from, ratio), seenAt(camera, to, ratio)];
		return a && b ? [[a, b] satisfies [Point, Point]] : [];
	});
}

/** A piece and where it stands, in metres on the ground. */
export type Standing = { piece: Furniture; place: Place; at: { x: number; z: number } };

/** Whether any of a piece is likely to be on the photo: its middle or a side of it is. */
export function isOnPhoto(
	{ piece, place, at }: Standing,
	room: Flat,
	side: Side,
	camera: PhotoCamera,
	ratio: number
): boolean {
	const { x, z, turn } = fromWall(at, place.turn, room, side);
	const [w, d] = [piece.width_cm / 200, piece.depth_cm / 200];
	const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
	return [-1, 0, 1].some((i) =>
		[-1, 0, 1].some((j) => {
			const spot = { x: x + i * w * cos + j * d * sin, y: 0.3, z: z - i * w * sin + j * d * cos };
			const seen = seenAt(camera, spot, ratio);
			return seen !== null && seen.x > 0 && seen.x < 1 && seen.y > 0 && seen.y < 1;
		})
	);
}
