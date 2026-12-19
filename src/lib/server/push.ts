import { sendNotification } from 'web-push';
import { PUBLIC_VAPID_PUBLIC_KEY } from '$app/env/public';
import { VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '$app/env/private';
import type { PushPayload } from '#lib/alerts.ts';

/** Sending web push (spec 7.4) with the VAPID keys from the environment. */

export type VapidDetails = { subject: string; publicKey: string; privateKey: string };

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/**
 * "sent", "gone" when the push service says the subscription no longer exists
 * (it should be deleted), or "failed" for anything else (try again later).
 */
export type PushOutcome = 'sent' | 'gone' | 'failed';

export type PushSender = (target: PushTarget, payload: PushPayload) => Promise<PushOutcome>;

/** The VAPID keys, or null when push is not set up. `origin` is the default subject. */
export function vapidDetails(origin: string): VapidDetails | null {
	if (!PUBLIC_VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return null;
	return {
		subject: VAPID_SUBJECT ?? origin,
		publicKey: PUBLIC_VAPID_PUBLIC_KEY,
		privateKey: VAPID_PRIVATE_KEY
	};
}

/** A sender that delivers through the browser's push service. */
export function webPushSender(vapid: VapidDetails): PushSender {
	return async (target, payload) => {
		try {
			await sendNotification(
				{ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
				JSON.stringify(payload),
				{
					vapidDetails: vapid,
					// A listing alert is stale after a day.
					TTL: 24 * 60 * 60,
					urgency: 'high',
					timeout: 10_000
				}
			);
			return 'sent';
		} catch (err) {
			const status = (err as { statusCode?: number }).statusCode;
			if (status === 404 || status === 410) return 'gone';
			console.error('Sending a push notification failed', status ?? err);
			return 'failed';
		}
	};
}
