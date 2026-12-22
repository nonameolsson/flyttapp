import { waitUntil } from '@vercel/functions';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	statusNotices,
	statusNoticesHeld,
	statusPushes,
	takenBack,
	wantsToKnow
} from '#lib/status-notices.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import { vapidDetails, webPushSender, type PushSender } from './push.ts';
import { createAdminClient } from './supabase.ts';

/**
 * Tells a member when the other member changes a listing's status or books a
 * viewing (spec 7.4). The database queues each change (`status_notice`);
 * `tellOtherMember()` sends it shortly after the change, once it can no longer
 * be undone, and the hourly run sends what was left: held by quiet hours, or
 * not delivered. A change is taken off the queue before it is sent, so two
 * overlapping runs never send the same one, and put back when no device
 * received it. A member without push gets it in the in-app list only.
 */

/** A little longer than the 15 seconds `pending_status_notices()` lets a change settle. */
const SETTLE_MS = 17_000;

/** After this a change is no longer news; `pending_status_notices()` leaves it out. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

export type StatusNoticeRunResult = {
	/** Members with changes to be told about. */
	members: number;
	/** Listings told about by push (one summary can cover several). */
	sent: number;
	/** Listings told about in the in-app list only, for members without push. */
	recorded: number;
	/** Listings held for quiet hours. */
	held: number;
	/** Listings that could not be delivered to any device; retried by the hourly run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

export async function sendStatusNotices(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	{ listingId, now = new Date() }: { listingId?: string; now?: Date } = {}
): Promise<StatusNoticeRunResult> {
	const result: StatusNoticeRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_status_notices', {
		p_listing: listingId ?? null
	});
	if (error) throw new Error(`Loading pending status notices failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		// Without a sender (push not set up) every member is in-app only.
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && statusNoticesHeld(recipient.preferences, now)) {
			result.held += recipient.changes.length;
			continue;
		}

		const { data: taken, error: takeError } = await admin
			.from('status_notice')
			.delete()
			.eq('user_id', recipient.user_id)
			.in(
				'status_id',
				recipient.changes.flatMap((change) => change.notices.map((notice) => notice.status_id))
			)
			.select('status_id');
		if (takeError) {
			console.error('Taking status notices off the queue failed', takeError.message);
			result.failed += recipient.changes.length;
			continue;
		}
		const ours = new Set(taken.map((row) => row.status_id));
		const changes = recipient.changes.filter(
			(change) =>
				!takenBack(change) &&
				wantsToKnow(change, recipient.preferences.notify_status_changes, now) &&
				change.notices.some((notice) => ours.has(notice.status_id))
		);
		if (changes.length === 0) continue;

		const notices = statusNotices(changes, recipient, now);
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(
						admin,
						devices,
						statusPushes(changes, recipient, now),
						send,
						await unreadWith(admin, recipient.user_id, notices)
					)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		if (delivered || devices.length === 0) {
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += changes.length;
			else result.recorded += changes.length;
		} else {
			const { error: returnError } = await admin
				.from('status_notice')
				.insert(
					changes.flatMap((change) =>
						change.notices
							.filter((notice) => ours.has(notice.status_id))
							.map((notice) => ({ ...notice, user_id: recipient.user_id }))
					)
				);
			if (returnError) console.error('Putting status notices back failed', returnError.message);
			result.failed += changes.length;
		}
	}

	return result;
}

/** The hourly run's stage: everything still queued, then what is too old to tell. */
export async function runStatusNotices(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<StatusNoticeRunResult> {
	const vapid = vapidDetails(origin);
	const result = await sendStatusNotices(admin, vapid ? webPushSender(vapid) : null);
	const { error } = await admin
		.from('status_notice')
		.delete()
		.lt('created_at', new Date(Date.now() - KEEP_MS).toISOString());
	if (error) console.error('Pruning old status notices failed', error.message);
	return result;
}

/**
 * Tells the other member about a status change just saved on a listing, after
 * the answer has gone out and the change has settled. Call it wherever a
 * status is saved. A failure is logged; the hourly run then sends it.
 */
export function tellOtherMember(origin: string, listingId: string): void {
	waitUntil(
		(async () => {
			await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
			try {
				const vapid = vapidDetails(origin);
				await sendStatusNotices(createAdminClient(), vapid ? webPushSender(vapid) : null, {
					listingId
				});
			} catch (err) {
				console.error(
					'Telling the other member failed',
					err instanceof Error ? err.message : String(err)
				);
			}
		})()
	);
}
