import type { SupabaseClient } from '@supabase/supabase-js';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { vacancyPageNotice } from '#lib/vacancy-pages.ts';
import { deliver } from './alerts.ts';
import { recordNotifications } from './notifications.ts';
import type { PushSender } from './push.ts';
import type { SourceAdapter } from './sources/types.ts';
import type { SourceResult } from './sources/index.ts';

/**
 * Changes on landlords' vacancy pages (issue #51, spec 5, 7.4, 7.10). The
 * hourly read of each vacancy page also gives a fingerprint of the page's
 * text outside the homes read from it. When that changes and the read
 * brought no new listing, the landlord may have written a vacancy the
 * reader cannot see: the database records the change, and every member of
 * a household that follows the landlord is told, with a link to the page.
 */

/**
 * Keeps the fingerprint of every vacancy page read in this run, and returns
 * how many changes were recorded. A page that failed to load is left as it
 * was. A failure here is logged and never stops the run.
 */
export async function recordVacancyPages(
	admin: SupabaseClient<Database>,
	adapters: SourceAdapter[],
	results: SourceResult[]
): Promise<number> {
	let changes = 0;
	for (const adapter of adapters) {
		const fingerprint = adapter.fingerprint?.();
		if (!fingerprint) continue;
		const result = results.find((entry) => entry.source === adapter.name);
		if (!result || result.error || result.skipped) continue;
		const { data, error } = await admin.rpc('record_vacancy_page', {
			p_landlord: adapter.name,
			p_hash: fingerprint,
			p_new: result.new
		});
		// Before its migration is applied the function is missing.
		if (error) console.error(`Keeping ${adapter.name}'s vacancy page failed`, error.message);
		else if (data) changes += 1;
	}
	return changes;
}

export type VacancyPageRunResult = {
	/** Members with at least one change to hear about. */
	members: number;
	/** Changes told by push. */
	sent: number;
	/** Changes told in the in-app list only. */
	recorded: number;
	/** Changes held for quiet hours. */
	held: number;
	/** Changes that could not be delivered to any device; retried next run. */
	failed: number;
	removedSubscriptions: number;
};

/**
 * Tells members about vacancy page changes, after the queue reminders in the
 * hourly run. Like reminders, each is recorded before it is sent and
 * released again when no device received it; members without push get it
 * in the in-app list only, and quiet hours hold it until the morning.
 */
export async function sendVacancyPageNotices(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<VacancyPageRunResult> {
	const result: VacancyPageRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_vacancy_page_notices');
	if (error) throw new Error(`Loading vacancy page changes failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const due = recipient.changes;
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += due.length;
			continue;
		}

		const { data: claimed, error: claimError } = await admin
			.from('vacancy_page_notice')
			.upsert(
				due.map((change) => ({ change_id: change.id, user_id: recipient.user_id })),
				{ onConflict: 'change_id,user_id', ignoreDuplicates: true }
			)
			.select('id, change_id');
		if (claimError) {
			console.error('Recording vacancy page notices failed', claimError);
			result.failed += due.length;
			continue;
		}
		const claimedChanges = new Set(claimed.map((row) => row.change_id));
		const toSend = due.filter((change) => claimedChanges.has(change.id));
		if (toSend.length === 0) continue;

		const notices = toSend.map((change) => vacancyPageNotice(change, recipient.language));
		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(admin, devices, notices, send)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		const ids = claimed.map((row) => row.id);
		if (delivered || devices.length === 0) {
			const { error: markError } = await admin
				.from('vacancy_page_notice')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking vacancy page notices as sent failed', markError);
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += toSend.length;
			else result.recorded += toSend.length;
		} else {
			const { error: undoError } = await admin.from('vacancy_page_notice').delete().in('id', ids);
			if (undoError) console.error('Releasing unsent vacancy page notices failed', undoError);
			result.failed += toSend.length;
		}
	}

	return result;
}
