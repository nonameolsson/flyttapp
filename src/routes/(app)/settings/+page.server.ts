import { error, fail } from '@sveltejs/kit';
import { parseAlertForm } from '#lib/preferences.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [{ data: preferences }, { count: members, error: membersError }] = await Promise.all([
		locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
		locals.supabase.from('profile').select('id', { count: 'exact', head: true })
	]);
	if (!preferences) error(500, 'Preferences missing');
	if (membersError) console.error('Counting the household failed', membersError.message);

	// Not known counts as two: the setting is then shown, never hidden by mistake.
	return { preferences, alone: members === 1 };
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
	/**
	 * Alert and reminder settings. The page submits it without reloading. A field
	 * that is wrong is sent back; the others are saved all the same.
	 */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseAlertForm(form);
		const { error: saveError } = Object.keys(parsed.value).length
			? await locals.supabase
					.from('user_preferences')
					.update(parsed.value)
					.eq('user_id', locals.user!.id)
			: { error: null };
		if (saveError) {
			console.error('Saving alert settings failed', saveError);
			return fail(500, { saveFailed: true, values: typedValues(form) });
		}
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });
		return { saved: true };
	},

	/** Alerts turned off when the search was over (spec 7.19) come back. */
	resume: async ({ locals }) => {
		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update({ alerts_paused: false })
			.eq('user_id', locals.user!.id);
		if (saveError) {
			console.error('Turning alerts on again failed', saveError.message);
			return fail(500, { resumeFailed: true });
		}
		return { resumed: true };
	}
};
