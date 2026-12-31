import { formatNumber } from '#lib/listings/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Facing, SunMonth } from '#lib/sun.ts';
import {
	highlights,
	loud,
	NOISE_RADIUS_M,
	roundDistance,
	type AreaProfile,
	type CloseByKind,
	type Nearest,
	type NoiseKind
} from '#lib/surroundings.ts';

export const kindLabel: Record<CloseByKind | NoiseKind, () => string> = {
	preschool: m.area_kind_preschool,
	school: m.area_kind_school,
	grocery: m.area_kind_grocery,
	pharmacy: m.area_kind_pharmacy,
	park: m.area_kind_park,
	beach: m.area_kind_beach,
	bus: m.area_kind_bus,
	road: m.area_kind_road,
	railway: m.area_kind_railway,
	bar: m.area_kind_bar
};

export const facingLabel: Record<Facing, () => string> = {
	n: m.area_facing_n,
	ne: m.area_facing_ne,
	e: m.area_facing_e,
	se: m.area_facing_se,
	s: m.area_facing_s,
	sw: m.area_facing_sw,
	w: m.area_facing_w,
	nw: m.area_facing_nw
};

export const monthLabel: Record<SunMonth, () => string> = {
	march: m.area_sun_march,
	june: m.area_sun_june,
	december: m.area_sun_december
};

/** A line's name while nothing is found for it: a park or a beach share one. */
export function lineLabel(kinds: readonly CloseByKind[]): string {
	return kinds.length > 1 ? m.area_kind_park_or_beach() : kindLabel[kinds[0]]();
}

/** "120 m" or "1,2 km". */
export function distanceText(metres: number): string {
	const { unit, value } = roundDistance(metres);
	return `${formatNumber(value)}\u00a0${unit}`;
}

/** A place's own name; a road without one goes by its number: "väg 9", "E22". */
export function nameText({ name, ref }: Pick<Nearest, 'name' | 'ref'>): string | null {
	if (name || !ref) return name;
	return /^E ?\d/.test(ref) ? ref.replace(' ', '') : m.area_road_number({ number: ref });
}

/** "Större väg 40 m, mataffär 340 m", one piece per place. */
export function highlightTexts(places: readonly Nearest[]): string[] {
	return places.map(({ kind, metres }, i) => {
		const label = kindLabel[kind]();
		return `${i === 0 ? label : label.toLowerCase()} ${distanceText(metres)}`;
	});
}

/**
 * About the area in one line: what could decide it, or that nothing noisy is
 * near. Null is map data that could not be had. `alerted`: the row around it
 * already names the loud ones in red, so this line starts with the rest.
 */
export function areaAnswer(area: AreaProfile | null, alerted = false): string {
	if (!area) return m.area_unavailable();
	const said = alerted ? loud(area) : [];
	const rest = highlights(area).filter((place) => !said.includes(place));
	const texts = highlightTexts(rest.length > 0 ? rest : highlights(area));
	return texts.length > 0
		? texts.join(' · ')
		: m.area_noise_none({ distance: distanceText(NOISE_RADIUS_M) });
}

/** What may be heard, for the row about the place; null when nothing is close. */
export function noiseAlert(area: AreaProfile | null): string | null {
	return (area && highlightTexts(loud(area)).join(' · ')) || null;
}

/** "8 h 45 min", "9 h" or "45 min". */
export function sunText(minutes: number): string {
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return [hours > 0 && `${hours}\u00a0h`, rest > 0 && `${rest}\u00a0min`].filter(Boolean).join(' ');
}
