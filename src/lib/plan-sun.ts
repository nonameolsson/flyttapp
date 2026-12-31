import type { Flat, HomeModel, Light } from '#lib/plan-model.ts';
import {
	facingDegrees,
	FACINGS,
	shinesOn,
	sunWindows,
	type Facing,
	type Sun,
	type SunDay
} from '#lib/sun.ts';

/**
 * When the sun reaches the rooms of a home (spec 7.21), from its windows on the floor plan and
 * where north is. Only the home's own walls are counted, as nothing else is known: not the
 * houses and trees around it, nor the balcony above. North is degrees clockwise from up on the
 * drawing.
 */

const RAD = Math.PI / 180;
const round = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Which way out through an opening is, in degrees clockwise from up on the drawing. */
const wayOut = ({ across }: Light, out: 1 | -1) =>
	across === 'x' ? (out > 0 ? 90 : 270) : out > 0 ? 180 : 0;

/** The way a direction on the drawing is by the compass, as one of eight. */
export const compassWay = (onDrawing: number, north: number): Facing =>
	FACINGS[Math.round(round(onDrawing - north) / 45) % 8];

/** Which way the balcony is from the home on the drawing; null without one, or with two that differ. */
export function balconyWay({ lights }: HomeModel): number | null {
	const ways = new Set(
		lights.flatMap((light) =>
			light.to !== null ? light.into.map(({ out }) => wayOut(light, out)) : []
		)
	);
	return ways.size === 1 ? [...ways][0] : null;
}

/** Where north is when the balcony, which is this way on the drawing, faces that way. */
export const northFromBalcony = (way: number, facing: Facing) => round(way - facingDegrees(facing));

/** Whether two directions are so far apart that one of them must be wrong. */
export const disagree = (a: number, b: number) => Math.abs(round(a - b + 180) - 180) > 67.5;

/** The way towards the sun on the drawing. */
export function towardsSun(sun: Sun, north: number) {
	const heading = (sun.azimuth + north) * RAD;
	return { x: Math.sin(heading), z: -Math.cos(heading) };
}

/** Whether a straight line from a point goes through a box. */
function crosses(box: Flat, at: { x: number; z: number }, way: { x: number; z: number }) {
	let [enters, leaves] = [0, Infinity];
	for (const axis of ['x', 'z'] as const) {
		const [low, high] = [box[`${axis}1`], box[`${axis}2`]];
		if (Math.abs(way[axis]) < 1e-9) {
			if (at[axis] <= low || at[axis] >= high) return false;
			continue;
		}
		const [one, two] = [(low - at[axis]) / way[axis], (high - at[axis]) / way[axis]];
		enters = Math.max(enters, Math.min(one, two));
		leaves = Math.min(leaves, Math.max(one, two));
	}
	return enters < leaves - 1e-6;
}

const ACROSS = [0.25, 0.5, 0.75];

const covers = (box: Flat, x: number, z: number) =>
	x > box.x1 && x < box.x2 && z > box.z1 && z < box.z2;
/** Whether a door is to a balcony or a patio, and so of glass. */
export const isGlass = ({ lights }: HomeModel, door: Flat) =>
	lights.some((light) => covers(light, (door.x1 + door.x2) / 2, (door.z1 + door.z2) / 2));
/** Whether a door leads from one room to another. */
export const isBetween = ({ ways }: HomeModel, door: Flat) =>
	ways.some(({ x, z }) => covers(door, x, z));

/** Whether the sun shines into a room, or on a balcony, counted as if the building goes on upwards. */
export function isLit(home: HomeModel, room: number, sun: Sun, north: number): boolean {
	const way = towardsSun(sun, north);
	const solid = [
		...home.walls.filter(({ rail }) => !rail),
		...home.doors.filter((door) => !isGlass(home, door))
	];
	const isFree = (at: { x: number; z: number }) => !solid.some((box) => crosses(box, at, way));
	const floor = home.floors[room];
	if (floor.outside || floor.glazed) {
		// A good part of it, not only a corner.
		const spots = ACROSS.flatMap((x) =>
			ACROSS.map((z) => ({
				x: floor.x1 + (floor.x2 - floor.x1) * x,
				z: floor.z1 + (floor.z2 - floor.z1) * z
			}))
		);
		return spots.filter(isFree).length >= 3;
	}
	return home.lights.some((light) =>
		light.into.some(({ room: lit, out }) => {
			if (lit !== room || !shinesOn(sun, wayOut(light, out) - north)) return false;
			// From just outside the glass.
			const edge = light[`${light.across}${out > 0 ? 2 : 1}`] + out * 1e-3;
			return ACROSS.some((share) =>
				isFree(
					light.across === 'x'
						? { x: edge, z: light.z1 + (light.z2 - light.z1) * share }
						: { x: light.x1 + (light.x2 - light.x1) * share, z: edge }
				)
			);
		})
	);
}

export type RoomSun = Omit<SunDay, 'month'> & {
	room: number;
	/** It has a window, a balcony door or no roof; without one, nothing can be said. */
	open: boolean;
};

/** When the sun reaches each room on a day, in the rooms' order. */
export function sunInHome(
	home: HomeModel,
	north: number,
	{ lat, lng }: { lat: number; lng: number },
	date: string
): RoomSun[] {
	return home.floors.map(({ outside, glazed }, room) => ({
		room,
		open:
			outside || glazed || home.lights.some(({ into }) => into.some((one) => one.room === room)),
		...sunWindows(lat, lng, date, (sun) => isLit(home, room, sun, north))
	}));
}
