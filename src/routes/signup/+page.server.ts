import { fail, redirect } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { takeReturnPath } from '#lib/server/return-path.ts';
import { visitorWishes } from '#lib/server/visitor-wishes.ts';
import type { Actions, PageServerLoad } from './$types';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Someone already signed in has an account: send them into the app.
export const load: PageServerLoad = ({ locals, cookies }) => {
	if (locals.user) redirect(303, '/');
	// What was filled in on the public page (spec 7.22): it follows into the wizard.
	return { wishes: visitorWishes(cookies) };
};

export const actions: Actions = {
	/**
	 * Creates an account by email (spec 7.1). Supabase sends a link with a
	 * six-digit code; the account exists once the address is confirmed. An
	 * address that already has an account just gets a sign-in email, so the
	 * page never tells whether an address is registered. A new account has no
	 * household, so the app sends it to /onboarding to create one; an address
	 * with an open invitation joins that household instead (handle_new_user()).
	 */
	send: async ({ request, locals, url }) => {
		const email = formText(await request.formData(), 'email').toLowerCase();
		if (!EMAIL_PATTERN.test(email)) {
			return fail(400, { email, error: m.error_invalid_email() });
		}

		const { error } = await locals.supabase.auth.signInWithOtp({
			email,
			options: { shouldCreateUser: true, emailRedirectTo: `${url.origin}/auth/confirm` }
		});

		if (error) {
			console.error('Sending sign-up email failed', error.code, error.message);
			// Supabase refuses addresses whose domain can't receive mail.
			if (error.code === 'email_address_invalid') {
				return fail(400, { email, error: m.signup_invalid_email() });
			}
			const closed =
				error.code === 'signup_disabled' ||
				error.code === 'otp_disabled' ||
				/signups? not allowed/i.test(error.message);
			const rateLimited = error.code === 'over_email_send_rate_limit' || error.status === 429;
			return fail(400, {
				email,
				error: closed
					? m.signup_closed()
					: rateLimited
						? m.signup_error_rate_limit()
						: m.login_error_send()
			});
		}

		return { sent: true, email };
	},

	/** The code from the email, for when the link opens in another browser. */
	verify: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const email = formText(form, 'email').toLowerCase();
		const code = formText(form, 'code').replace(/\s/g, '');

		const { data, error } = await locals.supabase.auth.verifyOtp({
			email,
			token: code,
			type: 'email'
		});
		if (error || !data.user) {
			return fail(400, { sent: true, email, error: m.login_error_code() });
		}

		// A new account goes on to /onboarding from here.
		redirect(303, takeReturnPath(cookies));
	}
};
