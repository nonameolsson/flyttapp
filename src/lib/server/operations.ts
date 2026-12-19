import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import { sendAlerts, type AlertRunResult } from './alerts.ts';
import { vapidDetails, webPushSender } from './push.ts';
import { sendReminders, type ReminderRunResult } from './reminders.ts';
import { loadAdapters, runSources, type SourceResult } from './sources/index.ts';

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
	const results = await runSources(admin, fetch, adapters);
	for (const result of results) {
		if (result.error) console.error(`Fetching ${result.source} failed: ${result.error}`);
	}
	return results;
}

export type AlertsOutcome = AlertRunResult | { error: string } | null;

/**
 * Sends the pending push alerts (spec 7.4) and logs the run in `alert_run`.
 * Returns null when push is not set up (no VAPID keys).
 */
export async function runAlerts(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<AlertsOutcome> {
	const vapid = vapidDetails(origin);
	if (!vapid) return null;

	const startedAt = new Date().toISOString();
	let outcome: AlertsOutcome;
	try {
		outcome = await sendAlerts(admin, webPushSender(vapid));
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
		held: counts?.held ?? null,
		failed: counts?.failed ?? null,
		removed_subscriptions: counts?.removedSubscriptions ?? null,
		errors: 'error' in outcome ? outcome.error : null
	});
	// Logging is a nicety: before its migration is applied the table is missing.
	if (logError) console.error('Logging the alert run failed', logError.message);

	return outcome;
}

export type RemindersOutcome = ReminderRunResult | { error: string } | null;

/**
 * Sends the due reminders for saved listings and viewings (spec 7.7).
 * Returns null when push is not set up (no VAPID keys).
 */
export async function runReminders(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<RemindersOutcome> {
	const vapid = vapidDetails(origin);
	if (!vapid) return null;
	try {
		return await sendReminders(admin, webPushSender(vapid));
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending reminders failed', message);
		return { error: message.slice(0, 1000) };
	}
}
