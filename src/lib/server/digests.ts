import type { SupabaseClient } from '@supabase/supabase-js';
import { chooseDigest, digestNotice } from '#lib/digest.ts';
import { remindersHeld } from '#lib/reminders.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { deliver } from './alerts.ts';
import { withConditions } from './listing-condition.ts';
import { withWarningSigns } from './listing-summary.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import { loadCommute } from './places.ts';
import type { PushSender } from './push.ts';

/**
 * Sends the daily digest of new listings (spec 7.4, issue #54), right after
 * the alerts in the hourly run. The database says whose digest time has
 * passed without a digest, and which listings are new since their last one.
 * Each digest is claimed before it is sent (one per member and digest time)
 * and released again when no device received it; members without push get
 * it in the in-app list only. Quiet hours hold it until they end. A digest
 * with nothing new is recorded, so the day counts as covered, but not sent.
 */

export type DigestRunResult = {
	/** Members whose digest was due. */
	members: number;
	/** Digests pushed. */
	sent: number;
	/** Digests kept in the in-app list only, for members without push. */
	recorded: number;
	/** Digests with nothing new: recorded, not sent. */
	empty: number;
	/** Digests held for quiet hours. */
	held: number;
	/** Digests that could not be delivered to any device; retried next run. */
	failed: number;
	removedSubscriptions: number;
};

export async function sendDigests(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<DigestRunResult> {
	const result: DigestRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		empty: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_digests');
	if (error) throw new Error(`Loading pending digests failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
		const devices = send ? recipient.subscriptions : [];
		if (devices.length > 0 && remindersHeld(recipient.preferences, now)) {
			result.held += 1;
			continue;
		}

		const areas = (recipient.areas ?? []).map((area) => ({
			center: { lat: area.center_lat, lng: area.center_lng }
		}));
		// The AI's condition ratings (issue #18), as on the feed.
		recipient.listings = await withConditions(admin, recipient.listings);
		// The commute factor needs the cached travel times (spec 6, 7.8).
		if (recipient.preferences.weight_commute > 0 && recipient.listings.length > 0) {
			const commute = await loadCommute(
				admin,
				recipient.preferences,
				recipient.listings.map((listing) => listing.id),
				recipient.user_id
			);
			recipient.listings = recipient.listings.map((listing) => ({
				...listing,
				commute: commute[listing.id] ?? null
			}));
		}
		const digest = chooseDigest(recipient, areas, now);
		// A warning names what the AI found too (spec 7.9).
		const signed = await withWarningSigns(
			admin,
			digest.best.map(({ listing }) => listing)
		);
		const notice = digestNotice(
			{ ...digest, best: digest.best.map((item, i) => ({ ...item, listing: signed[i] })) },
			recipient.language
		);

		// Claim the digest first, so two overlapping runs never send it twice.
		const { data: claimed, error: claimError } = await admin
			.from('digest')
			.upsert(
				[
					{
						user_id: recipient.user_id,
						slot_at: recipient.slot_at,
						listings: digest.count,
						// Nothing to send: the day is covered as it is.
						sent_at: notice ? null : now.toISOString()
					}
				],
				{ onConflict: 'user_id,slot_at', ignoreDuplicates: true }
			)
			.select('id');
		if (claimError) {
			console.error('Recording the digest failed', claimError);
			result.failed += 1;
			continue;
		}
		if (claimed.length === 0) continue;
		if (!notice) {
			result.empty += 1;
			continue;
		}

		const { delivered, removed } =
			send && devices.length > 0
				? await deliver(
						admin,
						devices,
						[notice],
						send,
						await unreadWith(admin, recipient.user_id, [notice])
					)
				: { delivered: false, removed: 0 };
		result.removedSubscriptions += removed;

		const ids = claimed.map((row) => row.id);
		if (delivered || devices.length === 0) {
			const { error: markError } = await admin
				.from('digest')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking the digest as sent failed', markError);
			await recordNotifications(admin, recipient.user_id, [notice], now);
			if (delivered) result.sent += 1;
			else result.recorded += 1;
		} else {
			// Nothing reached any device: forget the claim so the next run retries.
			const { error: undoError } = await admin.from('digest').delete().in('id', ids);
			if (undoError) console.error('Releasing the unsent digest failed', undoError);
			result.failed += 1;
		}
	}

	return result;
}
