// The camera view of nearby homes (spec 7.8): the arithmetic. From how the
// phone is held to where on the screen a home in a given direction is. No
// browser here. Angles are degrees, directions are clockwise from true north.
import { NEAR_KM, nearestFirst, OUTSIDE_KM } from '#lib/map/near.ts';

type Vector = [east: number, north: number, up: number];

/** Where the camera points, and what is up and right on the screen. */
export type Look = { forward: Vector; up: Vector; right: Vector };

const RAD = Math.PI / 180;

/** An angle as a turn from -180 (left) to 180 (right). */
export function turn(degrees: number): number {
	return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/** The direction from one spot to another, 0 to 360 from true north. */
export function bearing(
	from: { lat: number; lng: number },
	to: { lat: number; lng: number }
): number {
	const [lat1, lat2] = [from.lat * RAD, to.lat * RAD];
	const dLng = (to.lng - from.lng) * RAD;
	const east = Math.sin(dLng) * Math.cos(lat2);
	const north = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
	return (Math.atan2(east, north) / RAD + 360) % 360;
}

/**
 * How far east of true north a compass points in Sweden. A plane fitted to the
 * World Magnetic Model 2025 for mid 2027, within 0.8 degrees of it in all of
 * the country (Malmö 5.5, Stockholm 7.9, Kiruna 11.4); it grows by about 0.2 a year.
 */
export function declination({ lat, lng }: { lat: number; lng: number }): number {
	return 6.98 + 0.245 * (lat - 60) + 0.427 * (lng - 15);
}

const scale = ([a, b, c]: Vector, by: number): Vector => [a * by, b * by, c * by];
const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];
const unit = (a: Vector) => scale(a, 1 / Math.hypot(...a));

/**
 * The back camera's look from the browser's orientation angles
 * (Rz(alpha) Rx(beta) Ry(gamma), W3C Device Orientation), with `alpha`
 * already counted from north, on a screen turned by `screenAngle`.
 */
export function lookFrom(alpha: number, beta: number, gamma: number, screenAngle = 0): Look {
	const [a, b, g] = [alpha * RAD, beta * RAD, gamma * RAD];
	const [sa, ca, sb, cb] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)];
	const [sg, cg] = [Math.sin(g), Math.cos(g)];
	// The phone's own axes: its right side, its top, and out of its screen.
	const x: Vector = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
	const y: Vector = [-sa * cb, ca * cb, sb];
	const z: Vector = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
	const [s, c] = [Math.sin(screenAngle * RAD), Math.cos(screenAngle * RAD)];
	return {
		forward: scale(z, -1),
		up: add(scale(y, c), scale(x, s)),
		right: add(scale(x, c), scale(y, -s))
	};
}

/** A step from one look towards the next, so that a trembling sensor does not show. */
export function eased(from: Look | null, to: Look, part: number): Look {
	// Turned round between two readings: there is no way between them.
	if (!from || dot(from.forward, to.forward) < 0 || dot(from.up, to.up) < 0) return to;
	const mix = (a: Vector, b: Vector) => add(scale(a, 1 - part), scale(b, part));
	const forward = unit(mix(from.forward, to.forward));
	const right = unit(cross(forward, mix(from.up, to.up)));
	return { forward, right, up: cross(right, forward) };
}

/** Which way the phone points; when it looks at the ground, which way its top does. */
export function headingOf({ forward, up }: Look): number {
	const [east, north] = forward[2] < 0 ? add(forward, up) : forward;
	return (Math.atan2(east, north) / RAD + 360) % 360;
}

/** Whether the phone points so far down that there is nothing to see. */
export function looksDown({ forward }: Look): boolean {
	return forward[2] < -Math.sin(50 * RAD);
}

/**
 * How far from the screen's middle something at the horizon in that direction
 * is, in pixels right and down; null when it is behind or far out to the side.
 */
export function project(
	{ forward, up, right }: Look,
	direction: number,
	focal: number
): { x: number; y: number } | null {
	const to: Vector = [Math.sin(direction * RAD), Math.cos(direction * RAD), 0];
	const depth = dot(to, forward);
	if (depth < 0.2) return null;
	return { x: (focal * dot(to, right)) / depth, y: (-focal * dot(to, up)) / depth };
}

/**
 * How much of the world the long side of a phone's picture takes in. The
 * browser does not say; phones' main cameras are near this in video, and a few
 * degrees off moves a sign a little at the edges and not at all in the middle.
 */
const LONG_SIDE_DEGREES = 65;

/** The picture's focal length in pixels when it fills the screen and is cut to it. */
export function focalLength(
	screen: { width: number; height: number },
	video: { width: number; height: number }
): number {
	const fill = Math.max(screen.width / video.width, screen.height / video.height);
	const long = Math.max(video.width, video.height) * fill;
	return long / 2 / Math.tan((LONG_SIDE_DEGREES / 2) * RAD);
}

/** The angle something that many pixels wide takes up in the middle of the picture. */
export function angleOf(pixels: number, focal: number): number {
	return (2 * Math.atan(pixels / 2 / focal)) / RAD;
}

/**
 * Whether an iPhone's compass heading can be used as the phone is held now. It
 * says where the phone's top points, which means little once the top points at
 * the sky, and turns right round as the camera passes the horizon.
 */
export function compassHolds(beta: number, gamma: number): boolean {
	return beta > -30 && beta < 70 && Math.abs(gamma) < 45;
}

/**
 * How much to add to an iPhone's `alpha`, which counts from wherever the phone
 * was when it began, for it to count from (magnetic) north.
 */
export function northOffset(alpha: number, compassHeading: number): number {
	return turn(-compassHeading - alpha);
}

/** At most this many homes are shown, the nearest ones. */
export const MOST_HOMES = 12;

/** Nearer than this there is no telling which way a home is. */
const BESIDE_METERS = 15;

/** A position off by more than this puts the signs in the wrong direction. */
export const TOO_ROUGH_METERS = 100;

type Home = { listing: { id: string; lat: number | null; lng: number | null } };
export type Around<T> = {
	/** Homes to show in the picture, nearest first. */
	shown: (T & { km: number; bearing: number })[];
	/** Homes the member stands at, too near for a direction. */
	beside: (T & { km: number })[];
	/** Nothing is close: the nearest home is shown alone. */
	far: boolean;
	/** Homes close by that there was no room for. */
	more: number;
};

/** What the camera shows from a spot: the homes within a kilometre, or the nearest one. */
export function homesAround<T extends Home>(
	items: readonly T[],
	fix: { lat: number; lng: number; accuracy: number }
): Around<T> {
	const homes = nearestFirst(items, fix).filter(({ km }) => km <= OUTSIDE_KM);
	const besideKm = Math.max(BESIDE_METERS, fix.accuracy) / 1000;
	const beside = homes.filter(({ km }) => km <= besideKm);
	const others = homes.slice(beside.length);
	const close = others.filter(({ km }) => km <= NEAR_KM);
	const far = close.length === 0 && beside.length === 0 && others.length > 0;
	const shown = (far ? others.slice(0, 1) : close.slice(0, MOST_HOMES)).map((home) => ({
		...home,
		bearing: bearing(fix, { lat: home.listing.lat!, lng: home.listing.lng! })
	}));
	return { shown, beside, far, more: far ? 0 : close.length - shown.length };
}

/**
 * Puts signs that would cover each other on rows above one another, the
 * nearest lowest. By direction and not by place on the screen, so a sign keeps
 * its row as the phone turns. Those without a row are left out.
 */
export function inRows<T extends { bearing: number }>(
	homes: readonly T[],
	width: number,
	rows: number
): { placed: (T & { row: number })[]; left: number } {
	const placed: (T & { row: number })[] = [];
	for (const home of homes) {
		const taken = new Set(
			placed
				.filter((other) => Math.abs(turn(other.bearing - home.bearing)) < width)
				.map(({ row }) => row)
		);
		let row = 0;
		while (taken.has(row)) row += 1;
		if (row < rows) placed.push({ ...home, row });
	}
	return { placed, left: homes.length - placed.length };
}
