import { timingSafeEqual } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { FETCH_SECRET } from '$app/env/private';
import { createCallBudget } from '#lib/server/ai.ts';
import { JOB_RUN_RETENTION_DAYS, recordStage } from '#lib/server/job-runs.ts';
import { removeQueuedPhotoFiles } from '#lib/server/viewing-photos.ts';
import { runHomeChanges } from '#lib/server/home-changes.ts';
import { pruneNotifications } from '#lib/server/notifications.ts';
import { runStatusNotices } from '#lib/server/status-notices.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import {
	fetchListings,
	runAlerts,
	runConditions,
	runDigests,
	runForecasts,
	runHelperAnswers,
	runMoveReminders,
	runPlaces,
	runPlanReadings,
	runQueueReminders,
	runReminders,
	runSummaries,
	runSurroundings,
	runVacancyPageNotices,
	runWarningSigns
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
 * can score them (spec 6), while the AI rates the condition of new listings
 * (issue #18) and looks for signs of a scam in them (issue #21). Then it sends push alerts for new listings (spec
 * 7.4); this also sends alerts held during quiet hours, so it runs even if
 * every source failed, and the daily digests that are due. Then it sends reminders for saved listings and booked
 * viewings (spec 7.7), tells what the sources changed about homes the members
 * follow (spec 7.4), and sends reminders for housing queues to renew (spec 7.14) and for moving plans
 * (spec 7.19), and
 * tells members when a followed landlord's vacancy page changed without a
 * new listing (issue #51), in an AI sentence when it can (issue #160), and
 * about the other member's status changes not sent when they were made (spec 7.4). All are kept as in-app notifications; old ones
 * are pruned here. Last, with the time left, it writes the AI summary of
 * new listings (issue #55), reads the floor plans of homes that matter to a member
 * whose household has furniture (spec 7.21) and looks up what is around their homes (spec 7.18).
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

/** Places, travel times and the AI's reading of new homes end by here, leaving time for alerts and reminders. */
const PLACES_UNTIL_MS = 180_000;
/** AI summaries and surroundings end by here, inside the function's 300 seconds. */
const LAST_STAGES_UNTIL_MS = 285_000;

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
	// Each stage after the fetch is recorded in job_run (issue #118).
	const runId = crypto.randomUUID();
	const stage = <T>(name: Parameters<typeof recordStage>[2], run: () => Promise<T>) =>
		recordStage(admin, runId, name, run);
	// One cap on AI calls for the whole run: condition ratings and warning signs,
	// vacancy page changes, then floor plans and summaries.
	const aiBudget = createCallBudget();
	// Travel times and condition feed the score, and an alert names a home's
	// warning signs, so all come before the alerts; nothing waits for another.
	const [places, conditions, warningSigns, forecasts] = await Promise.all([
		stage('places', () => runPlaces(admin, { deadline: startedAt + PLACES_UNTIL_MS })),
		stage('conditions', () => runConditions(admin, startedAt + PLACES_UNTIL_MS, aiBudget)),
		stage('warning_signs', () => runWarningSigns(admin, startedAt + PLACES_UNTIL_MS, aiBudget)),
		// Before the notice about the weather of a move.
		stage('forecasts', () => runForecasts(admin, startedAt + PLACES_UNTIL_MS))
	]);
	const alerts = await stage('alerts', () => runAlerts(admin, url.origin));
	const digests = await stage('digests', () => runDigests(admin, url.origin));
	const reminders = await stage('reminders', () => runReminders(admin, url.origin));
	// What the fetch changed about homes the members follow (spec 7.4).
	const listingChanges = await stage('listing_changes', () => runHomeChanges(admin, url.origin));
	const queueReminders = await stage('queue_reminders', () => runQueueReminders(admin, url.origin));
	const moveReminders = await stage('move_reminders', () => runMoveReminders(admin, url.origin));
	const helperAnswers = await stage('helper_answers', () => runHelperAnswers(admin, url.origin));
	const vacancyPages = await stage('vacancy_pages', () =>
		runVacancyPageNotices(admin, url.origin, aiBudget)
	);
	// Changes the other member made: held during quiet hours, or not delivered (spec 7.4).
	const statusNotices = await stage('status_notices', () => runStatusNotices(admin, url.origin));
	await stage('prune_notifications', async () => {
		const notifications = await pruneNotifications(admin);
		const { error, count } = await admin
			.from('job_run')
			.delete({ count: 'exact' })
			.lt('started_at', new Date(Date.now() - JOB_RUN_RETENTION_DAYS * 86_400_000).toISOString());
		if (error) console.error('Pruning job runs failed', error.message);
		return { ...notifications, jobRuns: count ?? 0 };
	});
	// The files of removed photos: a deleted listing or household queues them.
	const viewingPhotos = await stage('viewing_photos', () => removeQueuedPhotoFiles(admin));
	// Different services, and nothing waits for either: side by side.
	const [planReadings, summaries, surroundings] = await Promise.all([
		// First, so that a run full of summaries still reads a few plans.
		stage('plan_readings', () =>
			runPlanReadings(admin, startedAt + LAST_STAGES_UNTIL_MS, aiBudget)
		),
		stage('summaries', () => runSummaries(admin, startedAt + LAST_STAGES_UNTIL_MS, aiBudget)),
		stage('surroundings', () => runSurroundings(admin, startedAt + LAST_STAGES_UNTIL_MS))
	]);

	return json(
		{
			results,
			alerts,
			digests,
			reminders,
			listingChanges,
			queueReminders,
			moveReminders,
			helperAnswers,
			vacancyPages,
			statusNotices,
			places,
			conditions,
			warningSigns,
			forecasts,
			viewingPhotos,
			planReadings,
			summaries,
			surroundings
		},
		{ status: results.length > 0 && failed.length === results.length ? 502 : 200 }
	);
};
