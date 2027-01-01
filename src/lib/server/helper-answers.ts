import type { SupabaseClient } from '@supabase/supabase-js';
import { addressNotice, answersNotice } from '#lib/invite.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';

/**
 * Tells the members when friends have answered the invite to help with the move
 * (spec 7.19). It runs once an hour with the other reminders, so that an evening when
 * a whole group answers gives one notice an hour and not thirty. Quiet hours hold it
 * until the morning. As with moving reminders it is recorded before it is sent, and
 * taken back when no device received it.
 */

export type HelperAnswersRunResult = {
	/** Members with answers they had not been told about. */
	members: number;
	/** Told by push. */
	sent: number;
	/** Told in the in-app list only. */
	recorded: number;
	held: number;
	/** Not delivered to any device; tried again in the next run. */
	failed: number;
	removedSubscriptions: number;
	/** Members told that friends can see the addresses. */
	addresses: number;
	/** People deleted because their move is over. */
	pruned: number;
	error?: string;
};

export async function sendHelperAnswers(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<HelperAnswersRunResult> {
	const result: HelperAnswersRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0,
		addresses: 0,
		pruned: 0
	};
	// First, as the pages promise it, whatever happens to the notices.
	const pruned = await admin.rpc('prune_move_helpers');
	if (pruned.error) result.error = `Removing helpers failed: ${pruned.error.message}`;
	else result.pruned = pruned.data;

	const { data: recipients, error } = await admin.rpc('pending_helper_answers');
	if (error) throw new Error(`Loading helpers' answers failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const { plan_id, user_id, subscriptions, until } = recipient;
		const devices = send ? subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += 1;
			continue;
		}
		const { error: claimError } = await admin
			.from('move_helper_notice')
			.upsert({ plan_id, user_id, told_until: until }, { onConflict: 'plan_id,user_id' });
		if (claimError) {
			console.error("Recording a notice of helpers' answers failed", claimError);
			result.failed += 1;
			continue;
		}

		const notices = [answersNotice(recipient)];
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send, await unreadWith(admin, user_id, notices))
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;
		if (delivered || devices.length === 0) {
			await recordNotifications(admin, user_id, notices, now);
			if (delivered) result.sent += 1;
			else result.recorded += 1;
			continue;
		}
		result.failed += 1;
		const { error: undoError } = recipient.told_until
			? await admin
					.from('move_helper_notice')
					.update({ told_until: recipient.told_until })
					.match({ plan_id, user_id })
			: await admin.from('move_helper_notice').delete().match({ plan_id, user_id });
		if (undoError) console.error("Releasing a notice of helpers' answers failed", undoError);
	}
	await tellAddresses(admin, send, now, result);
	return result;
}

/** Tells the members once that the addresses have begun to show by themselves. */
async function tellAddresses(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now: Date,
	result: HelperAnswersRunResult
): Promise<void> {
	const { data: recipients, error } = await admin.rpc('pending_address_notices');
	if (error) {
		result.error ??= `Loading address notices failed: ${error.message}`;
		return;
	}
	for (const recipient of recipients) {
		const { plan_id, user_id, subscriptions, shown_on } = recipient;
		const devices = send ? subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += 1;
			continue;
		}
		const { error: claimError } = await admin
			.from('move_address_notice')
			.upsert({ plan_id, user_id, shown_on }, { onConflict: 'plan_id,user_id' });
		if (claimError) {
			console.error('Recording an address notice failed', claimError);
			result.failed += 1;
			continue;
		}
		const notices = [addressNotice(recipient)];
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send, await unreadWith(admin, user_id, notices))
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;
		if (delivered || devices.length === 0) {
			await recordNotifications(admin, user_id, notices, now);
			result.addresses += 1;
			continue;
		}
		result.failed += 1;
		const { error: undoError } = recipient.told
			? await admin
					.from('move_address_notice')
					.update({ shown_on: recipient.told })
					.match({ plan_id, user_id })
			: await admin.from('move_address_notice').delete().match({ plan_id, user_id });
		if (undoError) console.error('Releasing an address notice failed', undoError);
	}
}
