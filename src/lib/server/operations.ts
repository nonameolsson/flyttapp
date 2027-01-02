import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import { aiEnabled, aiSwitchedOn, createCallBudget, shareOfBudget, type CallBudget } from './ai.ts';
import { sendAlerts, type AlertRunResult } from './alerts.ts';
import { sendDigests, type DigestRunResult } from './digests.ts';
import { refreshForecasts, type ForecastRunResult } from './forecasts.ts';
import { sendHelperAnswers, type HelperAnswersRunResult } from './helper-answers.ts';
import { runListingConditions, type ConditionRunResult } from './listing-condition.ts';
import { runListingSummaries, type SummaryRunResult } from './listing-summary.ts';
import { fillPlanRatios, readPlansAhead, type PlansAheadResult } from './plan-ahead.ts';
import { sendMoveReminders, type MoveReminderRunResult } from './move-reminders.ts';
import { computeTravelTimes, refreshDefaultPlaces } from './places.ts';
import { findHomePositions, type HomePositionsResult } from './home-positions.ts';
import { refreshSurroundings, type SurroundingsRunResult } from './surroundings.ts';
import { computeTransitTimes, type TransitResult } from './transit.ts';
import { vapidDetails, webPushSender } from './push.ts';
import { sendQueueReminders, type QueueReminderRunResult } from './queue-reminders.ts';
import { sendReminders, type ReminderRunResult } from './reminders.ts';
import {
	describeVacancyPageChanges,
	recordVacancyPages,
	sendVacancyPageNotices,
	type DescribeResult,
	type VacancyPageRunResult
} from './vacancy-pages.ts';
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
	// Vacancy pages whose text changed without a new listing (issue #51).
	await recordVacancyPages(admin, adapters, results);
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

export type DigestsOutcome = DigestRunResult | { error: string };

/**
 * Sends the daily digests that are due (spec 7.4, issue #54). Without VAPID
 * keys nothing is pushed, but digests are still kept in the in-app list.
 */
export async function runDigests(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<DigestsOutcome> {
	const vapid = vapidDetails(origin);
	try {
		return await sendDigests(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending digests failed', message);
		return { error: message.slice(0, 1000) };
	}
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

export type QueueRemindersOutcome = QueueReminderRunResult | { error: string };

/**
 * Sends the due renewal reminders for housing queues (spec 7.14). Without
 * VAPID keys nothing is pushed, but reminders are still kept in the in-app
 * list.
 */
export async function runQueueReminders(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<QueueRemindersOutcome> {
	const vapid = vapidDetails(origin);
	try {
		return await sendQueueReminders(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending queue reminders failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type MoveRemindersOutcome = MoveReminderRunResult | { error: string };

/**
 * Sends the due reminders for moving plans (spec 7.19). Without VAPID keys
 * nothing is pushed, but reminders are still kept in the in-app list.
 */
export async function runMoveReminders(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<MoveRemindersOutcome> {
	const vapid = vapidDetails(origin);
	try {
		return await sendMoveReminders(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending move reminders failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type HelperAnswersOutcome = HelperAnswersRunResult | { error: string };

/**
 * Tells members what friends have answered about the move, and deletes the names
 * of those whose move is over (spec 7.19). Without VAPID keys nothing is pushed.
 */
export async function runHelperAnswers(
	admin: SupabaseClient<Database>,
	origin: string
): Promise<HelperAnswersOutcome> {
	const vapid = vapidDetails(origin);
	try {
		return await sendHelperAnswers(admin, vapid ? webPushSender(vapid) : null);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error("Sending helpers' answers failed", message);
		return { error: message.slice(0, 1000) };
	}
}

export type VacancyPagesOutcome =
	| (VacancyPageRunResult & {
			/** AI sentences about the changes (issue #160); absent when AI is off. */
			descriptions?: DescribeResult;
	  })
	| { error: string };

/**
 * Tells members about changes on followed landlords' vacancy pages that
 * brought no new listing (issue #51). First, with AI on and `budget` left,
 * the changes are described in a sentence (issue #160); a failure there
 * never stops the notices. Without VAPID keys nothing is pushed, but the
 * notices are still kept in the in-app list.
 */
export async function runVacancyPageNotices(
	admin: SupabaseClient<Database>,
	origin: string,
	budget: CallBudget = createCallBudget()
): Promise<VacancyPagesOutcome> {
	let descriptions: DescribeResult | undefined;
	if (aiEnabled() && (await aiSwitchedOn(admin))) {
		try {
			descriptions = await describeVacancyPageChanges(admin, { budget });
		} catch (err) {
			console.error('Describing vacancy page changes failed', err);
		}
	}
	const vapid = vapidDetails(origin);
	try {
		const sent = await sendVacancyPageNotices(admin, vapid ? webPushSender(vapid) : null);
		return descriptions ? { ...sent, descriptions } : sent;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Sending vacancy page notices failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type PlacesOutcome = {
	/** Homes without a position looked up from their address (hourly run). */
	positions: HomePositionsResult | { error: string };
	defaultPlaces: { areas: number; places: number; errors: number } | { error: string };
	travelTimes:
		{ requests: number; saved: number; left: number; error?: string } | { error: string };
	/** Bus and train times (ResRobot). */
	transit: TransitResult | { error: string };
};

/**
 * Finds the position of homes that came without one (spec 5; the hourly run
 * only, first so that the rest sees it), looks up default places for new or
 * moved search areas and computes the travel times that are missing (spec
 * 7.8): for every household in the hourly run, or for one after its areas
 * changed. Ends by `deadline`
 * (milliseconds since the epoch), cutting requests short, so the run that
 * calls it ends in time; what is left is done next time. Bus and train times
 * are only for the hourly run and a listing's own page: they take one call
 * per home and place, too slow to wait for when an area or place changes.
 */
export async function runPlaces(
	admin: SupabaseClient<Database>,
	options: { householdId?: string; deadline?: number } = {}
): Promise<PlacesOutcome> {
	const outcome: PlacesOutcome = {
		positions: { lookups: 0, found: 0, notFound: 0, homes: 0 },
		defaultPlaces: { areas: 0, places: 0, errors: 0 },
		travelTimes: { requests: 0, saved: 0, left: 0 },
		transit: { calls: 0, saved: 0, left: 0 }
	};
	const late = () => options.deadline !== undefined && Date.now() > options.deadline;
	if (late()) return outcome;
	if (!options.householdId) {
		try {
			outcome.positions = await findHomePositions(admin, { deadline: options.deadline });
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			console.error('Home positions failed', message);
			outcome.positions = { error: message.slice(0, 1000) };
		}
	}
	if (late()) return outcome;
	try {
		const result = await refreshDefaultPlaces(admin, {
			householdId: options.householdId,
			deadline: options.deadline
		});
		outcome.defaultPlaces = { ...result, errors: result.errors.length };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Default places failed', message);
		outcome.defaultPlaces = { error: message.slice(0, 1000) };
	}
	if (late()) return outcome;
	try {
		outcome.travelTimes = await computeTravelTimes(admin, {
			householdId: options.householdId,
			deadline: options.deadline
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Travel times failed', message);
		outcome.travelTimes = { error: message.slice(0, 1000) };
	}
	if (late() || options.householdId) return outcome;
	try {
		outcome.transit = await computeTransitTimes(admin, { deadline: options.deadline });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Bus and train times failed', message);
		outcome.transit = { error: message.slice(0, 1000) };
	}
	return outcome;
}

export type ForecastsOutcome = ForecastRunResult | { error: string };

/** Asks SMHI for the weather where somebody moves within ten days (spec 7.19), by `deadline`. */
export async function runForecasts(
	admin: SupabaseClient<Database>,
	deadline: number
): Promise<ForecastsOutcome> {
	try {
		return await refreshForecasts(admin, { deadline });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Forecasts failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type SurroundingsOutcome = SurroundingsRunResult | { error: string };

/** Looks up what is around new listings' homes (spec 7.18), a few per run, by `deadline`. */
export async function runSurroundings(
	admin: SupabaseClient<Database>,
	deadline: number
): Promise<SurroundingsOutcome> {
	try {
		return await refreshSurroundings(admin, { deadline });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Surroundings failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type ConditionsOutcome =
	ConditionRunResult | { skipped: 'no_key' | 'switched_off' } | { error: string };

/**
 * Rates the condition of new or changed listings (issue #18), within its
 * share of the run's AI call cap and by `deadline` (ms since the epoch).
 * Without ANTHROPIC_API_KEY it does nothing.
 */
export async function runConditions(
	admin: SupabaseClient<Database>,
	deadline: number,
	budget: CallBudget
): Promise<ConditionsOutcome> {
	if (!aiEnabled()) return { skipped: 'no_key' };
	if (!(await aiSwitchedOn(admin))) return { skipped: 'switched_off' };
	try {
		return await runListingConditions(admin, { budget, deadline });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Condition ratings failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type SummariesOutcome =
	SummaryRunResult | { skipped: 'no_key' | 'switched_off' } | { error: string };

/** The most calls spent on new homes before the alerts, of the run's cap. */
export const WARNING_SIGN_CALLS = 10;

/**
 * Looks for signs of a scam (issue #21, spec 7.9) on new homes that are
 * checked for them, before the alerts are sent, so an alert can name them.
 * The same call writes their summaries; `runSummaries()` does the rest.
 */
export async function runWarningSigns(
	admin: SupabaseClient<Database>,
	deadline: number,
	budget: CallBudget
): Promise<SummariesOutcome> {
	if (!aiEnabled()) return { skipped: 'no_key' };
	if (!(await aiSwitchedOn(admin))) return { skipped: 'switched_off' };
	try {
		return await runListingSummaries(admin, {
			budget: shareOfBudget(budget, WARNING_SIGN_CALLS),
			deadline,
			newToCheck: true
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Looking for warning signs failed', message);
		return { error: message.slice(0, 1000) };
	}
}

/**
 * Makes the AI summaries of new or changed listings (issue #55), within the
 * run's AI call cap and by `deadline` (ms since the epoch). Without
 * ANTHROPIC_API_KEY it does nothing. The hourly run passes the budget its
 * earlier stages drew on, so its `calls` count the whole run.
 */
export async function runSummaries(
	admin: SupabaseClient<Database>,
	deadline: number,
	budget: CallBudget = createCallBudget()
): Promise<SummariesOutcome> {
	if (!aiEnabled()) return { skipped: 'no_key' };
	if (!(await aiSwitchedOn(admin))) return { skipped: 'switched_off' };
	try {
		return await runListingSummaries(admin, { budget, deadline });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Listing summaries failed', message);
		return { error: message.slice(0, 1000) };
	}
}

export type PlanReadingsOutcome =
	| (PlansAheadResult & { ratios: number })
	| { ratios: number; skipped: 'no_key' | 'switched_off' }
	| { ratios: number; error: string };

/**
 * Reads the floor plans of new homes ahead (spec 7.21), so that the feed can say whether the
 * household's furniture seems to have room, within its share of the run's AI call cap and by
 * `deadline` (ms since the epoch). The shape of older drawings is looked up also without AI.
 */
export async function runPlanReadings(
	admin: SupabaseClient<Database>,
	deadline: number,
	budget: CallBudget
): Promise<PlanReadingsOutcome> {
	const shapes = fillPlanRatios(admin, deadline).catch((err) => {
		console.error('Looking up the shape of floor plans failed', err);
		return 0;
	});
	if (!aiEnabled()) return { ratios: await shapes, skipped: 'no_key' };
	if (!(await aiSwitchedOn(admin))) return { ratios: await shapes, skipped: 'switched_off' };
	try {
		return { ...(await readPlansAhead(admin, { budget, deadline })), ratios: await shapes };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error('Reading floor plans ahead failed', message);
		return { ratios: await shapes, error: message.slice(0, 1000) };
	}
}
