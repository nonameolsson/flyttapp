// "Near me" on the map (spec 7.8, issue #194): the arithmetic. The position it
// works on lives in the browser only; nothing here sends or keeps it.
import { distanceKm } from '#lib/scoring.ts';
import { circleRing, listingHasPosition } from './pins.ts';

/**
 * Where the member stands, with how many metres it may be off, and the way
 * they are heading in degrees from north, known only while they move.
 */
export type Fix = { lat: number; lng: number; accuracy: number; heading?: number | null };

/** A home at most this far away counts as close by: about a twelve minute walk. */
export const NEAR_KM = 1;

/** Around that line a step either way changes nothing: far past 1.1 km, close again within 0.9 km. */
const FAR_MARGIN_KM = 0.1;

/**
 * With the nearest home further than this the member is somewhere else
 * entirely, planning: the map and the order are left as they are.
 */
export const OUTSIDE_KM = 30;

/** At most this many close homes are kept in view beside the member. */
const IN_VIEW = 3;

/** Further than this nobody is asked to walk. */
export const WALK_KM = 3;

/** A walk is longer than the straight line, and takes about this many metres a minute. */
const DETOUR = 1.3;
const METERS_PER_MINUTE = 80;

/** A position off by more than this makes tens of metres meaningless. */
const ROUGH_METERS = 50;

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

/** Whether the nearest home is too far to count as close, given what was said before. */
export function isFar(was: boolean | null, km: number): boolean {
	if (was === null) return km > NEAR_KM;
	return was ? km > NEAR_KM - FAR_MARGIN_KM : km > NEAR_KM + FAR_MARGIN_KM;
}

/** A distance as it is said: whole tens of metres, then kilometres. */
export function roundedDistance(km: number): { unit: 'm' | 'km'; value: number } {
	const meters = Math.max(10, Math.round(km * 100) * 10);
	if (meters < 1000) return { unit: 'm', value: meters };
	return { unit: 'km', value: km < 10 ? Math.round(km * 10) / 10 : Math.round(km) };
}

/**
 * A distance from a position that may be off: "close by" when it is within
 * that, otherwise rounded to it and said as "about".
 */
export function distanceFrom(
	km: number,
	accuracy: number
): { close: true } | { close: false; about: boolean; unit: 'm' | 'km'; value: number } {
	if (accuracy <= ROUGH_METERS) return { close: false, about: false, ...roundedDistance(km) };
	const meters = km * 1000;
	if (meters <= accuracy) return { close: true };
	const step = accuracy <= 100 ? 50 : accuracy <= 250 ? 100 : 500;
	const rounded = Math.max(step, Math.round(meters / step) * step);
	return { close: false, about: true, ...roundedDistance(rounded / 1000) };
}

/** About how many minutes it is to walk to a home that far off as the crow flies. */
export function walkMinutes(km: number): number {
	return Math.max(1, Math.round((km * 1000 * DETOUR) / METERS_PER_MINUTE));
}

type Spot = { lat: number; lng: number };

/**
 * What the map keeps in view while it follows the member: the member, with the
 * chosen home if there is one, otherwise the nearest homes close by (or the
 * nearest one at all, so there is something to walk towards); and with an
 * inexact position the whole circle it may be in.
 */
export function followSpots(
	fix: Fix,
	nearest: readonly (Spot & { km: number })[],
	chosen: Spot | null = null
): [lng: number, lat: number][] {
	const chosenSpot: [number, number][] = chosen ? [[chosen.lng, chosen.lat]] : [];
	if (tooInexact(fix)) return [...circleRing(fix, fix.accuracy / 1000, 8), ...chosenSpot];
	const me: [number, number] = [fix.lng, fix.lat];
	if (chosen) return [me, ...chosenSpot];
	const close = nearest.filter((home) => home.km <= NEAR_KM).slice(0, IN_VIEW);
	const homes = close.length > 0 ? close : nearest.slice(0, 1);
	return [me, ...homes.map(({ lat, lng }): [number, number] => [lng, lat])];
}
