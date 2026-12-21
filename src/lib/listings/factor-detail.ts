// What a factor's points rest on for one listing (spec 7.2): the listing's own
// value beside the member's wish, instead of the rule that scores it.
import { m } from '#lib/paraglide/messages.js';
import {
	formatAmount,
	formatDay,
	formatNumber,
	formatShortDate,
	unbroken
} from '#lib/listings/labels.ts';
import type { FactorScore, ScoredListing, ScoringListing } from '#lib/scoring.ts';
import type { UserPreferences } from '#lib/supabase/database.types.ts';

type Context = {
	listing: ScoringListing;
	result: Pick<ScoredListing, 'effectiveRent' | 'distanceKm'>;
	preferences: Pick<
		UserPreferences,
		'rent_max' | 'rooms_min' | 'rooms_max' | 'target_move_in' | 'time_zone'
	>;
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

/** The line under a factor's name, or null when the listing or the member gives nothing to show. */
export function factorDetail(
	factor: Pick<FactorScore, 'factor' | 'missing' | 'unused'>,
	{ listing, result, preferences, postedAt, now = new Date() }: Context
): string | null {
	if (factor.missing || factor.unused) return null;
	const day = (value: string) => unbroken(formatShortDate(value, preferences.time_zone, now));

	switch (factor.factor) {
		case 'price':
			return result.effectiveRent === null
				? null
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
			return result.distanceKm === null
				? null
				: m.listing_distance({ km: formatNumber(result.distanceKm) });
		case 'move_in':
			return listing.available_from && preferences.target_move_in
				? m.factor_detail_move_in({
						date: day(listing.available_from),
						wanted: day(preferences.target_move_in)
					})
				: null;
		case 'commute':
			return listing.commute?.length
				? listing.commute
						.map((minutes) =>
							minutes === null
								? m.factor_detail_no_route()
								: m.factor_detail_minutes({ minutes: Math.round(Number(minutes)) })
						)
						.join(', ')
				: null;
	}
}
