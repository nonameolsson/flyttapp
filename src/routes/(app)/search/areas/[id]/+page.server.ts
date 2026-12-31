import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import {
	areaFormValues,
	areaFromRow,
	MAX_AREAS,
	parseAreaForm,
	type AreaErrors
} from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { loadLandlords } from '#lib/server/landlords.ts';
import { townFromRow } from '#lib/towns.ts';
import type { Actions, PageServerLoad } from './$types';

/** One search area (spec 7.10), or "new" to add one. */
export const load: PageServerLoad = async ({ params, locals }) => {
	const landlordsLoad = loadLandlords(locals.supabase);
	if (params.id === 'new') {
		const { count } = await locals.supabase
			.from('search_area')
			.select('id', { count: 'exact', head: true });
		return {
			area: null,
			town: null,
			landlords: await landlordsLoad,
			full: (count ?? 0) >= MAX_AREAS
		};
	}

	// Row-level security limits this to the household's own areas.
	const { data: row } = await locals.supabase
		.from('search_area')
		.select('id, name, center_lat, center_lng, qasa_area, landlords, town_id')
		.eq('id', params.id)
		.maybeSingle();
	if (!row) error(404, 'Search area not found');

	const [landlords, { data: townRow }] = await Promise.all([
		landlordsLoad,
		row.town_id === null
			? Promise.resolve({ data: null })
			: locals.supabase
					.from('town')
					.select('id, name, municipality, county, lat, lng')
					.eq('id', row.town_id)
					.maybeSingle()
	]);

	return {
		area: areaFromRow(row),
		town: townRow ? townFromRow(townRow) : null,
		landlords,
		full: false
	};
};

const noAreaErrors: AreaErrors = {};

/** The ids in the landlord catalog, which an area may turn on. */
async function landlordIds(locals: App.Locals): Promise<string[]> {
	return (await loadLandlords(locals.supabase)).map((landlord) => landlord.id);
}

export const actions: Actions = {
	/** Adds a search area (spec 7.10). */
	addArea: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseAreaForm(form, await landlordIds(locals));
		if (!parsed.ok) {
			return fail(400, {
				area: 'new',
				areaErrors: parsed.errors,
				areaValues: areaFormValues(form)
			});
		}
		const { error } = await locals.supabase.from('search_area').insert(parsed.value);
		if (error) {
			return fail(400, {
				area: 'new',
				areaErrors: noAreaErrors,
				areaValues: areaFormValues(form),
				areaError: databaseErrorMessage(error.message)
			});
		}
		redirect(303, resolve('/(app)/search/areas'));
	},

	saveArea: async ({ request, params, locals }) => {
		const form = await request.formData();
		const id = params.id;
		const parsed = parseAreaForm(form, await landlordIds(locals));
		if (!parsed.ok) {
			return fail(400, { area: id, areaErrors: parsed.errors, areaValues: areaFormValues(form) });
		}
		const { error } = await locals.supabase.from('search_area').update(parsed.value).eq('id', id);
		if (error) {
			return fail(400, {
				area: id,
				areaErrors: noAreaErrors,
				areaValues: areaFormValues(form),
				areaError: databaseErrorMessage(error.message)
			});
		}
		return { area: id, areaSaved: true };
	},

	removeArea: async ({ params, locals }) => {
		const id = params.id;
		const { error } = await locals.supabase.from('search_area').delete().eq('id', id);
		if (error) return fail(400, { area: id, areaError: m.error_generic() });
		redirect(303, resolve('/(app)/search/areas'));
	}
};
