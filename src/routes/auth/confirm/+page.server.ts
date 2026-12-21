import { fail, redirect, type Cookies } from '@sveltejs/kit';
import type { EmailOtpType, SupabaseClient } from '@supabase/supabase-js';
import { safeRedirectPath } from '#lib/auth.ts';
import { EMAIL_CHANGE_DONE, EMAIL_CHANGE_HALF } from '#lib/email.ts';
import { formText } from '#lib/form.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import { takeReturnPath } from '#lib/server/return-path.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import type { Actions, PageServerLoad } from './$types';

const OTP_TYPES: readonly string[] = [
	'email',
	'magiclink',
	'invite',
	'signup',
	'recovery',
	'email_change'
] satisfies EmailOtpType[];

const isOtpType = (type: string | null): type is EmailOtpType =>
	type !== null && OTP_TYPES.includes(type);

/** Follows the user's language setting, then goes on into the app. */
async function finishSignIn(
	supabase: SupabaseClient<Database>,
	cookies: Cookies,
	userId: string,
	next: string
): Promise<never> {
	const { data: profile } = await supabase
		.from('profile')
		.select('language')
		.eq('id', userId)
		.single();
	if (profile) setLocaleCookie(cookies, profile.language);
	// A link that names no page of its own goes back to what was shared, if anything.
	redirect(303, next === '/' ? takeReturnPath(cookies) : next);
}

/**
 * Where the links in Supabase's emails land. Three kinds arrive here:
 * - `?code=`: a magic link with Supabase's default template (PKCE flow; it
 *   must be opened in the same browser that asked for it).
 * - `?token_hash=&type=`: a magic link with the custom templates in
 *   supabase/templates (needs custom SMTP); works in any browser.
 * - `#access_token=...`: an invitation with the default template. The tokens
 *   are in the URL fragment, which only the browser sees, so the page posts
 *   them to the `session` action below.
 * An email change (Settings > Konto) arrives in any of these shapes. With
 * "Secure email change" on, the first of its two links only answers with a
 * `message` (in the query, the fragment or verifyOtp's answer) and no
 * session: the member is sent back to the account page to open the other.
 */
export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	const tokenHash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type');
	const code = url.searchParams.get('code');
	const next = safeRedirectPath(url.searchParams.get('next'));

	if (tokenHash && isOtpType(type)) {
		const { data, error } = await locals.supabase.auth.verifyOtp({ token_hash: tokenHash, type });
		if (error) redirect(303, '/login?error=link');
		// The first of an email change's two links: no session yet.
		if (type === 'email_change' && !data.session) redirect(303, EMAIL_CHANGE_HALF);
		if (!data.user) redirect(303, '/login?error=link');
		if (type === 'email_change')
			await finishSignIn(locals.supabase, cookies, data.user.id, EMAIL_CHANGE_DONE);
		await finishSignIn(locals.supabase, cookies, data.user.id, next);
	}

	if (code) {
		const { data, error } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (error || !data.user) redirect(303, '/login?error=link');
		await finishSignIn(locals.supabase, cookies, data.user.id, next);
	}

	// The first of an email change's two links, with the default template.
	if (url.searchParams.has('message')) redirect(303, EMAIL_CHANGE_HALF);

	// Nothing in the query string: the page looks in the URL fragment.
	return { next };
};

export const actions: Actions = {
	session: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const accessToken = formText(form, 'access_token');
		const refreshToken = formText(form, 'refresh_token');
		const next = safeRedirectPath(formText(form, 'next'));
		if (!accessToken || !refreshToken) return fail(400);

		// setSession checks the access token with Supabase before storing it.
		const { data, error } = await locals.supabase.auth.setSession({
			access_token: accessToken,
			refresh_token: refreshToken
		});
		if (error || !data.user) redirect(303, '/login?error=link');

		await finishSignIn(locals.supabase, cookies, data.user.id, next);
	}
};
