import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { setLocaleCookie } from '#lib/server/locale.ts';
import { rememberPath, takeReturnPath } from '#lib/server/return-path.ts';
import { NEW_PASSWORD_PATH } from '#lib/password.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function readEmail(form: FormData): string {
	return formText(form, 'email').toLowerCase();
}

/** Emails a sign-in link to someone who has an account. */
async function sendLink({ request, locals, url }: RequestEvent) {
	const email = readEmail(await request.formData());
	if (!EMAIL_PATTERN.test(email)) {
		return fail(400, { email, error: m.error_invalid_email() });
	}

	const { error } = await locals.supabase.auth.signInWithOtp({
		email,
		options: {
			// Accounts are invite-only (spec 2, 7.1): never create one here.
			shouldCreateUser: false,
			emailRedirectTo: `${url.origin}/auth/confirm`
		}
	});

	if (error) {
		console.error('Sending sign-in email failed', error.code, error.message);
		const notInvited = error.code === 'otp_disabled' || /signups? not allowed/i.test(error.message);
		const rateLimited = error.code === 'over_email_send_rate_limit' || error.status === 429;
		return fail(400, {
			email,
			error: notInvited
				? m.login_not_invited()
				: rateLimited
					? m.login_error_rate_limit()
					: m.login_error_send()
		});
	}

	return { sent: true, email };
}

export const load: PageServerLoad = ({ url }) => ({
	linkError: url.searchParams.get('error') === 'link',
	// The link a member shares with the person they invited (WaitingInvite.svelte).
	invited: url.searchParams.has('invited'),
	// The code on a moving box, scanned by someone who is not signed in (spec 7.19).
	label: url.searchParams.has('label'),
	accountDeleted: url.searchParams.has('account_deleted')
});

export const actions: Actions = {
	// Sends a magic link email that also contains a one-time code.
	send: sendLink,

	// "Forgot password?": the same email, and signing in with it leads to
	// where a new password is chosen (spec 7.1).
	forgot: async (event) => {
		const result = await sendLink(event);
		if ('sent' in result) {
			rememberPath(event.cookies, NEW_PASSWORD_PATH);
			return { ...result, forgot: true };
		}
		return result;
	},

	// Signs in with the member's own password, if they have set one (spec 7.1).
	password: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const email = readEmail(form);
		// Passwords are not trimmed: spaces may be part of them.
		const password = form.get('password');
		if (!EMAIL_PATTERN.test(email)) {
			return fail(400, { email, error: m.error_invalid_email() });
		}
		if (typeof password !== 'string' || password === '') {
			return fail(400, { email, error: m.login_password_missing() });
		}

		const { data, error } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (error || !data.user) {
			if (error && error.code !== 'invalid_credentials') {
				console.error('Password sign-in failed', error.code, error.message);
			}
			return fail(400, {
				email,
				error:
					error?.code === 'invalid_credentials' || !error
						? m.login_password_wrong()
						: m.error_generic()
			});
		}

		const { data: profile } = await locals.supabase
			.from('profile')
			.select('language')
			.eq('id', data.user.id)
			.single();
		if (profile) setLocaleCookie(cookies, profile.language);

		redirect(303, takeReturnPath(cookies));
	},

	// Signs in with the code from the email, for when the link opens in another
	// browser (for example outside the installed app on iOS).
	verify: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const email = readEmail(form);
		const code = formText(form, 'code').replace(/\s/g, '');

		const { data, error } = await locals.supabase.auth.verifyOtp({
			email,
			token: code,
			type: 'email'
		});

		if (error || !data.user) {
			return fail(400, { sent: true, email, error: m.login_error_code() });
		}

		const { data: profile } = await locals.supabase
			.from('profile')
			.select('language')
			.eq('id', data.user.id)
			.single();
		if (profile) setLocaleCookie(cookies, profile.language);

		redirect(303, takeReturnPath(cookies));
	}
};
