import { fail } from '@sveltejs/kit';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { parseLandlordForm, type LandlordErrors } from '#lib/landlords.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

/** The household's landlord suggestions (spec 7.10), for an admin to add. */
export const load: PageServerLoad = async ({ locals }) => {
	const { data: suggestions } = await locals.supabase
		.from('landlord_suggestion')
		.select('id, name, municipality, website, status, landlord_id, created_at')
		.order('created_at', { ascending: false })
		.limit(20);
	return { suggestions: suggestions ?? [] };
};

const noLandlordErrors: LandlordErrors = {};

export const actions: Actions = {
	/** Suggests a landlord that is missing from the catalog, for an admin to add. */
	suggestLandlord: async ({ request, locals }) => {
		const form = await request.formData();
		const suggestValues = {
			name: formText(form, 'name'),
			municipality: formText(form, 'municipality'),
			website: formText(form, 'website')
		};
		const parsed = parseLandlordForm(form);
		if (!parsed.ok) return fail(400, { suggestErrors: parsed.errors, suggestValues });
		const { name, municipality, website } = parsed.value;
		const { error } = await locals.supabase.rpc('suggest_landlord', {
			p_name: name,
			p_municipality: municipality,
			p_website: website
		});
		if (error) {
			return fail(400, {
				suggestErrors: noLandlordErrors,
				suggestValues,
				suggestError: databaseErrorMessage(error.message)
			});
		}
		return { suggested: true };
	},

	withdrawSuggestion: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase
			.from('landlord_suggestion')
			.delete()
			.eq('id', id)
			.eq('status', 'pending');
		if (error) return fail(400, { suggestError: m.error_generic() });
		return { withdrawn: true };
	}
};
