import { redirect } from '@sveltejs/kit';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeRedirectPath } from '#lib/auth.ts';
import { setLocaleCookie } from '#lib/server/locale.ts';
import type { RequestHandler } from './$types';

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

/**
 * Where the links in Supabase's emails land (see supabase/templates).
 * Handles token-hash links and, as a fallback, PKCE `code` links.
 */
export const GET: RequestHandler = async ({ url, locals, cookies }) => {
	const tokenHash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type');
	const code = url.searchParams.get('code');
	const next = safeRedirectPath(url.searchParams.get('next'));

	let userId: string | undefined;
	if (tokenHash && isOtpType(type)) {
		const { data, error } = await locals.supabase.auth.verifyOtp({ token_hash: tokenHash, type });
		if (!error) userId = data.user?.id;
	} else if (code) {
		const { data, error } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (!error) userId = data.user?.id;
	}

	if (!userId) redirect(303, '/login?error=link');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('language')
		.eq('id', userId)
		.single();
	if (profile) setLocaleCookie(cookies, profile.language);

	redirect(303, next);
};
