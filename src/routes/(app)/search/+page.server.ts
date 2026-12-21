import { error, fail } from '@sveltejs/kit';
import { parseSearchForm } from '#lib/preferences.ts';
import { describeAction, describeAvailable } from '#lib/server/describe-wishes.ts';
import { parseWeightOverrides } from '#lib/wishes/describe.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [{ data: preferences }, describe] = await Promise.all([
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		describeAvailable(locals)
	]);
	if (!preferences) error(500, 'Preferences missing');

	return { preferences, describe };
};

/** The typed values, so a rejected form keeps what the user wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

export const actions: Actions = {
	/** The search wishes. The page submits it without reloading. */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseSearchForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });
		// Weights come along only when a proposal from a description was used (issue #158).
		const weights = parseWeightOverrides(form);
		if (!weights) return fail(400, { weightsError: true, values: typedValues(form) });

		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update({ ...parsed.value, ...weights })
			.eq('user_id', locals.user!.id);
		if (saveError) {
			console.error('Saving search wishes failed', saveError);
			return fail(500, { saveFailed: true, values: typedValues(form) });
		}
		return { saved: true };
	},

	/** Reads a description into a proposal for the form; saves nothing (issue #158). */
	describe: async ({ request, locals }) => describeAction(locals, await request.formData())
};
