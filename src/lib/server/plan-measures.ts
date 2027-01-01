import type { SupabaseClient } from '@supabase/supabase-js';
import {
	parseRooms,
	type Furniture,
	type Place,
	type PlanScale,
	type Point,
	type Room
} from '#lib/furniture.ts';
import type { FloorPlan } from '#lib/listings/floor-plans.ts';
import {
	isDoor,
	unseen,
	type Measure,
	type MeasureChange,
	type OtherMeasure
} from '#lib/plan-measure.ts';
import { ownOpenings } from '#lib/plan-openings.ts';
import { savedReading } from '#lib/plan-reading.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * What the household has measured in a home (issue #346, spec 7.15, 7.21), always with the
 * member's own client: RLS keeps it to the household.
 */

type Client = SupabaseClient<Database>;

/** In the order they were taken; null when they could not be read. */
export async function loadMeasures(supabase: Client, listingId: string): Promise<Measure[] | null> {
	const { data, error } = await supabase
		.from('plan_measure')
		.select(
			'plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok, updated_by, updated_at'
		)
		.eq('listing_id', listingId)
		.order('created_at')
		.order('room');
	if (error) console.error('Loading measurements failed', error.code, error.message);
	return data;
}

/** The doors that are measured, as measurements beside the rooms' own; null when unreadable. */
async function loadDoors(supabase: Client, listingId: string): Promise<Measure[] | null> {
	const { data, error } = await supabase
		.from('plan_door')
		.select('plan_url, x, y, width_cm, updated_by, updated_at')
		.eq('listing_id', listingId)
		.not('width_cm', 'is', null);
	if (error) console.error('Loading measured doors failed', error.code, error.message);
	return (
		data?.map(({ width_cm, ...door }) => ({
			...door,
			room: '',
			width_cm: null,
			length_cm: null,
			height_cm: null,
			door_cm: width_cm,
			width_ok: false,
			length_ok: false
		})) ?? null
	);
}

/** All that can be measured at a viewing: rooms, the ceiling and doors. */
export async function loadMeasuresAndDoors(
	supabase: Client,
	listingId: string
): Promise<Measure[] | null> {
	const [measures, doors] = await Promise.all([
		loadMeasures(supabase, listingId),
		loadDoors(supabase, listingId)
	]);
	return measures && doors && [...measures, ...doors];
}

/** One door's width; which door is the front one stays as it is. */
async function saveDoor(
	supabase: Client,
	userId: string,
	listingId: string,
	{ plan_url, x, y, door_cm, remove, was }: MeasureChange
): Promise<SavedMeasure> {
	if (x === null || y === null) return 'failed';
	const ofDoor = { listing_id: listingId, plan_url, x, y };
	if (!remove && was) {
		const { data: saved, error } = await supabase
			.from('plan_door')
			.select('width_cm, updated_by')
			.match(ofDoor)
			.maybeSingle();
		if (error) {
			console.error('Reading a door failed', error.code, error.message);
			return 'failed';
		}
		if (saved && saved.updated_by !== userId) {
			const lengths = unseen(
				{ door_cm: saved.width_cm },
				{ plan_url, room: '', x, y, door_cm, was }
			);
			if (Object.keys(lengths).length > 0) return { theirs: { by: saved.updated_by, lengths } };
		}
	}
	const { error } = await supabase
		.from('plan_door')
		.upsert({ ...ofDoor, width_cm: remove ? null : (door_cm ?? null) });
	if (error) console.error('Saving a door failed', error.code, error.message);
	return error ? 'failed' : 'saved';
}

type SavedMeasure = 'saved' | 'failed' | { theirs: OtherMeasure };

/**
 * Saves one room's change, of which only the sides that a member changed are sent. A length
 * over one that the other member measured in the meantime is not saved: the page asks.
 */
export async function saveMeasure(
	supabase: Client,
	userId: string,
	listingId: string,
	measure: MeasureChange
): Promise<SavedMeasure> {
	if (isDoor(measure)) return saveDoor(supabase, userId, listingId, measure);
	const { remove, was, plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok } =
		measure;
	const change = { plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok };
	const ofRoom = { listing_id: listingId, plan_url, room };
	if (!remove && was) {
		const { data: saved, error } = await supabase
			.from('plan_measure')
			.select('width_cm, length_cm, height_cm, updated_by')
			.match(ofRoom)
			.maybeSingle();
		if (error) {
			console.error('Reading a measurement failed', error.code, error.message);
			return 'failed';
		}
		if (saved && saved.updated_by !== userId) {
			const lengths = unseen(saved, { ...change, was });
			if (Object.keys(lengths).length > 0) return { theirs: { by: saved.updated_by, lengths } };
		}
	}
	if (!remove) {
		const { error } = await supabase
			.from('plan_measure')
			.upsert({ ...ofRoom, ...change }, { onConflict: 'listing_id,plan_url,room' });
		if (error) {
			console.error('Saving a measurement failed', error.code, error.message);
			return 'failed';
		}
		if (change.width_cm !== null && change.length_cm !== null && change.height_cm !== null)
			return 'saved';
	}
	const removal = supabase.from('plan_measure').delete().match(ofRoom);
	// The last side was taken back: a row that says nothing goes.
	const { error } = await (remove
		? removal
		: removal.is('width_cm', null).is('length_cm', null).is('height_cm', null));
	if (error) console.error('Removing a measurement failed', error.code, error.message);
	return error ? 'failed' : 'saved';
}

/** A floor plan as the viewing page measures by it. */
export type MeasuredPlan = Pick<FloorPlan, 'url' | 'picture'> & {
	/** As a member corrected them, else as AI read them; empty while nobody has. */
	rooms: Room[];
	/** The drawing's width over its height, when it has been read. */
	ratio: number | null;
	/** The line a member saved, else the scale AI read. */
	line: PlanScale | null;
	pieces: { piece: Furniture; place: Place }[];
	/** As a member corrected them, else as AI read them, and the one said to be the front door. */
	doors: Point[];
	front: Point | null;
	wardrobes: Room[];
	/**
	 * The drawing is shown left to right. Everything here is still as on the landlord's, so only
	 * the pictures are turned.
	 */
	mirrored: boolean;
};

/** What is saved about the home's floor plans; `measuredPlans()` puts it together. */
export async function loadPlanRows(supabase: Client, listingId: string) {
	const [scales, readings, corrected, places, fronts, corrections] = await Promise.all([
		supabase
			.from('plan_scale')
			.select('plan_url, ax, ay, bx, by, length_cm')
			.eq('listing_id', listingId),
		supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', listingId),
		supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', listingId),
		supabase
			.from('furniture_place')
			.select('plan_url, x, y, turn, furniture (id, name, width_cm, depth_cm)')
			.eq('listing_id', listingId),
		supabase
			.from('plan_door')
			.select('plan_url, x, y')
			.eq('listing_id', listingId)
			.eq('is_front', true),
		supabase
			.from('plan_correction')
			.select('plan_url, windows, doors, mirrored')
			.eq('listing_id', listingId)
	]);
	for (const { error } of [scales, readings, corrected, places, fronts, corrections])
		if (error) console.error('Loading a floor plan to measure failed', error.code, error.message);
	return {
		scales: scales.data,
		readings: readings.data,
		corrected: corrected.data,
		places: places.data,
		fronts: fronts.data,
		corrections: corrections.data
	};
}

/** The home's floor plans with rooms, scale and furniture. Without them rooms are named by hand. */
export function measuredPlans(
	plans: FloorPlan[],
	{
		scales,
		readings,
		corrected,
		places,
		fronts,
		corrections
	}: Awaited<ReturnType<typeof loadPlanRows>>
): MeasuredPlan[] {
	return plans.map(({ url, picture }) => {
		const ofPlan = <Row extends { plan_url: string }>(rows: Row[] | null) =>
			rows?.find((row) => row.plan_url === url);
		const reading = savedReading(ofPlan(readings)?.reading);
		const correction = ofPlan(corrections);
		return {
			url,
			picture,
			rooms: parseRooms(ofPlan(corrected)?.rooms) ?? reading?.rooms ?? [],
			ratio: reading?.ratio ?? null,
			line: ofPlan(scales) ?? reading?.scale ?? null,
			pieces: (places ?? []).flatMap(({ plan_url, furniture, x, y, turn }) =>
				plan_url === url && furniture ? [{ piece: furniture, place: { x, y, turn } }] : []
			),
			doors: ownOpenings(correction).doors ?? reading?.doors ?? [],
			front: ofPlan(fronts) ?? null,
			wardrobes: reading?.wardrobes ?? [],
			mirrored: correction?.mirrored ?? false
		};
	});
}
