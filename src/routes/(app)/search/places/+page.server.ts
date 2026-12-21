import { fail } from '@sveltejs/kit';
import { databaseErrorCode } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { MAX_OWN_PLACES, parseCommuteForm, parsePlaceForm, sortPlaces } from '#lib/places.ts';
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
export const load: PageServerLoad = async ({ locals }) => {
	const [{ data, error }, { data: commute }] = await Promise.all([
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
			.single()
	]);
	if (error) console.error('Loading places failed', error.message);
	const places = sortPlaces(data ?? []);
	return {
		commute,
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

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parsePlaceForm(form);
		const values = {
			name: formText(form, 'name'),
			category: formText(form, 'category'),
			location: formText(form, 'location'),
			arrive_by: formText(form, 'arrive_by')
		};
		if (!parsed.ok) return fail(400, { addErrors: parsed.errors, values });

		let point = parsed.value.coordinates;
		let address: string | null = null;
		if (!point) {
			// Addresses are looked up near the household's first area.
			const { data: area } = await locals.supabase
				.from('search_area')
				.select('center_lat, center_lng')
				.order('created_at')
				.limit(1)
				.maybeSingle();
			const found = await geocodeAddress(
				parsed.value.location,
				area ? { lat: area.center_lat, lng: area.center_lng } : null
			);
			if (!found.ok) return fail(400, { lookup: found.reason, values });
			point = { lat: found.lat, lng: found.lng };
			address = found.label;
		}

		const { error } = await locals.supabase.from('place').insert({
			name: parsed.value.name,
			category: parsed.value.category,
			lat: point.lat,
			lng: point.lng,
			address,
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

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const { error } = await locals.supabase.from('place').delete().eq('id', id);
		if (error) {
			console.error('Removing a place failed', error);
			return fail(500, { actionError: true });
		}
		return { removed: true };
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

	// The member's commute factor: which places, by which mode, and how long is fine.
	commute: async ({ request, locals }) => {
		const form = await request.formData();
		const { data: places } = await locals.supabase.from('place').select('id').eq('hidden', false);
		const parsed = parseCommuteForm(
			form,
			(places ?? []).map((place) => place.id)
		);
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
