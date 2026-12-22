import type { SupabaseClient } from '@supabase/supabase-js';
import { queueReminderNotice } from '#lib/queues.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';

/**
 * Sends renewal reminders for housing queues (spec 7.14), right after the
 * listing reminders in the hourly run. The database says which are due
 * (30 and 7 days before the renewal date, on the day and a week after it);
 * each goes only to the member whose queue it is. As with listing reminders,
 * each is recorded before it is sent and released again when no device
 * received it; members without push get it in the in-app list only. Quiet
 * hours hold them until the morning: a reminder about a date can wait.
 */

export type QueueReminderRunResult = {
	/** Members with at least one queue reminder due. */
	members: number;
	/** Queues reminded about by push. */
	sent: number;
	/** Queues reminded about in the in-app list only. */
	recorded: number;
	/** Queues held for quiet hours. */
	held: number;
	/** Queues that could not be delivered to any device; retried next run. */
	failed: number;
	removedSubscriptions: number;
};

export async function sendQueueReminders(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<QueueReminderRunResult> {
	const result: QueueReminderRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_queue_reminders');
	if (error) throw new Error(`Loading pending queue reminders failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const due = recipient.queues;
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += due.length;
			continue;
		}

		const { data: claimed, error: claimError } = await admin
			.from('queue_reminder')
			.upsert(
				due.flatMap((queue) =>
					queue.lead_days.map((lead) => ({
						queue_id: queue.id,
						user_id: recipient.user_id,
						due_on: queue.due_on,
						lead_days: lead
					}))
				),
				{ onConflict: 'queue_id,due_on,lead_days', ignoreDuplicates: true }
			)
			.select('id, queue_id');
		if (claimError) {
			console.error('Recording queue reminders failed', claimError);
			result.failed += due.length;
			continue;
		}
		const claimedQueues = new Set(claimed.map((row) => row.queue_id));
		const toSend = due.filter((queue) => claimedQueues.has(queue.id));
		if (toSend.length === 0) continue;

		const notices = toSend.map((queue) => queueReminderNotice(queue, recipient.language));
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
				.from('queue_reminder')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking queue reminders as sent failed', markError);
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += toSend.length;
			else result.recorded += toSend.length;
		} else {
			const { error: undoError } = await admin.from('queue_reminder').delete().in('id', ids);
			if (undoError) console.error('Releasing unsent queue reminders failed', undoError);
			result.failed += toSend.length;
		}
	}

	return result;
}
