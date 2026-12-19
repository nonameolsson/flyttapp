import { error, fail } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseTemplateForm } from '#lib/messages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// Row-level security limits this to the household's templates.
	const { data: templates, error: loadError } = await locals.supabase
		.from('message_template')
		.select('id, name, body_sv, body_en, updated_at')
		.order('created_at');
	if (loadError) {
		console.error('Loading message templates failed', loadError.code, loadError.message);
		error(500, 'Templates could not be loaded');
	}
	return { templates };
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const parsed = parseTemplateForm(await request.formData());
		if (!parsed.ok) {
			return fail(400, { template: 'new', errors: parsed.errors, values: parsed.values });
		}
		const { error: insertError } = await locals.supabase
			.from('message_template')
			.insert(parsed.value);
		if (insertError) {
			console.error('Adding a template failed', insertError.code, insertError.message);
			return fail(500, { template: 'new', failed: true, values: parsed.value });
		}
		return { template: 'new', added: true };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const parsed = parseTemplateForm(form);
		if (!parsed.ok) {
			return fail(400, { template: id, errors: parsed.errors, values: parsed.values });
		}
		const { data, error: updateError } = await locals.supabase
			.from('message_template')
			.update(parsed.value)
			.eq('id', id)
			.select('id');
		if (updateError || !data?.length) {
			if (updateError) {
				console.error('Saving a template failed', updateError.code, updateError.message);
			}
			return fail(500, { template: id, failed: true, values: parsed.value });
		}
		return { template: id, saved: true };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error: deleteError } = await locals.supabase
			.from('message_template')
			.delete()
			.eq('id', id);
		if (deleteError) {
			console.error('Deleting a template failed', deleteError.code, deleteError.message);
			return fail(500, { template: id, failed: true });
		}
		return { removed: true };
	}
};
