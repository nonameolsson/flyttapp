import type { SupabaseClient } from '@supabase/supabase-js';
import { moveReminderNotices } from '#lib/move-plan.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';

/**
 * Sends reminders before a moving task's date (spec 7.19), after the queue
 * reminders in the hourly run. The database says which are due and for whom:
 * the member a task belongs to, or both. As with queue reminders, each is
 * recorded before it is sent and released again when no device received it,
 * members without push get it in the in-app list only, and quiet hours hold
 * them until the morning.
 */

export type MoveReminderRunResult = {
	/** Members with at least one moving task due. */
	members: number;
	/** Tasks reminded about by push. */
	sent: number;
	/** Tasks reminded about in the in-app list only. */
	recorded: number;
	/** Tasks held for quiet hours. */
	held: number;
	/** Tasks that could not be delivered to any device; retried next run. */
	failed: number;
	removedSubscriptions: number;
	/** Contacts deleted because their move was 90 days ago. */
	pruned: number;
	error?: string;
};

export async function sendMoveReminders(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<MoveReminderRunResult> {
	const result: MoveReminderRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0,
		pruned: 0
	};
	// First, as the privacy notice promises it, whatever happens to the reminders.
	const pruned = await admin.rpc('prune_move_contacts');
	if (pruned.error) result.error = `Removing contacts failed: ${pruned.error.message}`;
	else result.pruned = pruned.data;

	const { data: recipients, error } = await admin.rpc('pending_move_reminders');
	if (error) throw new Error(`Loading pending move reminders failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const due = recipient.tasks;
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += due.length;
			continue;
		}

		const { data: claimed, error: claimError } = await admin
			.from('move_reminder')
			.upsert(
				due.flatMap((task) =>
					task.lead_days.map((lead) => ({
						task_id: task.id,
						user_id: recipient.user_id,
						due_on: task.due_on,
						lead_days: lead
					}))
				),
				{ onConflict: 'task_id,user_id,due_on,lead_days', ignoreDuplicates: true }
			)
			.select('id, task_id');
		if (claimError) {
			console.error('Recording move reminders failed', claimError);
			result.failed += due.length;
			continue;
		}
		const claimedTasks = new Set(claimed.map((row) => row.task_id));
		const toSend = due.filter((task) => claimedTasks.has(task.id));
		if (toSend.length === 0) continue;

		const notices = moveReminderNotices(toSend, recipient.language, recipient.user_id);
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
				.from('move_reminder')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking move reminders as sent failed', markError);
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += toSend.length;
			else result.recorded += toSend.length;
		} else {
			const { error: undoError } = await admin.from('move_reminder').delete().in('id', ids);
			if (undoError) console.error('Releasing unsent move reminders failed', undoError);
			result.failed += toSend.length;
		}
	}

	return result;
}
