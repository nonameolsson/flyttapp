import type { SupabaseClient } from '@supabase/supabase-js';
import { changeNotices, changePushes, changesHeld } from '#lib/home-changes.ts';
import { memberTimeZone } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import { vapidDetails, webPushSender, type PushSender } from './push.ts';

/**
 * Tells members when a source changes the rent or dates of a home they have
 * saved or applied for, or lists it again (issue #219, spec 7.4). Runs after
 * the reminders in every hourly fetch. Each change is recorded in
 * `listing_change_notice` before it is sent, so two overlapping runs never
 * send the same one, and released when no device received it, so the next run
 * retries. A member without push gets it in the in-app list only.
 */

export type HomeChangeRunResult = {
	/** Members with changes to be told about. */
	members: number;
	/** Homes told about by push (one summary can cover several). */
	sent: number;
	/** Homes told about in the in-app list only, for members without push. */
	recorded: number;
	/** Homes held for quiet hours. */
	held: number;
	/** Homes that could not be delivered to any device; retried next run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

export async function sendHomeChanges(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<HomeChangeRunResult> {
	const result: HomeChangeRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_listing_changes');
	if (error) throw new Error(`Loading pending listing changes failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		// Without a sender (push not set up) every member is in-app only.
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && changesHeld(recipient.preferences, now)) {
			result.held += recipient.homes.length;
			continue;
		}

		// Claim the changes first; one that is already claimed is not sent again.
		const { data: claimed, error: claimError } = await admin
			.from('listing_change_notice')
			.upsert(
				recipient.homes.flatMap((home) =>
					home.changes.map((change) => ({ change_id: change.id, user_id: recipient.user_id }))
				),
				{ onConflict: 'change_id,user_id', ignoreDuplicates: true }
			)
			.select('change_id');
		if (claimError) {
			console.error('Recording listing change notices failed', claimError.message);
			result.failed += recipient.homes.length;
			continue;
		}
		const ids = claimed.map((row) => row.change_id);
		const homes = recipient.homes.map((home) => ({
			...home,
			changes: home.changes.filter((change) => ids.includes(change.id))
		}));

		const timeZone = memberTimeZone(recipient.preferences);
		// Changes that cancel out stay claimed and say nothing.
		const notices = changeNotices(homes, recipient.language, timeZone);
		const { delivered, removed } =
			send && devices.length > 0 && notices.length > 0
				? await deliver(
						admin,
						devices,
						changePushes(homes, recipient.language, timeZone),
						send,
						await unreadWith(admin, recipient.user_id, notices)
					)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		if (delivered || devices.length === 0 || notices.length === 0) {
			if (ids.length > 0) {
				const { error: markError } = await admin
					.from('listing_change_notice')
					.update({ sent_at: now.toISOString() })
					.eq('user_id', recipient.user_id)
					.in('change_id', ids);
				if (markError)
					console.error('Marking listing change notices as sent failed', markError.message);
			}
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += notices.length;
			else result.recorded += notices.length;
		} else {
			const { error: undoError } = await admin
				.from('listing_change_notice')
				.delete()
				.eq('user_id', recipient.user_id)
				.in('change_id', ids);
			if (undoError)
				console.error('Releasing unsent listing change notices failed', undoError.message);
			result.failed += notices.length;
		}
	}

	return result;
}

/** The hourly run's stage. Without VAPID keys the notices are kept in the in-app list only. */
export async function runHomeChanges(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<HomeChangeRunResult> {
	const vapid = vapidDetails(origin);
	return sendHomeChanges(admin, vapid ? webPushSender(vapid) : null);
}
