import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { sendTestNotification } from '#lib/server/alerts.ts';
import { runAlerts } from '#lib/server/operations.ts';
import { vapidDetails, webPushSender } from '#lib/server/push.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Alerts: send a test notification, send pending alerts now, and read the alert runs. */

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const { data, error } = await locals.supabase
		.from('alert_run')
		.select('*')
		.order('started_at', { ascending: false })
		.limit(15);
	if (error) console.error('Admin: loading alert runs failed', error.message);
	return { alertRuns: data ?? [] };
};

export const actions: Actions = {
	/** Sends pending alerts now, exactly like the hourly run. */
	alerts: async ({ locals, url }) => {
		await requireAdmin(locals);
		const outcome = await runAlerts(createAdminClient(), url.origin);
		if (!outcome) return fail(503, { alertsError: m.admin_push_off() });
		if ('error' in outcome) return fail(500, { alertsError: outcome.error });
		return { alertsRun: outcome };
	},

	/** Sends the test notification to the admin's own devices. */
	testPush: async ({ locals, url }) => {
		await requireAdmin(locals);
		const vapid = vapidDetails(url.origin);
		if (!vapid) return fail(503, { testResult: 'off' as const });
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
				webPushSender(vapid)
			);
			return { testResult: 'sent' as const, testDevices: sent };
		} catch (err) {
			console.error('Admin test notification failed', err);
			return fail(500, { testResult: 'failed' as const });
		}
	}
};
