import type { SupabaseClient } from '@supabase/supabase-js';
import { lateNotice } from '#lib/invite.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import type { PushSender } from './push.ts';
import { tellLater } from './status-notices.ts';

/**
 * Tells both members that a friend is late, or in time after all (spec 7.19, issue #456).
 * Sent seconds after the friend has said it, also in quiet hours when they are to be there
 * within three hours; the hourly run sends what failed or was held, on the same day only.
 */
export async function sendLateNotices(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<number> {
	let told = 0;
	const { data: recipients, error } = await admin.rpc('pending_move_lates', {});
	if (error) throw new Error(`Loading who is late failed: ${error.message}`);
	for (const recipient of recipients) {
		const { plan_id, user_id, subscriptions, until } = recipient;
		const devices = send ? subscriptions : [];
		if (devices.length > 0 && !recipient.soon && remindersHeld(recipient.preferences, now))
			continue;
		// Recorded before it is sent, and taken back when it reached nobody.
		const { error: claimError } = await admin
			.from('move_late_notice')
			.upsert({ plan_id, user_id, told_until: until }, { onConflict: 'plan_id,user_id' });
		if (claimError) {
			console.error('Recording a notice of who is late failed', claimError);
			continue;
		}
		const notices = [lateNotice(recipient)];
		const { delivered } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send, await unreadWith(admin, user_id, notices))
				: { delivered: false };
		if (delivered || devices.length === 0) {
			await recordNotifications(admin, user_id, notices, now);
			told += 1;
			continue;
		}
		const { error: undoError } = recipient.told_until
			? await admin
					.from('move_late_notice')
					.update({ told_until: recipient.told_until })
					.match({ plan_id, user_id })
			: await admin.from('move_late_notice').delete().match({ plan_id, user_id });
		if (undoError) console.error('Releasing a notice of who is late failed', undoError);
	}
	return told;
}

/** The database gives what has stood for ten seconds: a friend may still be choosing. */
const LATE_MS = 12_000;

/** Call after every `say_move_late()`. A failure is logged; the hourly run then sends it. */
export function tellOfLateFriend(origin: string): void {
	tellLater(origin, LATE_MS, (admin, send) => sendLateNotices(admin, send));
}
