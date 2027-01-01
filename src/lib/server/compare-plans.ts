import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRooms, type Furniture, type Place } from '#lib/furniture.ts';
import { isMeasured, type HomeToCompare, type PlanToCompare } from '#lib/listings/compare-plans.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { listingName } from '#lib/listings/labels.ts';
import { mirrorBox, mirrorMeasure, mirrorPlace, mirrorScale, turnIf } from '#lib/plan-mirror.ts';
import { savedReading } from '#lib/plan-reading.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The floor plans of the homes that are compared (issue #345, spec 7.3, 7.21). Read with the
 * member's own client: row-level security limits every query to the household.
 */

type Client = SupabaseClient<Database>;

/** The homes' plans with their scale and rooms, in the order asked for; null when unreadable. */
async function loadPlans(supabase: Client, ids: string[]): Promise<HomeToCompare[] | null> {
	const [listings, scales, rooms, readings, corrections, measures] = await Promise.all([
		supabase
			.from('listing')
			.select(
				'id, title, address, type, size_m2, listing_source (floor_plans:raw_payload->floorPlans)'
			)
			.in('id', ids),
		supabase
			.from('plan_scale')
			.select('listing_id, plan_url, ax, ay, bx, by, length_cm, ratio')
			.in('listing_id', ids),
		supabase.from('plan_rooms').select('listing_id, plan_url, rooms').in('listing_id', ids),
		supabase.from('plan_reading').select('listing_id, plan_url, reading').in('listing_id', ids),
		supabase.from('plan_correction').select('listing_id, plan_url, mirrored').in('listing_id', ids),
		supabase
			.from('plan_measure')
			.select(
				'listing_id, plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok'
			)
			.in('listing_id', ids)
			.neq('plan_url', '')
			.order('created_at')
			.order('room')
	]);
	// Half of it could give a wrong size, such as AI's rooms where a member corrected them.
	const failed = [listings, scales, rooms, readings, corrections, measures].find(
		({ error }) => error
	)?.error;
	if (failed || !listings.data) {
		console.error('Loading floor plans to compare failed', failed?.message);
		return null;
	}
	return ids.flatMap((id): HomeToCompare[] => {
		const home = listings.data.find((row) => row.id === id);
		if (!home) return [];
		const plans = floorPlansOf(id, home.listing_source).map(({ url, picture }, i) => {
			const isThis = (row: { listing_id: string; plan_url: string }) =>
				row.listing_id === id && row.plan_url === url;
			const own = scales.data?.find(isThis) ?? null;
			const corrected = parseRooms(rooms.data?.find(isThis)?.rooms);
			const read = savedReading(readings.data?.find(isThis)?.reading);
			const mirrored = corrections.data?.find(isThis)?.mirrored ?? false;
			const turn = turnIf(mirrored);
			return {
				url,
				drawing: i + 1,
				picture,
				mirrored,
				scale: turn(own ?? read?.scale ?? null, mirrorScale),
				guessed: !own && !(measures.data ?? []).some(isThis),
				rooms: turn(corrected ?? read?.rooms ?? [], (all) => all.map(mirrorBox)),
				measures: (measures.data ?? [])
					.filter(isThis)
					.map((measure) => turn(measure, mirrorMeasure)),
				// A member who has set both has said that it can be measured.
				tilted: read?.kind === 'tilted' && !(own && corrected),
				ratio: own?.ratio ?? read?.ratio ?? null,
				drawn: turn(read?.furniture ?? [], (all) => all.map(mirrorBox)),
				places: {}
			} satisfies PlanToCompare;
		});
		return [{ id, name: listingName(home), size: home.size_m2, plans }];
	});
}

/** Whether at least two of the homes have a plan with rooms and a scale. */
export async function canComparePlans(supabase: Client, ids: string[]): Promise<boolean> {
	const homes = await loadPlans(supabase, ids);
	return homes !== null && homes.filter(isMeasured).length > 1;
}

/** All that the page shows: the plans, and the furniture that comes along where it stands. */
export async function loadPlansToCompare(
	supabase: Client,
	ids: string[]
): Promise<{ homes: HomeToCompare[]; furniture: Furniture[] } | null> {
	const [homes, furniture, places, cleared] = await Promise.all([
		loadPlans(supabase, ids),
		supabase
			.from('furniture')
			.select('id, name, width_cm, depth_cm')
			// What stays behind takes no floor in the new home.
			.eq('coming', true)
			.order('created_at')
			.order('name')
			.order('id'),
		supabase
			.from('furniture_place')
			.select('listing_id, plan_url, furniture_id, x, y, turn')
			.in('listing_id', ids),
		supabase.from('plan_cleared').select('listing_id, plan_url, pieces').in('listing_id', ids)
	]);
	const failed = furniture.error ?? places.error;
	if (failed) console.error('Loading furniture to compare failed', failed.message);
	if (!homes || !furniture.data || !places.data) return null;
	// The drawing's own furniture then shows as AI saw it.
	if (cleared.error) console.error('Loading cleared furniture failed', cleared.error.message);
	return {
		furniture: furniture.data,
		homes: homes.map((home) => ({
			...home,
			plans: home.plans.map((plan) => {
				const isThis = (row: { listing_id: string; plan_url: string }) =>
					row.listing_id === home.id && row.plan_url === plan.url;
				const turn = turnIf(plan.mirrored);
				return {
					...plan,
					drawn:
						turn(parseRooms(cleared.data?.find(isThis)?.pieces), (all) => all.map(mirrorBox)) ??
						plan.drawn,
					places: Object.fromEntries(
						places.data.filter(isThis).map((place): [string, Place] => {
							const { x, y, turn: way } = turn(place, mirrorPlace);
							return [place.furniture_id, { x, y, turn: way }];
						})
					)
				};
			})
		}))
	};
}
