import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import { sendAlerts, type AlertRunResult } from './alerts.ts';
import { vapidDetails, webPushSender } from './push.ts';
import { sendReminders, type ReminderRunResult } from './reminders.ts';
import {
	loadAdapters,
	loadHouseholdAreas,
	runSources,
	type SourceResult
} from './sources/index.ts';

/**
 * The jobs behind /api/fetch-listings, shared with the admin page so a run
 * started by hand behaves exactly like the hourly one.
 */

/** Fetches every source, or only the named one. */
export async function fetchListings(
	admin: SupabaseClient<Database>,
	source?: string
): Promise<SourceResult[]> {
	const all = await loadAdapters(admin);
	const adapters = source ? all.filter((adapter) => adapter.name === source) : all;
	if (adapters.length === 0) throw new Error(`Unknown source: ${source}`);
	if (!source) {
		// A full run covers every household's areas as they are now, so no
		// household needs a fetch of its own for a change made before it.
		const { error } = await admin.rpc('claim_area_refresh', {});
		// Before the area refresh migration is applied the function is missing.
		if (error) console.error('Marking areas as fetched failed', error.message);
	}
	const results = await runSources(admin, fetch, adapters, undefined, { store: true });
	for (const result of results) {
		if (result.error) console.error(`Fetching ${result.source} failed: ${result.error}`);
	}
	if (!source) {
		// Keys no area uses any more are kept until they are a day old.
		const { error } = await admin
			.from('source_fetch')
			.delete()
			.lt('fetched_at', new Date(Date.now() - 24 * 3_600_000).toISOString());
		if (error) console.error('Pruning kept fetches failed', error.message);
	}
	return results;
}

/**
 * How long a key's listings from an earlier fetch are reused by an area
 * refresh: since the last hourly run, which fetches every key.
 */
export const REFRESH_REUSE_MINUTES = 75;

/**
 * Fetches for one household whose search areas changed since its last fetch
 * (spec 7.10), so the feed follows a new or changed area at once instead of
 * at the next hourly run. Only keys not fetched since the last hourly run
 * (a new area's) are asked for; the others come from `source_fetch`, and
 * listings the areas no longer cover are marked removed, as in the hourly
 * run. The listings this brings in alert no one: a new area's backlog is not
 * news. Returns null when nothing was due (or another tab already started it).
 */
export async function refreshHouseholdAreas(
	admin: SupabaseClient<Database>,
	householdId: string
): Promise<SourceResult[] | null> {
	const { data: claimed, error } = await admin.rpc('claim_area_refresh', {
		p_household: householdId
	});
	if (error) throw new Error(`Claiming the area fetch failed: ${error.message}`);
	if (!claimed) return null;

	const [adapters, households] = await Promise.all([
		loadAdapters(admin),
		loadHouseholdAreas(admin, householdId)
	]);
	const results = await runSources(admin, fetch, adapters, households, {
		log: false,
		store: true,
		reuseMinutes: REFRESH_REUSE_MINUTES
	});
	for (const result of results) {
		if (result.error)
			console.error(`Fetching ${result.source} for new areas failed: ${result.error}`);
	}
	const { error: skipError } = await admin.rpc('skip_area_refresh_alerts', {
		p_household: householdId
	});
	if (skipError) console.error('Keeping new areas quiet failed', skipError.message);
	return results;
}

export type AlertsOutcome = AlertRunResult | { error: string };

/**
 * Sends the pending push alerts (spec 7.4) and logs the run in `alert_run`.
 * Without VAPID keys nothing is pushed, but alerts are still kept in the
 * in-app list.
 */
export async function runAlerts(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<AlertsOutcome> {
	const vapid = vapidDetails(origin);
	const startedAt = new Date().toISOString();
	let outcome: AlertsOutcome;
	try {
		outcome = await sendAlerts(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending alerts failed', message);
		outcome = { error: message.slice(0, 1000) };
	}

	const counts = 'error' in outcome ? null : outcome;
	const { error: logError } = await admin.from('alert_run').insert({
		started_at: startedAt,
		finished_at: new Date().toISOString(),
		members: counts?.members ?? null,
		sent: counts?.sent ?? null,
		recorded: counts?.recorded ?? null,
		held: counts?.held ?? null,
		failed: counts?.failed ?? null,
		removed_subscriptions: counts?.removedSubscriptions ?? null,
		errors: 'error' in outcome ? outcome.error : null
	});
	// Logging is a nicety: before its migration is applied the table is missing.
	if (logError) console.error('Logging the alert run failed', logError.message);

	return outcome;
}

export type RemindersOutcome = ReminderRunResult | { error: string };

/**
 * Sends the due reminders for saved listings and viewings (spec 7.7).
 * Without VAPID keys nothing is pushed, but reminders are still kept in the
 * in-app list.
 */
export async function runReminders(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<RemindersOutcome> {
	const vapid = vapidDetails(origin);
	try {
		return await sendReminders(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending reminders failed', message);
		return { error: message.slice(0, 1000) };
	}
}
