import { fail } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formText } from '#lib/form.ts';
import { parseTemplateForm } from '#lib/messages.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The household's message templates (spec 7.6), for the form actions on
 * Ekonomi > Ansökan. Row-level security limits every query to the household.
 * The answers have names of their own: they share a page with other forms.
 */
export function loadTemplates(supabase: SupabaseClient<Database>) {
	return supabase
		.from('message_template')
		.select('id, name, body_sv, body_en, updated_at')
		.order('created_at');
}

export async function addTemplate(supabase: SupabaseClient<Database>, form: FormData) {
	const parsed = parseTemplateForm(form);
	if (!parsed.ok) {
		return fail(400, { template: 'new', errors: parsed.errors, templateValues: parsed.values });
	}
	const { error } = await supabase.from('message_template').insert(parsed.value);
	if (error) {
		console.error('Adding a template failed', error.code, error.message);
		return fail(500, { template: 'new', templateFailed: true, templateValues: parsed.value });
	}
	return { template: 'new', templateAdded: true };
}

export async function saveTemplate(supabase: SupabaseClient<Database>, form: FormData) {
	const id = formText(form, 'id');
	const parsed = parseTemplateForm(form);
	if (!parsed.ok) {
		return fail(400, { template: id, errors: parsed.errors, templateValues: parsed.values });
	}
	const { data, error } = await supabase
		.from('message_template')
		.update(parsed.value)
		.eq('id', id)
		.select('id');
	if (error || !data?.length) {
		if (error) console.error('Saving a template failed', error.code, error.message);
		return fail(500, { template: id, templateFailed: true, templateValues: parsed.value });
	}
	return { template: id, templateSaved: true };
}

export async function removeTemplate(supabase: SupabaseClient<Database>, form: FormData) {
	const id = formText(form, 'id');
	const { error } = await supabase.from('message_template').delete().eq('id', id);
	if (error) {
		console.error('Deleting a template failed', error.code, error.message);
		return fail(500, { template: id, templateFailed: true });
	}
	return { templateRemoved: true };
}
