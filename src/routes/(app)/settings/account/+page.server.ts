import { fail, redirect } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { checkNewPassword } from '#lib/password.ts';
import { parseProfileForm } from '#lib/preferences.ts';
import { deleteAccount } from '#lib/server/account.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import type { Actions, PageServerLoad } from './$types';

/** How many members the household has, so deleting the account can say what goes with it. */
export const load: PageServerLoad = async ({ locals }) => {
	const { count } = await locals.supabase
		.from('profile')
		.select('id', { count: 'exact', head: true });
	return { memberCount: count ?? 1 };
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
	/** Name and language. Saved on their own so the language can always change. */
	profile: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const parsed = parseProfileForm(form);
		if (!parsed.ok) return fail(400, { profileInvalid: true, values: typedValues(form) });

		const { data: before } = await locals.supabase
			.from('profile')
			.select('language')
			.eq('id', locals.user!.id)
			.single();
		const { error: saveError } = await locals.supabase
			.from('profile')
			.update(parsed.value)
			.eq('id', locals.user!.id);
		if (saveError) {
			console.error('Saving the profile failed', saveError);
			return fail(500, { profileFailed: true, values: typedValues(form) });
		}

		setLocaleCookie(cookies, parsed.value.language);
		// A new language: reload so the page renders again in it.
		if (before?.language !== parsed.value.language)
			redirect(303, '/settings/account?profile_saved');
		return { profileSaved: true };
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
	},

	/**
	 * Deletes the account (spec 7.1, 10). The last member's household goes too;
	 * the form says so and sends `delete_household` only then.
	 */
	deleteAccount: async ({ request, locals }) => {
		const form = await request.formData();
		if (form.get('confirm') !== 'on')
			return fail(400, { deleteError: m.account_delete_unconfirmed() });
		const result = await deleteAccount(locals, form.get('delete_household') === 'on');
		if (!result.ok) return fail(400, { deleteError: result.message });
		redirect(303, '/login?account_deleted');
	}
};
