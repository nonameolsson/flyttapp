import { fail } from '@sveltejs/kit';
import { sendTestNotification } from '#lib/server/alerts.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { THEME_COOKIE, isTheme, themeOrDefault } from '#lib/theme/theme.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, cookies }) => ({
	// The public key lets the browser subscribe; null hides the push settings.
	vapidPublicKey: vapidDetails(url.origin)?.publicKey ?? null,
	theme: themeOrDefault(cookies.get(THEME_COOKIE))
});

const YEAR = 60 * 60 * 24 * 365;

export const actions: Actions = {
	/** The colour scheme, kept per device so the first paint already has it. */
	theme: async ({ request, cookies }) => {
		const theme = (await request.formData()).get('theme');
		if (!isTheme(theme)) return fail(400, { theme: 'invalid' as const });
		cookies.set(THEME_COOKIE, theme, { path: '/', maxAge: YEAR, httpOnly: true, sameSite: 'lax' });
		return { theme };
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
	}
};
