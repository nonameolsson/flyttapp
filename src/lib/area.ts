/**
 * The search area (spec 4, 7.10). Areas become a per-household setting with
 * the `search_area` table in milestone 5; until then Simrishamn is the only
 * one. The radius itself is a per-user setting (`user_preferences.radius_km`).
 */
export type SearchArea = {
	name: string;
	/** The point distance is measured from (spec 6, distance to center). */
	center: { lat: number; lng: number };
	/** Qasa's area id, as used in its search (`searchAreas=...`). */
	qasaAreaIdentifier: string;
};

export const SIMRISHAMN: SearchArea = {
	name: 'Simrishamn',
	// Stortorget, Simrishamn.
	center: { lat: 55.5565, lng: 14.3532 },
	qasaAreaIdentifier: 'se/simrishamn'
};

export const SEARCH_AREAS: SearchArea[] = [SIMRISHAMN];
