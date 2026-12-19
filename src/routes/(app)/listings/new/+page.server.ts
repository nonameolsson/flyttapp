import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseListingForm, sourceForUrl } from '#lib/listings/form.ts';
import { parsePastedListing } from '#lib/listings/text.ts';
import type { Actions } from './$types';

/** Form values as strings, so the form can be shown again as typed. */
function formValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

const yesOrBlank = (value: true | null) => (value ? 'yes' : '');

export const actions: Actions = {
	/** Reads a pasted post (for example from Facebook) and fills in the form. */
	parse: async ({ request }) => {
		const form = await request.formData();
		const pasted = formText(form, 'pasted');
		if (pasted === '') return fail(400, { pasteEmpty: true });

		const parsed = parsePastedListing(pasted.slice(0, 20000));
		const values: Record<string, string> = {
			url: parsed.url ?? '',
			type: parsed.type ?? 'apartment',
			rooms: parsed.rooms === null ? '' : String(parsed.rooms),
			size_m2: parsed.size_m2 === null ? '' : String(parsed.size_m2),
			rent_sek: parsed.rent_sek === null ? '' : String(parsed.rent_sek),
			balcony: yesOrBlank(parsed.balcony),
			garden: yesOrBlank(parsed.garden),
			build_year: parsed.build_year === null ? '' : String(parsed.build_year),
			available_from: parsed.available_from ?? '',
			furnished: yesOrBlank(parsed.furnished),
			// A private listing found in a Facebook group is usually second hand.
			contract_type: sourceForUrl(parsed.url) === 'facebook' ? 'second_hand' : 'unknown',
			description: parsed.description
		};
		return { parsed: true, values };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseListingForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: formValues(form) });

		const { listing, source, url } = parsed.value;
		const { data: created, error: insertError } = await locals.supabase
			.from('listing')
			.insert({ ...listing, created_by: locals.user!.id })
			.select('id')
			.single();
		if (insertError || !created) {
			console.error('Adding listing failed', insertError);
			return fail(500, { saveFailed: true, values: formValues(form) });
		}

		const { error: sourceError } = await locals.supabase
			.from('listing_source')
			.insert({ listing_id: created.id, source, url });
		if (sourceError) {
			console.error('Adding listing source failed', sourceError);
			// Without a source the listing would not show where it came from; undo it.
			await locals.supabase.from('listing').delete().eq('id', created.id);
			return fail(500, { saveFailed: true, values: formValues(form) });
		}

		redirect(303, `/listings/${created.id}`);
	}
};
