import type { SupabaseClient } from '@supabase/supabase-js';
import { dueReminders, reminderPayloads, remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';

/**
 * Sends reminders for saved listings and booked viewings (spec 7.7). Runs
 * after the alerts in every hourly fetch. Each reminder is recorded before it
 * is sent, so two overlapping runs never send the same one, and released
 * again when no device received it, so the next run retries. A member without
 * push (or when push is not set up) gets them in the in-app list only, at
 * once, and the claim stays.
 */

export type ReminderRunResult = {
	/** Members with listings that may need a reminder. */
	members: number;
	/** Listings reminded about by push (one summary notification can cover several). */
	sent: number;
	/** Listings reminded about in the in-app list only, for members without push. */
	recorded: number;
	/** Reminders held for quiet hours. */
	held: number;
	/** Reminders that could not be delivered to any device; retried next run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

export async function sendReminders(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<ReminderRunResult> {
	const result: ReminderRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_reminders');
	if (error) throw new Error(`Loading pending reminders failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const due = dueReminders(recipient, now);
		if (due.length === 0) continue;
		// Without a sender (push not set up) every member is in-app only.
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += due.length;
			continue;
		}

		// Claim the reminders first; a claim that already exists is not sent again.
		const { data: claimed, error: claimError } = await admin
			.from('reminder')
			.upsert(
				due.flatMap((reminder) =>
					reminder.claims.map((claim) => ({
						listing_id: reminder.listing.id,
						user_id: recipient.user_id,
						...claim
					}))
				),
				{ onConflict: 'listing_id,user_id,kind,target_at,lead_hours', ignoreDuplicates: true }
			)
			.select('id, listing_id');
		if (claimError) {
			console.error('Recording reminders failed', claimError);
			result.failed += due.length;
			continue;
		}
		const claimedListings = new Set(claimed.map((row) => row.listing_id));
		const toSend = due.filter((reminder) => claimedListings.has(reminder.listing.id));
		if (toSend.length === 0) continue;

		const notices = reminderPayloads(toSend, recipient, now);
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(
						admin,
						devices,
						notices,
						send,
						await unreadWith(admin, recipient.user_id, notices)
					)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		const ids = claimed.map((row) => row.id);
		if (delivered || devices.length === 0) {
			const { error: markError } = await admin
				.from('reminder')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking reminders as sent failed', markError);
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += toSend.length;
			else result.recorded += toSend.length;
		} else {
			const { error: undoError } = await admin.from('reminder').delete().in('id', ids);
			if (undoError) console.error('Releasing unsent reminders failed', undoError);
			result.failed += toSend.length;
		}
	}

	return result;
}
