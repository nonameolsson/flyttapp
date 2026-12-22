import { m } from '#lib/paraglide/messages.js';
import { splitMinutes, type TravelRow } from '#lib/places.ts';
import { clockMinus, clockTime, DEPARTURES_WINDOW_MIN, MAX_TRIPS } from '#lib/transit.ts';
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
	driving: () => m.travel_mode_driving(),
	transit: () => m.travel_mode_transit()
};

/** "12 min", "1 h 5 min", "No route", or "Pending" when not computed yet. */
export function travelText(minutes: number | null | undefined): string {
	if (minutes === undefined) return m.travel_not_yet();
	if (minutes === null) return m.travel_no_route();
	const { hours, minutes: rest } = splitMinutes(minutes);
	if (hours === 0) return m.travel_minutes({ minutes: rest });
	return rest === 0 ? m.travel_whole_hours({ hours }) : m.travel_hours({ hours, minutes: rest });
}

const byMode: Record<TravelMode, (inputs: { time: string }) => string> = {
	walking: (inputs) => m.travel_by_walking(inputs),
	cycling: (inputs) => m.travel_by_cycling(inputs),
	driving: (inputs) => m.travel_by_driving(inputs),
	transit: (inputs) => m.travel_by_transit(inputs)
};

/** "5 min by bike"; '' while the time is not known, or when there is no way there. */
export function travelBy(minutes: number | null | undefined, mode: TravelMode): string {
	return typeof minutes === 'number' ? byMode[mode]({ time: travelText(minutes) }) : '';
}

/**
 * An own place's bus and train time in words: "48 min, 1 change · 2 trips
 * arrive 06:30–08:30". In a small town the number of trips says more than
 * the minutes.
 */
export function transitText(row: TravelRow): string {
	const { place, minutes, transit } = row;
	const time = minutes.transit;
	const to = clockTime(place.arrive_by);
	if (time === undefined) return m.transit_searching();
	if (time === null || !transit) return m.transit_none({ to });
	if (transit.changes === null) {
		// The table's own walking time comes from another service and can differ a little.
		return typeof minutes.walking === 'number'
			? m.transit_walk_known()
			: m.transit_walk({ time: travelText(time) });
	}
	return `${travelText(time)}, ${transitDetail(row)}`;
}

/** What follows the minutes of a trip: its changes and how many arrive in time. */
export function transitDetail({ place, transit }: TravelRow): string {
	if (!transit || transit.changes === null) return '';
	const to = clockTime(place.arrive_by);
	const changes =
		transit.changes === 0
			? m.transit_changes_none()
			: transit.changes === 1
				? m.transit_changes_one()
				: m.transit_changes({ count: transit.changes });
	const window = { from: clockMinus(to, DEPARTURES_WINDOW_MIN), to };
	const trips =
		transit.departures === 0
			? m.transit_trips_none(window)
			: transit.departures === 1
				? m.transit_trips_one(window)
				: transit.departures >= MAX_TRIPS
					? m.transit_trips_at_least({ count: transit.departures, ...window })
					: m.transit_trips({ count: transit.departures, ...window });
	return `${changes} · ${trips}`;
}
