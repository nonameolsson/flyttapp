import { fail } from '@sveltejs/kit';
import { databaseErrorCode } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { listingName } from '#lib/listings/labels.ts';
import {
	MAX_OWN_PLACES,
	parseCommuteForm,
	parsePlaceForm,
	placeLocation,
	sortPlaces,
	type PlaceInput
} from '#lib/places.ts';
import { runPlaces } from '#lib/server/operations.ts';
import { geocodeAddress, travelTimesEnabled } from '#lib/server/places.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { transitEnabled } from '#lib/server/transit.ts';
import { parseClockTime } from '#lib/transit.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Places for travel times (spec 7.8): the household's own places, added by
 * address or coordinates, and each search area's default places, which a
 * member can hide. The areas themselves come from the app layout.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const from = url.searchParams.get('home');
	const [{ data, error }, { data: commute }, home] = await Promise.all([
		locals.supabase
			.from('place')
			.select(
				'id, name, category, lat, lng, address, is_default, search_area_id, hidden, arrive_by'
			)
			.order('created_at'),
		// The member's own commute settings (spec 6).
		locals.supabase
			.from('user_preferences')
			.select(
				'weight_commute, commute_mode, commute_target_min, commute_max_min, commute_place_ids'
			)
			.eq('user_id', locals.user!.id)
			.single(),
		// The home whose page offered the travel time, to go back to.
		from
			? locals.supabase
					.from('listing')
					.select('id, title, address, type')
					.eq('id', from)
					.maybeSingle()
			: null
	]);
	if (error) console.error('Loading places failed', error.message);
	const places = sortPlaces(data ?? []);
	return {
		commute,
		home: home?.data ? { id: home.data.id, name: listingName(home.data) } : null,
		ownPlaces: places.filter((place) => !place.is_default),
		defaultPlaces: places.filter((place) => place.is_default),
		travelTimes: travelTimesEnabled(),
		transit: transitEnabled(),
		maxPlaces: MAX_OWN_PLACES
	};
};

async function householdOf(locals: App.Locals): Promise<string | null> {
	const { data } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', locals.user!.id)
		.single();
	return data?.household_id ?? null;
}

/**
 * Travel times to a new or shown place, computed while the page reloads so
 * the listings have them at once. Cut short rather than keep the member
 * waiting; the hourly run does the rest.
 */
async function computeForHousehold(locals: App.Locals) {
	if (!travelTimesEnabled()) return;
	const household = await householdOf(locals);
	if (!household) return;
	await runPlaces(createAdminClient(), { householdId: household, deadline: Date.now() + 8_000 });
}

/** Where a typed place is: its coordinates, or its address looked up near the first area. */
async function locate(
	locals: App.Locals,
	{ coordinates, location }: Pick<PlaceInput, 'coordinates' | 'location'>
): Promise<
	| { ok: true; point: { lat: number; lng: number; address: string | null } }
	| { ok: false; reason: 'not_found' | 'unavailable' }
> {
	if (coordinates) return { ok: true, point: { ...coordinates, address: null } };
	const { data: area } = await locals.supabase
		.from('search_area')
		.select('center_lat, center_lng')
		.order('created_at')
		.limit(1)
		.maybeSingle();
	const found = await geocodeAddress(
		location,
		area ? { lat: area.center_lat, lng: area.center_lng } : null
	);
	if (!found.ok) return found;
	return { ok: true, point: { lat: found.lat, lng: found.lng, address: found.label } };
}

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parsePlaceForm(form);
		const values = {
			name: formText(form, 'name'),
			category: formText(form, 'category'),
			location: formText(form, 'location')
		};
		if (!parsed.ok) return fail(400, { addErrors: parsed.errors, values });

		const found = await locate(locals, parsed.value);
		if (!found.ok) return fail(400, { lookup: found.reason, values });

		const { error } = await locals.supabase.from('place').insert({
			name: parsed.value.name,
			category: parsed.value.category,
			...found.point,
			arrive_by: parsed.value.arriveBy
		});
		if (error) {
			const code = databaseErrorCode(error.message);
			if (!code) console.error('Adding a place failed', error);
			return fail(code ? 400 : 500, { addError: code ?? 'failed', values });
		}
		await computeForHousehold(locals);
		return { added: parsed.value.name };
	},

	// An own place's name, type and where it is. Moving it clears its travel
	// times (a trigger), so an address left as it was is not looked up again.
	edit: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const editValues = {
			name: formText(form, 'name'),
			category: formText(form, 'category'),
			location: formText(form, 'location')
		};
		const parsed = parsePlaceForm(form);
		if (!parsed.ok) return fail(400, { editId: id, editErrors: parsed.errors, editValues });

		const { data: place, error: readError } = await locals.supabase
			.from('place')
			.select('lat, lng, address')
			.eq('id', id)
			.eq('is_default', false)
			.maybeSingle();
		if (readError || !place) {
			console.error('Reading a place to change failed', readError?.message ?? 'not found');
			return fail(readError ? 500 : 404, { editId: id, editFailed: true, editValues });
		}

		const moved = parsed.value.location !== placeLocation(place);
		const found = moved ? await locate(locals, parsed.value) : null;
		if (found && !found.ok) return fail(400, { editId: id, editLookup: found.reason, editValues });

		const { error } = await locals.supabase
			.from('place')
			.update({
				name: parsed.value.name,
				category: parsed.value.category,
				...found?.point
			})
			.eq('id', id);
		if (error) {
			console.error('Changing a place failed', error);
			return fail(500, { editId: id, editFailed: true, editValues });
		}
		if (moved) await computeForHousehold(locals);
		return { edited: parsed.value.name };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const { data: gone, error } = await locals.supabase
			.from('place')
			.delete()
			.eq('id', id)
			.select('name')
			.maybeSingle();
		if (error) {
			console.error('Removing a place failed', error);
			return fail(500, { actionError: true });
		}
		return { removed: gone?.name ?? null };
	},

	// When bus and train trips to an own place should arrive. The database
	// clears the place's bus and train times, and the hourly run or a
	// listing's own page looks them up again.
	arrive: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const arriveBy = parseClockTime(formText(form, 'arrive_by'));
		if (!id || !arriveBy) return fail(400, { arriveError: id });
		const { error } = await locals.supabase
			.from('place')
			.update({ arrive_by: arriveBy })
			.eq('id', id);
		if (error) {
			console.error('Changing an arrival time failed', error);
			return fail(500, { actionError: true });
		}
		return { arriveSaved: id };
	},

	// The member's commute factor: which places, by which mode, how long is fine
	// and how much it weighs.
	commute: async ({ request, locals }) => {
		const form = await request.formData();
		const { data: places } = await locals.supabase
			.from('place')
			.select('id, is_default')
			.eq('hidden', false);
		const parsed = parseCommuteForm(form, places ?? []);
		if (!parsed.ok) return fail(400, { commuteErrors: parsed.errors });
		const { error } = await locals.supabase
			.from('user_preferences')
			.update(parsed.value)
			.eq('user_id', locals.user!.id);
		if (error) {
			console.error('Saving commute settings failed', error);
			return fail(500, { commuteFailed: true });
		}
		return { commuteSaved: true };
	},

	// Default places are hidden or shown again, never removed.
	hide: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const hidden = formText(form, 'hidden') === 'true';
		if (!id) return fail(400, { actionError: true });
		const { error } = await locals.supabase.from('place').update({ hidden }).eq('id', id);
		if (error) {
			console.error('Hiding a place failed', error);
			return fail(500, { actionError: true });
		}
		if (!hidden) await computeForHousehold(locals);
		return { toggled: id };
	}
};
