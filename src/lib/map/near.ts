// "Near me" on the map (spec 7.8, issue #194): the arithmetic. The position it
// works on lives in the browser only; nothing here sends or keeps it.
import { distanceKm } from '#lib/scoring.ts';
import { circleRing, listingHasPosition } from './pins.ts';

/** Where the member stands, with how many metres it may be off. */
export type Fix = { lat: number; lng: number; accuracy: number };

/** A home at most this far away counts as close by: about a twelve minute walk. */
export const NEAR_KM = 1;

/**
 * A position that may be off by more than this is too inexact to measure
 * from: a computer placed by its network, or a phone with exact position off.
 */
export const INEXACT_METERS = 500;

/** A step shorter than this is GPS noise, which should not reorder the homes. */
export const STEP_METERS = 15;

export function tooInexact(fix: Fix): boolean {
	return fix.accuracy > INEXACT_METERS;
}

/** Whether a new fix is worth showing: a real step, or a clearly better or worse one. */
export function worthMoving(from: Fix | null, to: Fix): boolean {
	if (!from) return true;
	if (distanceKm(from, to) * 1000 >= STEP_METERS) return true;
	return tooInexact(from) !== tooInexact(to) || Math.abs(from.accuracy - to.accuracy) >= 25;
}

type Placed = { listing: { lat: number | null; lng: number | null } };

/**
 * The homes that have a position, each with how far away it is, nearest first.
 * Homes equally far keep the order they came in (the best score first).
 */
export function nearestFirst<T extends Placed>(
	items: readonly T[],
	from: { lat: number; lng: number }
): (T & { km: number })[] {
	return items
		.filter(({ listing }) => listingHasPosition(listing))
		.map((item) => ({
			...item,
			km: distanceKm({ lat: item.listing.lat!, lng: item.listing.lng! }, from)
		}))
		.sort((a, b) => a.km - b.km);
}

/** A distance as it is said: whole tens of metres, then kilometres. */
export function roundedDistance(km: number): { unit: 'm' | 'km'; value: number } {
	const meters = Math.max(10, Math.round(km * 100) * 10);
	if (meters < 1000) return { unit: 'm', value: meters };
	return { unit: 'km', value: km < 10 ? Math.round(km * 10) / 10 : Math.round(km) };
}

/**
 * What the map keeps in view while it follows the member: the member; with no
 * home close by also the nearest one, so there is something to walk towards;
 * and with an inexact position the whole circle it may be in.
 */
export function followSpots(
	fix: Fix,
	nearest: { lat: number; lng: number; km: number } | null
): [lng: number, lat: number][] {
	if (tooInexact(fix)) return circleRing(fix, fix.accuracy / 1000, 8);
	const me: [number, number] = [fix.lng, fix.lat];
	return nearest && nearest.km > NEAR_KM ? [me, [nearest.lng, nearest.lat]] : [me];
}
