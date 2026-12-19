import { MAX_AREAS } from '#lib/area.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { townFromRow, type Town } from '#lib/towns.ts';
import type { PageServerLoad } from './$types';

// The areas themselves come from the app layout, which every page uses for scoring.
export const load: PageServerLoad = async ({ locals }) => {
	const [landlords, areaTowns] = await Promise.all([
		loadLandlords(locals.supabase),
		loadAreaTowns(locals)
	]);
	return { landlords, areaTowns, maxAreas: MAX_AREAS };
};

/**
 * The town each search area was picked from, by area id. Empty when the towns
 * cannot be read, for example before the towns migration is applied.
 */
async function loadAreaTowns(locals: App.Locals): Promise<Record<string, Town>> {
	const { data: areas, error } = await locals.supabase
		.from('search_area')
		.select('id, town_id')
		.not('town_id', 'is', null);
	if (error || !areas || areas.length === 0) return {};

	const ids = [...new Set(areas.map((a) => a.town_id))];
	const { data: towns } = await locals.supabase
		.from('town')
		.select('id, name, municipality, county, lat, lng')
		.in('id', ids);
	const byId = new Map((towns ?? []).map((t) => [t.id, townFromRow(t)]));

	const result: Record<string, Town> = {};
	for (const area of areas) {
		const town = byId.get(area.town_id);
		if (town) result[area.id] = town;
	}
	return result;
}
