import type { SupabaseClient } from '@supabase/supabase-js';
import {
	alertPayloads,
	chooseAlerts,
	isQuietTime,
	pushPart,
	testPayload,
	type PushPayload
} from '#lib/alerts.ts';
import type { Database, Language } from '#lib/supabase/database.types.ts';
import { withConditions } from './listing-condition.ts';
import { withWarningSigns } from './listing-summary.ts';
import { recordNotifications, unreadWith } from './notifications.ts';
import { loadCommute } from './places.ts';
import type { PushSender, PushTarget } from './push.ts';

/**
 * Sends push alerts for new listings (spec 7.4). Runs after every hourly
 * fetch. For each member the new listings are scored with their own weights;
 * those at or above their threshold are announced once. A member with push
 * gets them on their devices, unless it is their quiet hours (held alerts are
 * picked up by the first run after, since nothing is recorded for them), and
 * in the in-app list. A member without push, or when push is not set up,
 * gets them in the in-app list only, at once: that list is silent.
 */

export type AlertRunResult = {
	/** Members with new listings to consider. */
	members: number;
	/** Listings announced by push (one summary notification can cover several). */
	sent: number;
	/** Listings kept in the in-app list only, for members without push. */
	recorded: number;
	/** Listings held for quiet hours. */
	held: number;
	/** Listings that could not be delivered to any device; retried next run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

/**
 * Sends every payload to every target and removes the targets that are gone.
 * Only the push part of each payload goes to the device, with `unread`, the
 * number for the app's icon (`unreadWith()`), when it is known.
 */
export async function deliver(
	admin: SupabaseClient<Database>,
	targets: (PushTarget & { id: string })[],
	payloads: PushPayload[],
	send: PushSender,
	unread: number | null = null
): Promise<{ delivered: boolean; removed: number }> {
	let delivered = false;
	const gone = new Set<string>();
	const count = unread === null ? {} : { unread };
	for (const target of targets) {
		for (const payload of payloads) {
			const outcome = await send(target, { ...pushPart(payload), ...count });
			if (outcome === 'sent') delivered = true;
			if (outcome === 'gone') {
				gone.add(target.id);
				break;
			}
		}
	}
	if (gone.size > 0) {
		const { error } = await admin
			.from('push_subscription')
			.delete()
			.in('id', [...gone]);
		if (error) console.error('Removing expired push subscriptions failed', error);
	}
	return { delivered, removed: gone.size };
}

export async function sendAlerts(
	admin: SupabaseClient<Database>,
	send: PushSender | null,
	now = new Date()
): Promise<AlertRunResult> {
	const result: AlertRunResult = {
		members: 0,
		sent: 0,
		recorded: 0,
		held: 0,
		failed: 0,
		removedSubscriptions: 0
	};

	const { data: recipients, error } = await admin.rpc('pending_alerts');
	if (error) throw new Error(`Loading pending alerts failed: ${error.message}`);

	for (const recipient of recipients) {
		result.members += 1;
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
		const chosen = chooseAlerts(recipient, areas, now);
		if (chosen.length === 0) continue;

		// Without a sender (push not set up) every member is in-app only.
		const devices = send ? recipient.subscriptions : [];
		const prefs = recipient.preferences;
		if (
			devices.length > 0 &&
			isQuietTime(now, prefs.quiet_hours_start, prefs.quiet_hours_end, prefs.time_zone)
		) {
			result.held += chosen.length;
			continue;
		}

		// Claim the alerts first, so two overlapping runs never send the same one.
		const { data: claimed, error: claimError } = await admin
			.from('alert')
			.upsert(
				chosen.map(({ listing, score }) => ({
					listing_id: listing.id,
					user_id: recipient.user_id,
					score
				})),
				{ onConflict: 'listing_id,user_id', ignoreDuplicates: true }
			)
			.select('id, listing_id');
		if (claimError) {
			console.error('Recording alerts failed', claimError);
			result.failed += chosen.length;
			continue;
		}
		const claimedIds = new Set(claimed.map((row) => row.listing_id));
		const toSend = chosen.filter(({ listing }) => claimedIds.has(listing.id));
		if (toSend.length === 0) continue;

		// A warning names what the AI found too (spec 7.9).
		const signed = await withWarningSigns(
			admin,
			toSend.map(({ listing }) => listing)
		);
		const notices = alertPayloads(
			toSend.map((alert, i) => ({ ...alert, listing: signed[i] })),
			recipient.language
		);
		// No device to push to: the in-app entry is all there is, and the claim
		// stays so the same alert is never recorded twice.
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
				.from('alert')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking alerts as sent failed', markError);
			// Kept for the in-app list, so it can be read after the push is gone.
			await recordNotifications(admin, recipient.user_id, notices, now);
			if (delivered) result.sent += toSend.length;
			else result.recorded += toSend.length;
		} else {
			// Nothing reached any device: forget the claim so the next run retries.
			const { error: undoError } = await admin.from('alert').delete().in('id', ids);
			if (undoError) console.error('Releasing unsent alerts failed', undoError);
			result.failed += toSend.length;
		}
	}

	return result;
}

/**
 * Sends the test notification to the member's devices, or only to the one
 * with `endpoint` (the device the member is testing from). Returns how many
 * devices received it; a device the push service no longer knows is removed.
 */
export async function sendTestNotification(
	admin: SupabaseClient<Database>,
	userId: string,
	language: Language,
	send: PushSender,
	endpoint?: string
): Promise<number> {
	let query = admin
		.from('push_subscription')
		.select('id, endpoint, p256dh, auth')
		.eq('user_id', userId);
	if (endpoint) query = query.eq('endpoint', endpoint);
	const { data: targets, error } = await query;
	if (error) throw new Error(`Loading push subscriptions failed: ${error.message}`);

	let sent = 0;
	const gone: string[] = [];
	for (const target of targets) {
		const outcome = await send(target, testPayload(language));
		if (outcome === 'sent') sent += 1;
		if (outcome === 'gone') gone.push(target.id);
	}
	if (gone.length > 0) await admin.from('push_subscription').delete().in('id', gone);
	return sent;
}
