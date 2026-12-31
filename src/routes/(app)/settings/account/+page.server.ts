import { fail, redirect } from '@sveltejs/kit';
import { parseContactForm } from '#lib/contact.ts';
import { checkNewEmail, EMAIL_CHANGE_DONE, emailChangeError } from '#lib/email.ts';
import { isFounder, RESTART_COOKIE, wizardSteps } from '#lib/onboarding.ts';
import { m } from '#lib/paraglide/messages.js';
import { checkNewPassword } from '#lib/password.ts';
import { parseProfileForm } from '#lib/preferences.ts';
import { deleteAccount } from '#lib/server/account.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * A new address waiting for its confirmation links, if any, how many members
 * the household has, so deleting the account can say what goes with it, and
 * whether the member created the household, which decides the setup steps
 * the "show the introduction again" card lists.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const [{ data }, { count }, founder, contact] = await Promise.all([
		locals.supabase.auth.getUser(),
		locals.supabase.from('profile').select('id', { count: 'exact', head: true }),
		takesFounderSteps(locals),
		locals.supabase.from('profile').select('phone, share_email').eq('id', locals.user!.id).single()
	]);
	if (contact.error) console.error('Loading contact details failed', contact.error.message);
	return {
		/** Null when it could not be read: the card is left out rather than shown empty. */
		contact: contact.data,
		pendingEmail: data.user?.new_email ?? null,
		memberCount: count ?? 1,
		founder,
		steps: wizardSteps({ founder })
	};
};

/** Whether the member takes the wizard's founder steps (household, town, invite). */
async function takesFounderSteps(locals: App.Locals): Promise<boolean> {
	const [{ data: household }, { data: members }] = await Promise.all([
		locals.supabase.from('household').select('created_by').maybeSingle(),
		locals.supabase.from('profile').select('id')
	]);
	return isFounder(
		household?.created_by ?? null,
		locals.user!.id,
		(members ?? []).map((p) => p.id)
	);
}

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

	/** The member's contact details for the landlord summary (spec 7.5). */
	contact: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseContactForm(form);
		// A wrong number is pointed out; the email choice is still saved.
		const { error: saveError } = await locals.supabase
			.from('profile')
			.update(parsed.ok ? parsed.value : { share_email: parsed.share_email })
			.eq('id', locals.user!.id);
		if (saveError) {
			console.error('Saving contact details failed', saveError.code, saveError.message);
			return fail(500, { contactFailed: true, values: typedValues(form) });
		}
		if (!parsed.ok) return fail(400, { contactProblem: parsed.problem, values: typedValues(form) });
		return { contactSaved: true };
	},

	/**
	 * Starts changing the member's own sign-in email (spec 7.1). Supabase sends
	 * the confirmation links; the address, and `profile.email` through the
	 * `on_auth_user_email_changed` trigger, change once they are opened.
	 */
	email: async ({ request, locals, url }) => {
		const form = await request.formData();
		const typed = form.get('email');
		const checked = checkNewEmail(typed, locals.user!.email);
		const values = typedValues(form);
		if (!checked.ok) return fail(400, { emailProblem: checked.problem, values });

		const { error: updateError } = await locals.supabase.auth.updateUser(
			{ email: checked.email },
			{
				emailRedirectTo: `${url.origin}/auth/confirm?next=${encodeURIComponent(EMAIL_CHANGE_DONE)}`
			}
		);
		if (updateError) {
			console.error('Changing email failed', updateError.code, updateError.message);
			return fail(400, { emailProblem: emailChangeError(updateError.code), values });
		}
		return { emailSent: checked.email };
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
	 * Shows the first-run setup wizard again (spec 7.1) on this device, as a
	 * replay: the member stays marked as done, so the app and its alerts keep
	 * working on their other devices. The wizard's steps show what is saved,
	 * and the member can skip, change or leave them. It opens on the step
	 * asked for, or the first, which the wizard would otherwise skip as
	 * already answered. The cookie lasts as long as the browser session, so
	 * a replay left open is not cut off midway.
	 */
	restartOnboarding: async ({ request, locals, cookies }) => {
		const steps = wizardSteps({ founder: await takesFounderSteps(locals) });
		const asked = (await request.formData()).get('step');
		const step = steps.find((s) => s === asked) ?? steps[0];
		cookies.set(RESTART_COOKIE, '1', { path: '/', sameSite: 'lax', httpOnly: true });
		redirect(303, `/onboarding?step=${step}`);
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
