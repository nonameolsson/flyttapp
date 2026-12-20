import { timingSafeEqual } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { FETCH_SECRET } from '$app/env/private';
import { pruneNotifications } from '#lib/server/notifications.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import {
	fetchListings,
	runAlerts,
	runPlaces,
	runQueueReminders,
	runReminders,
	runSummaries,
	runVacancyPageNotices
} from '#lib/server/operations.ts';
import type { RequestHandler } from './$types';

/**
 * Fetches listings from every source (spec 5). Called hourly by a Supabase
 * scheduled job (pg_cron + pg_net, see supabase/README.md) with
 * `Authorization: Bearer <FETCH_SECRET>`. Kept behind this one endpoint so the
 * trigger can move to Vercel cron later without code changes.
 *
 * After fetching it looks up default places for new search areas and
 * computes the new listings' travel times (spec 7.8), so the commute factor
 * can score them (spec 6). Then it sends push alerts for new listings (spec
 * 7.4); this also sends alerts held during quiet hours, so it runs even if
 * every source failed. Then it sends reminders for saved listings and booked
 * viewings (spec 7.7) and for housing queues to renew (spec 7.14), and
 * tells members when a followed landlord's vacancy page changed without a
 * new listing (issue #51). All are kept as in-app notifications; old ones
 * are pruned here. Last, with the time left, it writes the AI summary of
 * new listings (issue #55).
 */

// Every source runs in one call, with pauses between requests (Boio), then
// places, alerts, reminders and AI summaries: allow five minutes (Vercel Pro).
// The scheduled job waits as long for the answer (supabase/README.md).
export const config = { maxDuration: 300 };

function authorized(header: string | null, secret: string): boolean {
	const expected = Buffer.from(`Bearer ${secret}`);
	const given = Buffer.from(header ?? '');
	return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Places and travel times end by here, leaving time for alerts and reminders. */
const PLACES_UNTIL_MS = 180_000;
/** AI summaries end by here, inside the function's 300 seconds. */
const SUMMARIES_UNTIL_MS = 285_000;

export const POST: RequestHandler = async ({ request, url }) => {
	const startedAt = Date.now();
	if (!FETCH_SECRET || FETCH_SECRET.length < 32) {
		error(503, 'Fetching is not set up (FETCH_SECRET is missing or shorter than 32 characters).');
	}
	if (!authorized(request.headers.get('authorization'), FETCH_SECRET)) {
		error(401, 'Unauthorized');
	}

	const admin = createAdminClient();
	const results = await fetchListings(admin);
	const failed = results.filter((result) => result.error);
	const places = await runPlaces(admin, { deadline: startedAt + PLACES_UNTIL_MS });
	const alerts = await runAlerts(admin, url.origin);
	const reminders = await runReminders(admin, url.origin);
	const queueReminders = await runQueueReminders(admin, url.origin);
	const vacancyPages = await runVacancyPageNotices(admin, url.origin);
	await pruneNotifications(admin);
	const summaries = await runSummaries(admin, startedAt + SUMMARIES_UNTIL_MS);

	return json(
		{ results, alerts, reminders, queueReminders, vacancyPages, places, summaries },
		{ status: results.length > 0 && failed.length === results.length ? 502 : 200 }
	);
};
