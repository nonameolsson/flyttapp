import type { SupabaseClient } from '@supabase/supabase-js';
import { estimateFor, type Estimate, type PlanFacts } from '#lib/furniture-estimate.ts';
import { parseRooms } from '#lib/furniture.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { readingState } from './plan-reading.ts';

/**
 * Whether the household's furniture seems to have room (spec 7.21), worked out when a page
 * loads and never stored, so that a changed piece, room or scale changes the answer. Row-level
 * security limits every query to the household. `listing` is the one home to answer for. A
 * failed read only leaves the answer out.
 */
export async function loadEstimates(
	supabase: SupabaseClient<Database>,
	listing?: string
): Promise<{
	/** Whether the household has furniture that comes along. */
	any: boolean;
	estimate: (id: string, plans: { url: string }[], canRead: boolean) => Estimate | null;
}> {
	const nothing = { any: false, estimate: () => null };
	const { data: pieces, error } = await supabase
		.from('furniture')
		.select('id, name, width_cm, depth_cm')
		.eq('coming', true)
		.order('created_at')
		.order('name')
		.order('id');
	if (error) console.error('Loading furniture failed', error.message);
	if (!pieces?.length) return nothing;

	let scales = supabase
		.from('plan_scale')
		.select('listing_id, plan_url, ax, ay, bx, by, length_cm, ratio')
		.order('updated_at', { ascending: false });
	let rooms = supabase
		.from('plan_rooms')
		.select('listing_id, plan_url, rooms')
		.order('updated_at', { ascending: false });
	let readings = supabase
		.from('plan_reading')
		.select('listing_id, plan_url, reading, failed, attempts, updated_at')
		.order('updated_at', { ascending: false });
	if (listing) {
		scales = scales.eq('listing_id', listing);
		rooms = rooms.eq('listing_id', listing);
		readings = readings.eq('listing_id', listing);
	}
	const [scaled, corrected, read] = await Promise.all([scales, rooms, readings]);
	if (scaled.error || corrected.error || read.error) {
		// Half of it could give a wrong answer, such as AI's rooms where a member corrected them.
		const failed = scaled.error ?? corrected.error ?? read.error;
		console.error('Loading floor plans for the furniture failed', failed?.message);
		return { ...nothing, any: true };
	}

	const keyOf = (row: { listing_id: string; plan_url: string }) =>
		`${row.listing_id} ${row.plan_url}`;
	const scaleOf = new Map(scaled.data.map((row) => [keyOf(row), row]));
	const roomsOf = new Map(corrected.data.map((row) => [keyOf(row), parseRooms(row.rooms)]));
	const readingOf = new Map(read.data.map((row) => [keyOf(row), row]));
	return {
		any: true,
		estimate: (id, plans, canRead) =>
			estimateFor(
				pieces,
				plans.map(({ url }): PlanFacts => {
					const key = keyOf({ listing_id: id, plan_url: url });
					return {
						scale: scaleOf.get(key) ?? null,
						rooms: roomsOf.get(key) ?? null,
						reading: readingState(readingOf.get(key) ?? null)
					};
				}),
				canRead
			)
	};
}
