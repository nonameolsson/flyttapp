import { error, fail, redirect } from '@sveltejs/kit';
import { checkNewPassword } from '#lib/password.ts';
import { parseProfileForm, parseSettingsForm } from '#lib/preferences.ts';
import { sendTestNotification } from '#lib/server/alerts.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const { data: preferences } = await locals.supabase
		.from('user_preferences')
		.select('*')
		.eq('user_id', locals.user!.id)
		.single();
	if (!preferences) error(500, 'Preferences missing');

	return {
		preferences,
		profileSaved: url.searchParams.has('profile_saved'),
		// The public key lets the browser subscribe; null hides the push settings.
		vapidPublicKey: vapidDetails(url.origin)?.publicKey ?? null
	};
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
	/** Search and alert settings. The page submits it without reloading. */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseSettingsForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });

		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update(parsed.value)
			.eq('user_id', locals.user!.id);
		if (saveError) {
			console.error('Saving settings failed', saveError);
			return fail(500, { saveFailed: true, values: typedValues(form) });
		}
		return { saved: true };
	},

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
		if (before?.language !== parsed.value.language) redirect(303, '/settings?profile_saved');
		return { profileSaved: true };
	},

	/**
	 * Sends a test push to the device the member is on (7.4). "missing" means
	 * the server no longer has that device, so the page saves it again.
	 */
	testPush: async ({ request, locals, url }) => {
		const vapid = vapidDetails(url.origin);
		if (!vapid) return fail(503, { testResult: 'failed' as const });
		const endpoint = (await request.formData()).get('endpoint');
		if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) {
			return { testResult: 'missing' as const };
		}
		const { data: profile } = await locals.supabase
			.from('profile')
			.select('language')
			.eq('id', locals.user!.id)
			.single();
		try {
			const sent = await sendTestNotification(
				createAdminClient(),
				locals.user!.id,
				profile?.language ?? 'sv',
				webPushSender(vapid),
				endpoint
			);
			return { testResult: sent > 0 ? ('sent' as const) : ('missing' as const) };
		} catch (err) {
			console.error('Sending a test notification failed', err);
			return fail(500, { testResult: 'failed' as const });
		}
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
