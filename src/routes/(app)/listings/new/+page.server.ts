import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseListingForm } from '#lib/listings/form.ts';
import { pasteFormValues, sharedListing } from '#lib/listings/paste.ts';
import type { Actions, PageServerLoad } from './$types';

/** Form values as strings, so the form can be shown again as typed. */
function formValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

/** Something shared to the app (share target or bookmarklet) fills in the form. */
export const load: PageServerLoad = ({ url }) => {
	const shared = sharedListing(url.searchParams);
	if (!shared) return { shared: null };
	return { shared: { pasted: shared.pasted, values: pasteFormValues(shared.pasted, shared.url) } };
};

export const actions: Actions = {
	/** Reads a pasted post (for example from Facebook) and fills in the form. */
	parse: async ({ request }) => {
		const form = await request.formData();
		const pasted = formText(form, 'pasted');
		if (pasted === '') return fail(400, { pasteEmpty: true });

		const values = pasteFormValues(pasted);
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
