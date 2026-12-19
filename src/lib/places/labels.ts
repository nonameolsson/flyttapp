import { m } from '#lib/paraglide/messages.js';
import { splitMinutes } from '#lib/places.ts';
import type { PlaceCategory, TravelMode } from '#lib/supabase/database.types.ts';

/** What each kind of place is called (spec 7.8). */
export const placeCategoryLabel: Record<PlaceCategory, () => string> = {
	work: () => m.place_category_work(),
	school: () => m.place_category_school(),
	family: () => m.place_category_family(),
	other: () => m.place_category_other(),
	grocery: () => m.place_category_grocery(),
	health: () => m.place_category_health(),
	centre: () => m.place_category_centre(),
	bus: () => m.place_category_bus()
};

export const travelModeLabel: Record<TravelMode, () => string> = {
	walking: () => m.travel_mode_walking(),
	cycling: () => m.travel_mode_cycling(),
	driving: () => m.travel_mode_driving()
};

/** "12 min", "1 h 5 min", "No route", or "Pending" when not computed yet. */
export function travelText(minutes: number | null | undefined): string {
	if (minutes === undefined) return m.travel_not_yet();
	if (minutes === null) return m.travel_no_route();
	const { hours, minutes: rest } = splitMinutes(minutes);
	return hours > 0 ? m.travel_hours({ hours, minutes: rest }) : m.travel_minutes({ minutes: rest });
}
