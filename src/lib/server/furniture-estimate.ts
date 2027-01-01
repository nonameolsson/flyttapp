import type { SupabaseClient } from '@supabase/supabase-js';
import { estimateFor, type Estimate, type PlanFacts } from '#lib/furniture-estimate.ts';
import { parseRooms } from '#lib/furniture.ts';
import { ownOpenings, withOwn } from '#lib/plan-openings.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { readingState } from './plan-reading.ts';

/**
 * Whether the household's furniture seems to have room (spec 7.21), worked out when a page
 * loads and never stored, so that a changed piece, room or scale changes the answer. Row-level
 * security limits every query to the household. `listing` is the one home to answer for. A
 * failed read leaves the answers out and says so (`failed`).
 */
export async function loadEstimates(
	supabase: SupabaseClient<Database>,
	listing?: string
): Promise<{
	/** Whether the household has furniture that comes along. */
	any: boolean;
	/** Whether it has saved any furniture, also what does not come along. */
	saved: boolean;
	/** A read failed, so no home has an estimate now: the pages say so. */
	failed: boolean;
	estimate: (id: string, plans: { url: string }[], canRead: boolean) => Estimate | null;
}> {
	const failure = { any: true, saved: true, failed: true, estimate: () => null };
	const { data: saved, error } = await supabase
		.from('furniture')
		.select('id, name, width_cm, depth_cm, coming')
		.order('created_at')
		.order('name')
		.order('id');
	if (error) {
		console.error('Loading furniture failed', error.message);
		return failure;
	}
	const pieces = saved.filter((piece) => piece.coming);
	if (pieces.length === 0) {
		return { any: false, saved: saved.length > 0, failed: false, estimate: () => null };
	}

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
	let corrections = supabase
		.from('plan_correction')
		.select('listing_id, plan_url, windows, doors')
		.order('updated_at', { ascending: false });
	let measures = supabase
		.from('plan_measure')
		.select('listing_id, plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok')
		.neq('plan_url', '')
		.order('created_at')
		.order('room');
	if (listing) {
		scales = scales.eq('listing_id', listing);
		rooms = rooms.eq('listing_id', listing);
		readings = readings.eq('listing_id', listing);
		corrections = corrections.eq('listing_id', listing);
		measures = measures.eq('listing_id', listing);
	}
	const [scaled, corrected, read, opened, measured] = await Promise.all([
		scales,
		rooms,
		readings,
		corrections,
		measures
	]);
	if (scaled.error || corrected.error || read.error || opened.error || measured.error) {
		// Half of it could give a wrong answer, such as AI's rooms where a member corrected them.
		const failed = scaled.error ?? corrected.error ?? read.error ?? opened.error ?? measured.error;
		console.error('Loading floor plans for the furniture failed', failed?.message);
		return failure;
	}

	const keyOf = (row: { listing_id: string; plan_url: string }) =>
		`${row.listing_id} ${row.plan_url}`;
	const scaleOf = new Map(scaled.data.map((row) => [keyOf(row), row]));
	const roomsOf = new Map(corrected.data.map((row) => [keyOf(row), parseRooms(row.rooms)]));
	const measuresOf = Map.groupBy(measured.data, keyOf);
	const ownOf = new Map(opened.data.map((row) => [keyOf(row), ownOpenings(row)]));
	const readingOf = new Map(read.data.map((row) => [keyOf(row), row]));
	return {
		any: true,
		saved: true,
		failed: false,
		estimate: (id, plans, canRead) =>
			estimateFor(
				pieces,
				plans.map(({ url }): PlanFacts => {
					const key = keyOf({ listing_id: id, plan_url: url });
					const read = readingState(readingOf.get(key) ?? null);
					const own = ownOf.get(key);
					return {
						scale: scaleOf.get(key) ?? null,
						rooms: roomsOf.get(key) ?? null,
						measures: measuresOf.get(key) ?? [],
						// A door that a member moved takes floor where it is now.
						reading:
							read.status === 'done' && own
								? { ...read, reading: withOwn(read.reading, own) }
								: read
					};
				}),
				canRead
			)
	};
}
