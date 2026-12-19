import { error, fail, redirect } from '@sveltejs/kit';
import { checkNewPassword } from '#lib/password.ts';
import { parseSettingsForm } from '#lib/preferences.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import type { Actions, PageServerLoad } from './$types';

const noErrors: Record<string, true> = {};
const noValues: Record<string, string> = {};

export const load: PageServerLoad = async ({ locals, url }) => {
	const { data: preferences } = await locals.supabase
		.from('user_preferences')
		.select('*')
		.eq('user_id', locals.user!.id)
		.single();
	if (!preferences) error(500, 'Preferences missing');

	return { preferences, saved: url.searchParams.has('saved') };
};

export const actions: Actions = {
	save: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const parsed = parseSettingsForm(form);
		if (!parsed.ok) {
			const values: Record<string, string> = {};
			for (const [key, value] of form) {
				if (typeof value === 'string') values[key] = value;
			}
			return fail(400, { errors: parsed.errors, values });
		}

		const userId = locals.user!.id;
		const { display_name, language, preferences } = parsed.value;

		const [profileResult, preferencesResult] = await Promise.all([
			locals.supabase.from('profile').update({ display_name, language }).eq('id', userId),
			locals.supabase.from('user_preferences').update(preferences).eq('user_id', userId)
		]);
		if (profileResult.error || preferencesResult.error) {
			console.error('Saving settings failed', profileResult.error ?? preferencesResult.error);
			return fail(500, { errors: noErrors, values: noValues, saveFailed: true });
		}

		// Redirect so the page renders again in the (possibly new) language.
		setLocaleCookie(cookies, language);
		redirect(303, '/settings?saved');
	},

	/** Sets or changes the member's own password (spec 7.1). */
	password: async ({ request, locals }) => {
		const form = await request.formData();
		const password = form.get('password');
		const confirmation = form.get('password_confirm');
		if (typeof password !== 'string' || typeof confirmation !== 'string') {
			return fail(400, { passwordProblem: 'too_short' as const });
		}

		const problem = checkNewPassword(password, confirmation);
		if (problem) return fail(400, { passwordProblem: problem });

		const { error: updateError } = await locals.supabase.auth.updateUser({ password });
		if (updateError) {
			console.error('Setting password failed', updateError.code, updateError.message);
			const passwordProblem =
				updateError.code === 'same_password'
					? ('same' as const)
					: updateError.code === 'weak_password'
						? ('weak' as const)
						: updateError.code === 'reauthentication_needed'
							? ('reauthenticate' as const)
							: ('failed' as const);
			return fail(400, { passwordProblem });
		}
		return { passwordSaved: true };
	}
};
