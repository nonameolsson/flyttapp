import { fail } from '@sveltejs/kit';
import { sendTestNotification } from '#lib/server/alerts.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => ({
	// The public key lets the browser subscribe; null hides the push settings.
	vapidPublicKey: vapidDetails(url.origin)?.publicKey ?? null
});

export const actions: Actions = {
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
