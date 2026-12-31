import { error, fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import {
	alikeNames,
	parseCount,
	parseFurnitureForm,
	parseRooms,
	parseScaleForm
} from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { readingState } from '#lib/server/plan-reading.ts';
import { detectFacing, isFacing } from '#lib/sun.ts';
import type { Json } from '#lib/supabase/database.types.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * "Does our furniture fit?" (spec 7.21): the household's furniture on a home's
 * floor plan. Row-level security limits every query to the household. Moves
 * are saved by `+server.ts`, one at a time.
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const [listing, furniture, scales, places, readings, rooms, photos, cleared, ai] =
		await Promise.all([
			locals.supabase
				.from('listing')
				.select(
					'id, title, description, address, area, lat, lng, position_looked_up, facing, type, size_m2, listing_source (floor_plans:raw_payload->floorPlans), listing_image (url, position)'
				)
				.eq('id', params.id)
				.maybeSingle(),
			locals.supabase
				.from('furniture')
				.select('id, name, width_cm, depth_cm')
				.order('created_at')
				// Several alike are added at the same moment.
				.order('name')
				.order('id'),
			locals.supabase
				.from('plan_scale')
				.select('plan_url, ax, ay, bx, by, length_cm, north')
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
				.from('viewing_photo')
				.select('id')
				.eq('listing_id', params.id)
				.not('uploaded_at', 'is', null)
				.order('created_at')
				.order('id'),
			locals.supabase.from('plan_cleared').select('plan_url, pieces').eq('listing_id', params.id),
			aiEnabled() ? aiSwitchedOn(locals.supabase) : false
		]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	const failed = listing.error ?? furniture.error ?? scales.error ?? places.error ?? rooms.error;
	if (failed) {
		console.error('Loading furniture on a floor plan failed', failed.message);
		error(500, 'The floor plan could not be loaded');
	}
	// Only a suggestion: the page works without it.
	if (cleared.error) console.error('Loading cleared furniture failed', cleared.error.message);
	if (readings.error) console.error('Loading floor plan readings failed', readings.error.message);
	// The ad's photos are still there to choose from.
	if (photos.error) console.error('Loading viewing photos failed', photos.error.message);
	if (!listing.data) error(404, 'Not found');

	const { listing_source, listing_image, facing, description, ...home } = listing.data;
	const plans = floorPlansOf(home.id, listing_source);
	const wanted = Number(url.searchParams.get('plan') ?? 1) - 1;
	const open = plans[wanted] ? wanted : 0;
	const plan = plans[open]?.url ?? null;
	return {
		listing: home,
		/** The way the balcony faces, as a member picked or the ad says (7.18). */
		facing: isFacing(facing) ? facing : detectFacing(`${home.title ?? ''}\n${description ?? ''}`),
		plans,
		open,
		/** Photos that furniture can be drawn on: the household's own from a viewing, and the ad's. */
		photos: {
			own: (photos.data ?? []).map(({ id }) => id),
			ad: listing_image.toSorted((a, b) => a.position - b.position).map(({ url }) => url)
		},
		furniture: furniture.data ?? [],
		scale: scales.data?.find((scale) => scale.plan_url === plan) ?? null,
		places: (places.data ?? []).filter((place) => place.plan_url === plan),
		/** What AI read off this plan, and whether it can be asked. */
		reading: readingState(readings.data?.find((row) => row.plan_url === plan) ?? null),
		ai,
		/** The rooms as a member corrected them; null while the AI's stand. */
		rooms: parseRooms(rooms.data?.find((row) => row.plan_url === plan)?.rooms),
		/** The drawing's own furniture as a member marked it; null while the AI's stands. */
		cleared: parseRooms(cleared.data?.find((row) => row.plan_url === plan)?.pieces)
	};
};

function typedValues(form: FormData) {
	return {
		name: formText(form, 'name'),
		width: formText(form, 'width'),
		depth: formText(form, 'depth'),
		count: formText(form, 'count')
	};
}

export const actions: Actions = {
	/** How long the member's line is; everything on the plan follows from it. */
	scale: async ({ request, locals, params }) => {
		const form = await request.formData();
		const plan = formText(form, 'plan');
		const parsed = parseScaleForm(form);
		if (!parsed.ok || !plan) {
			return fail(400, { scaleProblem: parsed.ok ? ('line' as const) : parsed.problem });
		}
		const { error: saveError } = await locals.supabase
			.from('plan_scale')
			.upsert({ listing_id: params.id, plan_url: plan, ...parsed.value });
		if (saveError) {
			console.error('Saving a floor plan scale failed', saveError.code, saveError.message);
			return fail(500, { scaleProblem: 'failed' as const });
		}
		return { scaled: true };
	},

	/** Where north is on the plan; empty for what AI read. The scale's row is there by then. */
	north: async ({ request, locals, params }) => {
		const form = await request.formData();
		const typed = formText(form, 'north');
		const north = typed === '' ? null : Number(typed);
		if (north !== null && !(Number.isInteger(north) && north >= 0 && north < 360))
			return fail(400, { northProblem: true });
		const { data, error: saveError } = await locals.supabase
			.from('plan_scale')
			.update({ north })
			.eq('listing_id', params.id)
			.eq('plan_url', formText(form, 'plan'))
			.select('plan_url');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Saving north failed', saveError.code, saveError.message);
			return fail(saveError ? 500 : 404, { northProblem: true });
		}
		return { northed: true };
	},

	/** Every room on the plan at once, as the member left them. */
	rooms: async ({ request, locals, params }) => {
		const form = await request.formData();
		const plan = formText(form, 'plan');
		let rooms: ReturnType<typeof parseRooms> = null;
		try {
			rooms = parseRooms(JSON.parse(formText(form, 'rooms')));
		} catch {
			// Not JSON, so not rooms.
		}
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

	/** The furniture that is drawn on the plan and is to be cleared away, all of it at once. */
	cleared: async ({ request, locals, params }) => {
		const form = await request.formData();
		const plan = formText(form, 'plan');
		let pieces: ReturnType<typeof parseRooms> = null;
		try {
			pieces = parseRooms(JSON.parse(formText(form, 'pieces')));
		} catch {
			// Not JSON, so not furniture.
		}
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

	add: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseFurnitureForm(form);
		const count = parseCount(formText(form, 'count'));
		if (!parsed.ok || !count) {
			const errors = { ...(!parsed.ok && parsed.errors), ...(!count && { count: true as const }) };
			return fail(400, { id: 'new', errors, values: typedValues(form) });
		}
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.insert(alikeNames(parsed.value.name, count).map((name) => ({ ...parsed.value, name })))
			.select('id');
		if (saveError) {
			const full = saveError.message === 'too_much_furniture';
			if (!full) console.error('Adding furniture failed', saveError.code, saveError.message);
			return fail(full ? 400 : 500, {
				id: 'new',
				saveError: full ? ('full' as const) : ('failed' as const),
				values: typedValues(form)
			});
		}
		return { added: { ids: data.map(({ id }) => id), name: parsed.value.name } };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const parsed = parseFurnitureForm(form);
		if (!parsed.ok) return fail(400, { id, errors: parsed.errors, values: typedValues(form) });
		const { data, error: saveError } = await locals.supabase
			.from('furniture')
			.update(parsed.value)
			.eq('id', id)
			.select('id');
		if (saveError || data.length === 0) {
			if (saveError) console.error('Changing furniture failed', saveError.code, saveError.message);
			return fail(saveError ? 500 : 404, {
				id,
				saveError: 'failed' as const,
				values: typedValues(form)
			});
		}
		return { saved: id };
	},

	/** Gone from every home's plan too. */
	remove: async ({ request, locals }) => {
		const { error: removeError } = await locals.supabase
			.from('furniture')
			.delete()
			.eq('id', formText(await request.formData(), 'id'));
		if (removeError) {
			console.error('Removing furniture failed', removeError.code, removeError.message);
			return fail(500, { actionError: true });
		}
		return { removed: true };
	}
};
