import { error, json } from '@sveltejs/kit';
import { TRAVEL_MODES } from '#lib/places.ts';
import { loadCommute } from '#lib/server/places.ts';
import type { TravelMode } from '#lib/supabase/database.types.ts';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Every home's travel time to one of the household's places (spec 7.8), for
 * ordering the homes beside the map: `{ minutes: { [listing]: number | null } }`.
 * Only times already computed; a home without one is left out. The database
 * keeps it to the member's own household.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const place = url.searchParams.get('place') ?? '';
	const mode = url.searchParams.get('mode') as TravelMode;
	if (!UUID.test(place) || !TRAVEL_MODES.includes(mode)) error(400, 'Unknown place or mode');
	const times = await loadCommute(locals.supabase, {
		commute_mode: mode,
		commute_place_ids: [place]
	});
	const minutes: Record<string, number | null> = {};
	for (const [id, [time]] of Object.entries(times)) if (time !== undefined) minutes[id] = time;
	return json({ minutes }, { headers: { 'cache-control': 'private, max-age=60' } });
};
