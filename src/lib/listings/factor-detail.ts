// What a factor's points rest on for one listing (spec 7.2): the listing's own
// value beside the member's wish, instead of the rule that scores it.
import { m } from '#lib/paraglide/messages.js';
import {
	distanceText,
	formatAmount,
	formatDay,
	formatNumber,
	formatShortDate,
	unbroken
} from '#lib/listings/labels.ts';
import { travelModeLabel, travelText } from '#lib/places/labels.ts';
import type { CommuteStop } from '#lib/places.ts';
import type { FactorScore, ScoredListing, ScoringListing } from '#lib/scoring.ts';
import type { TravelMode, UserPreferences } from '#lib/supabase/database.types.ts';

type Context = {
	listing: ScoringListing & { available_to?: string | null };
	result: Pick<ScoredListing, 'effectiveRent' | 'distanceKm'>;
	preferences: Pick<
		UserPreferences,
		| 'rent_min'
		| 'rent_max'
		| 'rooms_min'
		| 'rooms_max'
		| 'target_move_in'
		| 'time_zone'
		| 'commute_mode'
		| 'commute_target_min'
		| 'commute_max_min'
	>;
	/** The member's commute places with the minutes to each (spec 7.8). */
	commute: readonly CommuteStop[];
	/** When the home was first posted, or first seen by the app. */
	postedAt: string;
	now?: Date;
};

/** The condition: what described it, then the newest of the renovation and build years. */
function conditionDetail({ condition, build_year, renovation_year }: ScoringListing) {
	const parts: string[] = [];
	if (typeof condition === 'number') parts.push(m.factor_detail_condition_ai());
	else if (condition) parts.push(m.factor_detail_condition_words());
	if (renovation_year && renovation_year >= (build_year ?? 0))
		parts.push(m.factor_detail_renovated({ year: renovation_year }));
	else if (build_year) parts.push(m.factor_detail_built({ year: build_year }));
	return parts.join(', ') || null;
}

/** "Jobbet 72 min": one commute place, with what is known about the way there. */
function stopText({ name, minutes }: CommuteStop): string {
	if (minutes === undefined) return m.commute_stop_searching({ name });
	if (minutes === null) return m.commute_stop_none({ name });
	return m.commute_stop({ name, time: unbroken(travelText(minutes)) });
}

/** The `most` trips worth naming, in their own order: no way there first, then the longest. */
export function longestStops(stops: readonly CommuteStop[], most: number): CommuteStop[] {
	const length = ({ minutes }: CommuteStop) =>
		minutes === null ? Infinity : (minutes ?? -Infinity);
	const chosen = new Set([...stops].sort((a, b) => length(b) - length(a) || 0).slice(0, most));
	return stops.filter((stop) => chosen.has(stop));
}

/**
 * "Bus and train: Work 72 min, School being looked up". With more stops than
 * `most`, the longest are named. Null while nothing is known.
 */
export function commuteText(
	stops: readonly CommuteStop[],
	mode: TravelMode,
	most = stops.length
): string | null {
	if (stops.every((stop) => stop.minutes === undefined)) return null;
	const named = longestStops(stops, most).map(stopText).join(', ');
	const places =
		stops.length > most ? m.commute_stops_more({ named, count: stops.length - most }) : named;
	return m.commute_line({ mode: travelModeLabel[mode](), places });
}

/** The line under a factor's name, or null when the listing or the member gives nothing to show. */
export function factorDetail(
	factor: Pick<FactorScore, 'factor' | 'missing' | 'unused'>,
	{ listing, result, preferences, commute, postedAt, now = new Date() }: Context
): string | null {
	if (factor.missing || factor.unused) return null;
	const day = (value: string) => unbroken(formatShortDate(value, preferences.time_zone, now));

	switch (factor.factor) {
		case 'price':
			return result.effectiveRent === null
				? null
				: result.effectiveRent > preferences.rent_min && preferences.rent_min > 0
					? m.factor_detail_price_full({
							rent: formatAmount(result.effectiveRent),
							limit: formatAmount(preferences.rent_max),
							full: formatAmount(preferences.rent_min)
						})
					: m.factor_detail_price({
							rent: formatAmount(result.effectiveRent),
							limit: formatAmount(preferences.rent_max)
						});
		case 'size': {
			if (listing.rooms === null) return null;
			const min = formatNumber(Number(preferences.rooms_min));
			const max = formatNumber(Number(preferences.rooms_max));
			return m.factor_detail_size({
				rooms: formatNumber(Number(listing.rooms)),
				wanted: min === max ? min : `${min}–${max}`
			});
		}
		case 'freshness':
			return m.factor_detail_freshness({
				date: formatDay(postedAt, preferences.time_zone, now)
			});
		case 'condition':
			return conditionDetail(listing);
		case 'outdoor':
			if (listing.garden) return m.factor_detail_garden();
			return listing.balcony ? m.factor_detail_balcony() : m.factor_detail_no_outdoor();
		case 'distance':
			return result.distanceKm === null ? null : distanceText(result.distanceKm);
		case 'move_in':
			if (!listing.available_from || !preferences.target_move_in) return null;
			return listing.available_to
				? m.factor_detail_move_in_until({
						date: day(listing.available_from),
						until: day(listing.available_to),
						wanted: day(preferences.target_move_in)
					})
				: m.factor_detail_move_in({
						date: day(listing.available_from),
						wanted: day(preferences.target_move_in)
					});
		case 'commute':
			return [
				commuteText(commute, preferences.commute_mode),
				m.commute_limits({
					target: preferences.commute_target_min,
					max: preferences.commute_max_min
				})
			]
				.filter(Boolean)
				.join('. ');
	}
}
