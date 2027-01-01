import { error, fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import {
	parseDoorPlace,
	parseDoorWidth,
	parseHeight,
	parseRatio,
	parseRooms,
	parseScaleForm
} from '#lib/furniture.ts';
import { inNewHome } from '#lib/furniture-choice.ts';
import {
	mirrorBox,
	mirrorLine,
	mirrorMaterials,
	mirrorMeasure,
	mirrorPlace,
	mirrorPoint,
	mirrorScale,
	mirrorTurn,
	turnIf,
	turnMaterials,
	turnState
} from '#lib/plan-mirror.ts';
import { ownOpenings, parseDoorChanges, parseWindows } from '#lib/plan-openings.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { mergeMaterials, parseMaterials } from '#lib/plan-materials.ts';
import { savedReading } from '#lib/plan-reading.ts';
import { floorInText, parseFloor } from '#lib/outside.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { materialsState, photosHash } from '#lib/server/plan-materials.ts';
import { ceilingOf } from '#lib/plan-measure.ts';
import { loadMeasures } from '#lib/server/plan-measures.ts';
import { readingState } from '#lib/server/plan-reading.ts';
import { roomsOf } from '#lib/server/plan-print.ts';
import { detectFacing, isFacing } from '#lib/sun.ts';
import type { Json } from '#lib/supabase/database.types.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Which drawing a form is about, and how what it sends is turned to how it is saved: a page that
 * shows the plan mirrored sends its places mirrored too (`PlanInput.svelte`).
 */
const drawingOf = (form: FormData) => ({
	plan: formText(form, 'plan'),
	turn: turnIf(form.get('mirrored') === '1')
});

/** A form's field with JSON in it; null when it is none. */
function jsonOf(form: FormData, field: string): unknown {
	try {
		return JSON.parse(formText(form, field));
	} catch {
		return null;
	}
}

/**
 * "Does our furniture fit?" (spec 7.21): the household's furniture on a home's
 * floor plan. Row-level security limits every query to the household. Moves
 * are saved by `+server.ts`, one at a time. The furniture itself is the same for every home, and
 * is added and changed under Vi (`us/furniture`).
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [
		listing,
		furniture,
		scales,
		places,
		readings,
		rooms,
		corrections,
		photos,
		cleared,
		looks,
		looksRead,
		measures,
		doors,
		ai
	] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				'id, title, description, address, area, lat, lng, position_looked_up, facing, floor, type, size_m2, listing_source (floor_plans:raw_payload->floorPlans), listing_image (url, position)'
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('furniture')
			.select('id, name, width_cm, depth_cm, height_cm, in_parts, coming, choice')
			.order('created_at')
			// Several alike are added at the same moment.
			.order('name')
			.order('id'),
		locals.supabase
			.from('plan_scale')
			.select('plan_url, ax, ay, bx, by, length_cm, north, ratio')
			.eq('listing_id', params.id),
		locals.supabase
			.from('furniture_place')
			.select('plan_url, furniture_id, x, y, turn')
			.eq('listing_id', params.id),
		locals.supabase
			.from('plan_reading')
			.select('plan_url, reading, failed, attempts, updated_at')
			.eq('listing_id', params.id),
		locals.supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', params.id),
		locals.supabase
			.from('plan_correction')
			.select('plan_url, windows, doors, mirrored')
			.eq('listing_id', params.id),
		locals.supabase
			.from('viewing_photo')
			.select('id')
			.eq('listing_id', params.id)
			.not('uploaded_at', 'is', null)
			.order('created_at')
			.order('id'),
		locals.supabase.from('plan_cleared').select('plan_url, pieces').eq('listing_id', params.id),
		locals.supabase
			.from('plan_materials')
			.select('plan_url, materials')
			.eq('listing_id', params.id),
		locals.supabase
			.from('plan_materials_reading')
			.select('plan_url, materials, photos_hash, failed, attempts, updated_at')
			.eq('listing_id', params.id),
		loadMeasures(locals.supabase, params.id),
		locals.supabase
			.from('plan_door')
			.select('plan_url, x, y, width_cm, is_front')
			.eq('listing_id', params.id),
		aiEnabled() ? aiSwitchedOn(locals.supabase) : false
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	const failed =
		listing.error ??
		furniture.error ??
		scales.error ??
		places.error ??
		rooms.error ??
		// Mirrored, what is moved here would otherwise be saved on the wrong side.
		corrections.error ??
		// A measured door that is left out would change an answer without a word.
		doors.error;
	if (failed || !measures) {
		if (failed) console.error('Loading furniture on a floor plan failed', failed.message);
		error(500, 'The floor plan could not be loaded');
	}
	// Only a suggestion: the page works without it.
	if (cleared.error) console.error('Loading cleared furniture failed', cleared.error.message);
	if (readings.error) console.error('Loading floor plan readings failed', readings.error.message);
	const unseen = looks.error ?? looksRead.error;
	if (unseen) console.error('Loading materials failed', unseen.message);
	// The ad's photos are still there to choose from.
	if (photos.error) console.error('Loading viewing photos failed', photos.error.message);
	if (!listing.data) error(404, 'Not found');

	const { listing_source, listing_image, facing, description, ...home } = listing.data;
	const plans = floorPlansOf(home.id, listing_source);
	const wanted = Number(url.searchParams.get('plan') ?? 1) - 1;
	const open = plans[wanted] ? wanted : 0;
	const plan = plans[open]?.url ?? null;
	const of = <T extends { plan_url: string }>(rows: T[] | null) =>
		rows?.find((row) => row.plan_url === plan) ?? null;
	const correction = of(corrections.data);
	const mirrored = correction?.mirrored ?? false;
	const turn = turnIf(mirrored);
	const own = ownOpenings(correction);
	const scale = of(scales.data);
	const adPhotos = listing_image.toSorted((a, b) => a.position - b.position).map(({ url }) => url);
	// What goes stays off the drawing, with its place kept in case the household changes its mind.
	const pieces = (furniture.data ?? []).filter(inNewHome);
	const shown = new Set(pieces.map(({ id }) => id));
	const standing = (places.data ?? []).filter(({ furniture_id }) => shown.has(furniture_id));
	return {
		listing: home,
		/** The way the balcony faces, as a member picked or the ad says (7.18). */
		facing: isFacing(facing) ? facing : detectFacing(`${home.title ?? ''}\n${description ?? ''}`),
		/** What the ad says about the floor, in its own words. */
		floorInAd: floorInText(`${home.title ?? ''}\n${description ?? ''}`),
		plans,
		open,
		/** Photos that furniture can be drawn on: the household's own from a viewing, and the ad's. */
		photos: {
			own: (photos.data ?? []).map(({ id }) => id),
			ad: adPhotos
		},
		furniture: pieces,
		/** How many pieces are not shown, as they do not come along. */
		leftBehind: (furniture.data?.length ?? 0) - pieces.length,
		/**
		 * The plan is shown left to right. Everything about it here is turned already, and what
		 * the page saves is turned back.
		 */
		mirrored,
		scale: scale && {
			...turn(scale, mirrorScale),
			north: turn(scale.north, mirrorTurn)
		},
		places: standing
			.filter((place) => place.plan_url === plan)
			.map((place) => turn(place, mirrorPlace)),
		/** The home's other drawings, which are printed together with this one. */
		others: plans
			.filter(({ url }) => url !== plan)
			.map(({ url }) => ({
				measured: [...(scales.data ?? []), ...measures].some((row) => row.plan_url === url),
				hasRooms: roomsOf(url, rooms.data ?? [], readings.data ?? []).length > 0,
				placed: standing
					.filter((place) => place.plan_url === url)
					.map(({ furniture_id }) => furniture_id)
			})),
		/** What AI read off this plan, and whether it can be asked. */
		reading: turn(readingState(of(readings.data)), turnState),
		ai,
		/** The rooms as a member corrected them; null while the AI's stand. */
		rooms: turn(parseRooms(of(rooms.data)?.rooms), (all) => all.map(mirrorBox)),
		/** The windows and doors as a member corrected them; null while the AI's stand. */
		own: {
			windows: turn(own.windows, (all) => all.map(mirrorLine)),
			doors: turn(own.doors, (all) => all.map(mirrorPoint))
		},
		/** What the household measured in the rooms on this plan, which corrects it (7.15). */
		measures: measures
			.filter(({ plan_url }) => plan_url === plan)
			.map((measure) => turn(measure, mirrorMeasure)),
		/** How high the ceiling is, in cm, when it is measured. */
		ceiling: ceilingOf(measures),
		/** The doors that the household has measured or said is the front one. */
		doors: (doors.data ?? [])
			.filter((door) => door.plan_url === plan)
			.map((door) => turn(door, mirrorPoint)),
		/** The drawing's own furniture as a member marked it; null while the AI's stands. */
		cleared: turn(parseRooms(of(cleared.data)?.pieces), (all) => all.map(mirrorBox)),
		/** What AI read off the ad's photos about floors, walls and kitchen, for the 3D view. */
		materialsRead: turn(materialsState(of(looksRead.data), photosHash(adPhotos)), turnMaterials),
		/** The rooms and the kitchen that a member has corrected, which count before the AI's. */
		materials: turn(parseMaterials(of(looks.data)?.materials), mirrorMaterials)
	};
};

export const actions: Actions = {
	/** How long the member's line is; everything on the plan follows from it. */
	scale: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const parsed = parseScaleForm(form);
		const ratio = parseRatio(formText(form, 'ratio'));
		if (!parsed.ok || !plan) {
			return fail(400, { scaleProblem: parsed.ok ? ('line' as const) : parsed.problem });
		}
		const { error: saveError } = await locals.supabase.from('plan_scale').upsert({
			listing_id: params.id,
			plan_url: plan,
			...turn(parsed.value, mirrorScale),
			// Without it the feed's estimate waits for the hourly run to look it up.
			...(ratio !== null && { ratio })
		});
		if (saveError) {
			console.error('Saving a floor plan scale failed', saveError.code, saveError.message);
			return fail(500, { scaleProblem: 'failed' as const });
		}
		return { scaled: true };
	},

	/** Where north is on the plan; empty for what AI read. The scale's row is there by then. */
	north: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const typed = formText(form, 'north');
		const north = typed === '' ? null : Number(typed);
		if (north !== null && !(Number.isInteger(north) && north >= 0 && north < 360))
			return fail(400, { northProblem: true });
		const { data, error: saveError } = await locals.supabase
			.from('plan_scale')
			.update({ north: turn(north, mirrorTurn) })
			.eq('listing_id', params.id)
			.eq('plan_url', plan)
			.select('plan_url');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Saving north failed', saveError.code, saveError.message);
			return fail(saveError ? 500 : 404, { northProblem: true });
		}
		return { northed: true };
	},

	/** How many stairs up the home is, which decides what its windows look out over. */
	floor: async ({ request, locals, params }) => {
		const floor = parseFloor(formText(await request.formData(), 'floor'));
		if (floor === null) return fail(400, { floorProblem: true });
		const { error: saveError } = await locals.supabase.rpc('set_listing_floor', {
			p_listing: params.id,
			p_floor: floor
		});
		if (saveError) {
			console.error('Saving the floor failed', saveError.code, saveError.message);
			return fail(500, { floorProblem: true });
		}
		return { floored: true };
	},

	/** How wide a door is; empty takes the measurement back. */
	door: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const at = turn(parseDoorPlace(form), mirrorPoint);
		const width_cm = parseDoorWidth(formText(form, 'width'));
		if (!plan || !at || width_cm === undefined) return fail(400, { doorProblem: true });
		const { error: saveError } = await locals.supabase
			.from('plan_door')
			.upsert({ listing_id: params.id, plan_url: plan, ...at, width_cm });
		if (saveError) {
			console.error('Saving a door failed', saveError.code, saveError.message);
			return fail(500, { doorProblem: true });
		}
		return { doored: true };
	},

	/** A piece's height alone, written beside the answer that rests on it. */
	height: async ({ request, locals }) => {
		const form = await request.formData();
		const height_cm = parseHeight(formText(form, 'height'));
		if (height_cm === undefined) return fail(400, { heightProblem: true });
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.update({ height_cm })
			.eq('id', formText(form, 'id'))
			.select('id');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Saving a height failed', saveError.code, saveError.message);
			return fail(saveError ? 500 : 404, { heightProblem: true });
		}
		return { heightened: true };
	},

	/** Which door is the front one; the database lets go of the one before. */
	front: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const at = turn(parseDoorPlace(form), mirrorPoint);
		if (!plan || !at) return fail(400, { doorProblem: true });
		const { error: saveError } = await locals.supabase
			.from('plan_door')
			.upsert({ listing_id: params.id, plan_url: plan, ...at, is_front: true });
		if (saveError) {
			console.error('Saving the front door failed', saveError.code, saveError.message);
			return fail(500, { doorProblem: true });
		}
		return { doored: true };
	},

	/** Every room on the plan at once, as the member left them. */
	rooms: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const rooms = turn(parseRooms(jsonOf(form, 'rooms')), (all) => all.map(mirrorBox));
		if (!rooms || !plan) return fail(400, { roomsProblem: 'invalid' as const });
		const { error: saveError } = await locals.supabase
			.from('plan_rooms')
			.upsert({ listing_id: params.id, plan_url: plan, rooms: rooms as unknown as Json });
		if (saveError) {
			console.error('Saving the rooms on a floor plan failed', saveError.code, saveError.message);
			return fail(500, { roomsProblem: 'failed' as const });
		}
		return { roomed: true };
	},

	/**
	 * The windows, the doors and a moved balcony, all at once. What the form leaves out is not
	 * changed, so that the AI's stand until a member has said otherwise.
	 */
	openings: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const sent = (field: string) => formText(form, field) !== '';
		const windows = turn(parseWindows(jsonOf(form, 'windows')), (all) => all.map(mirrorLine));
		const rooms = turn(parseRooms(jsonOf(form, 'rooms')), (all) => all.map(mirrorBox));
		const doors = parseDoorChanges(jsonOf(form, 'doors'));
		if (
			!plan ||
			(sent('windows') && !windows) ||
			(sent('doors') && !doors) ||
			(sent('rooms') && !rooms)
		)
			return fail(400, { openingsProblem: true });
		const { error: saveError } = await locals.supabase.rpc('save_plan_openings', {
			p_listing_id: params.id,
			p_plan_url: plan,
			p_windows: windows as unknown as Json,
			p_doors:
				doors?.map((door) => {
					const { x, y, was, ...width } = turn(door, mirrorPoint);
					const before = turn(was, mirrorPoint);
					return { x, y, was_x: before?.x ?? null, was_y: before?.y ?? null, ...width };
				}) ?? null,
			p_rooms: rooms as unknown as Json
		});
		if (saveError) {
			console.error('Saving windows and doors failed', saveError.code, saveError.message);
			return fail(500, { openingsProblem: true });
		}
		return { opened: true };
	},

	/** The plan is drawn the wrong way round, or is not after all. */
	mirror: async ({ request, locals, params }) => {
		const form = await request.formData();
		const plan = formText(form, 'plan');
		if (!plan) return fail(400, { mirrorProblem: true });
		const mirrored = form.get('mirror') === '1';
		const { error: saveError } = await locals.supabase
			.from('plan_correction')
			.upsert({ listing_id: params.id, plan_url: plan, mirrored });
		if (saveError) {
			console.error('Mirroring a floor plan failed', saveError.code, saveError.message);
			return fail(500, { mirrorProblem: true });
		}
		return { mirrored };
	},

	/** The furniture that is drawn on the plan and is to be cleared away, all of it at once. */
	cleared: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const pieces = turn(parseRooms(jsonOf(form, 'pieces')), (all) => all.map(mirrorBox));
		if (!pieces || !plan) return fail(400, { clearedProblem: 'invalid' as const });
		const { error: saveError } = await locals.supabase
			.from('plan_cleared')
			.upsert({ listing_id: params.id, plan_url: plan, pieces: pieces as unknown as Json });
		if (saveError) {
			console.error('Saving cleared furniture failed', saveError.code, saveError.message);
			return fail(500, { clearedProblem: 'failed' as const });
		}
		return { cleared: true };
	},

	/**
	 * What the changed rooms and the kitchen are made of in 3D. The rest is kept as it is in the
	 * database now, which the other member may have changed since this page was opened.
	 */
	materials: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { plan, turn } = drawingOf(form);
		const materials = turn(parseMaterials(jsonOf(form, 'materials')), mirrorMaterials);
		if (!materials || !plan) return fail(400, { materialsProblem: 'invalid' as const });
		const key = { listing_id: params.id, plan_url: plan };
		const [{ data: corrected }, { data: read }] = await Promise.all([
			locals.supabase.from('plan_rooms').select('rooms').match(key).maybeSingle(),
			locals.supabase.from('plan_reading').select('reading').match(key).maybeSingle()
		]);
		const rooms = parseRooms(corrected?.rooms) ?? savedReading(read?.reading)?.rooms ?? [];
		// Again when the other member saved in between.
		for (let tries = 0; tries < 3; tries++) {
			const { data: row, error: readError } = await locals.supabase
				.from('plan_materials')
				.select('materials, updated_at')
				.match(key)
				.maybeSingle();
			if (readError) {
				console.error('Reading materials failed', readError.code, readError.message);
				break;
			}
			// Begun again from AI's reading: nothing that was saved is kept.
			const before = form.get('fresh') ? null : parseMaterials(row?.materials);
			const merged = mergeMaterials(before, materials, rooms) as unknown as Json;
			const { data: saved, error: saveError } = row
				? await locals.supabase
						.from('plan_materials')
						.update({ materials: merged })
						.match({ ...key, updated_at: row.updated_at })
						.select('plan_url')
				: await locals.supabase
						.from('plan_materials')
						.insert({ ...key, materials: merged })
						.select('plan_url');
			if (saved?.length) return { furnished: true };
			// 23505: the other member's first correction came just before.
			if (saveError && saveError.code !== '23505') {
				console.error('Saving materials failed', saveError.code, saveError.message);
				break;
			}
		}
		return fail(500, { materialsProblem: 'failed' as const });
	}
};
