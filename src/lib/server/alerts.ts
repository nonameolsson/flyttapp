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
import { recordNotifications } from './notifications.ts';
import type { PushSender, PushTarget } from './push.ts';

/**
 * Sends push alerts for new listings (spec 7.4). Runs after every hourly
 * fetch. For each member with notifications on, the new listings are scored
 * with their own weights; those at or above their threshold are announced
 * once, unless it is the member's quiet hours. Held alerts are picked up by
 * the first run after the quiet hours, since nothing is recorded for them.
 */

export type AlertRunResult = {
	/** Members with notifications on and new listings to consider. */
	members: number;
	/** Listings announced (one summary notification can cover several). */
	sent: number;
	/** Listings held for quiet hours. */
	held: number;
	/** Listings that could not be delivered to any device; retried next run. */
	failed: number;
	/** Subscriptions removed because the push service said they are gone. */
	removedSubscriptions: number;
};

/**
 * Sends every payload to every target and removes the targets that are gone.
 * Only the push part of each payload goes to the device.
 */
export async function deliver(
	admin: SupabaseClient<Database>,
	targets: (PushTarget & { id: string })[],
	payloads: PushPayload[],
	send: PushSender
): Promise<{ delivered: boolean; removed: number }> {
	let delivered = false;
	const gone = new Set<string>();
	for (const target of targets) {
		for (const payload of payloads) {
			const outcome = await send(target, pushPart(payload));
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
	send: PushSender,
	now = new Date()
): Promise<AlertRunResult> {
	const result: AlertRunResult = {
		members: 0,
		sent: 0,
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
		const chosen = chooseAlerts(recipient, areas, now);
		if (chosen.length === 0) continue;

		const prefs = recipient.preferences;
		if (isQuietTime(now, prefs.quiet_hours_start, prefs.quiet_hours_end, prefs.time_zone)) {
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

		const notices = alertPayloads(toSend, recipient.language);
		const { delivered, removed } = await deliver(admin, recipient.subscriptions, notices, send);
		result.removedSubscriptions += removed;

		const ids = claimed.map((row) => row.id);
		if (delivered) {
			const { error: markError } = await admin
				.from('alert')
				.update({ sent_at: now.toISOString() })
				.in('id', ids);
			if (markError) console.error('Marking alerts as sent failed', markError);
			// Kept for the in-app list, so it can be read after the push is gone.
			await recordNotifications(admin, recipient.user_id, notices, now);
			result.sent += toSend.length;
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
