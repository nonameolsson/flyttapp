import type { SupabaseClient } from '@supabase/supabase-js';
import { RESROBOT_API_KEY } from '$app/env/private';
import type { AreaCenter } from '#lib/area.ts';
import {
	isNoTrip,
	NO_TRIP,
	readTrips,
	RESROBOT_TRIP_URL,
	shortWalk,
	transitDates,
	tripParams,
	type TransitTime,
	type TripAnswer
} from '#lib/transit.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { API_MONTHLY_QUOTA } from '#lib/usage.ts';
import { recordApiUsage } from './api-usage.ts';
import { USER_AGENT } from './sources/types.ts';

/**
 * Bus and train travel times from ResRobot (spec 7.8, issue #197), saved in
 * `commute_time` as the mode `transit`. Only coordinates and a time go to
 * ResRobot, nothing about the household. Kept apart from OpenRouteService
 * (places.ts): one call covers one home and one place, so the number of calls
 * is what is limited.
 */

type Admin = SupabaseClient<Database>;
type Fetch = typeof fetch;

/** Most calls in one hourly run; the key allows 45 a minute. */
export const HOURLY_CALLS = 40;
/** Most calls when a listing's own page lacks times. */
export const LISTING_CALLS = 6;
/** The hourly run leaves this share of the month's quota to the pages. */
const HOURLY_SHARE = 0.9;
/** After this many failures in a row ResRobot is taken to be down. */
const MAX_FAILURES_IN_ROW = 5;

/** Whether bus and train times are set up (RESROBOT_API_KEY). */
export function transitEnabled(): boolean {
	return Boolean(RESROBOT_API_KEY);
}

/** Whether this month's calls are used up; false when that can't be read. */
export async function transitQuotaUsedUp(admin: Admin): Promise<boolean> {
	const { data, error } = await admin.rpc('api_usage_this_month', { p_service: 'resrobot_trip' });
	if (error) console.error('Counting bus time calls failed', error.message);
	return !error && (data ?? 0) >= API_MONTHLY_QUOTA.resrobot_trip;
}

export type TransitResult = {
	calls: number;
	saved: number;
	/** Home and place pairs still missing when the run stopped, of those looked at. */
	left: number;
	error?: string;
};

/** `stop` ends the run: the key, the quota or the timetable is the problem, not the pair. */
class ResRobotError extends Error {
	constructor(
		message: string,
		readonly code: string | undefined,
		readonly stop: boolean
	) {
		super(message);
	}
}

const STOP_CODES = ['API_AUTH', 'API_QUOTA', 'API_TOO_MANY_REQUESTS', 'SVC_DATATIME_PERIOD'];

async function requestTrips(
	params: URLSearchParams,
	fetcher: Fetch,
	deadline?: number
): Promise<TripAnswer> {
	const left = deadline === undefined ? Infinity : deadline - Date.now();
	params.set('accessId', RESROBOT_API_KEY!);
	const response = await fetcher(`${RESROBOT_TRIP_URL}?${params}`, {
		headers: { accept: 'application/json', 'user-agent': USER_AGENT },
		signal: AbortSignal.timeout(Math.max(1_000, Math.min(10_000, left)))
	});
	const answer = (await response.json().catch(() => null)) as TripAnswer | null;
	const code = answer?.errorCode;
	if (isNoTrip(code)) return {};
	if (!response.ok || code || !answer) {
		// The key is in the address, so only the status and the code are kept.
		const reason = code === 'API_QUOTA' ? 'API_QUOTA quota exceeded' : (code ?? '');
		throw new ResRobotError(
			`ResRobot answered HTTP ${response.status} ${reason}`.trim(),
			code,
			[401, 403, 429].includes(response.status) || STOP_CODES.includes(code ?? '')
		);
	}
	return answer;
}

type TransitOptions = {
	/** One listing, for its own page; otherwise the hourly run's newest first. */
	listingId?: string;
	maxCalls?: number;
	deadline?: number;
	fetcher?: Fetch;
	now?: Date;
};

/**
 * Looks up the bus and train times that are missing or old, newest homes
 * first, within `maxCalls`, the month's quota and `deadline`. "No trip" is
 * saved like any answer. Homes at the same spot share a call. What is left
 * is done next time.
 */
export async function computeTransitTimes(
	admin: Admin,
	options: TransitOptions = {}
): Promise<TransitResult> {
	const result: TransitResult = { calls: 0, saved: 0, left: 0 };
	if (!RESROBOT_API_KEY) return result;
	try {
		return await computeMissing(admin, options, result);
	} finally {
		await recordApiUsage(admin, 'resrobot_trip', result.calls);
	}
}

async function computeMissing(
	admin: Admin,
	options: TransitOptions,
	result: TransitResult
): Promise<TransitResult> {
	const { listingId, deadline, fetcher = fetch, now = new Date() } = options;
	const { data: pending, error } = await admin.rpc('pending_transit_times', {
		p_listing: listingId ?? null
	});
	if (error) throw new Error(`Loading pending bus times failed: ${error.message}`);
	if (!pending || pending.length === 0) return result;
	result.left = pending.length;

	const { data: used, error: usedError } = await admin.rpc('api_usage_this_month', {
		p_service: 'resrobot_trip'
	});
	if (usedError) throw new Error(`Counting bus time calls failed: ${usedError.message}`);
	const quota = API_MONTHLY_QUOTA.resrobot_trip * (listingId ? 1 : HOURLY_SHARE);
	const maxCalls = Math.min(
		options.maxCalls ?? (listingId ? LISTING_CALLS : HOURLY_CALLS),
		Math.floor(quota - (used ?? 0))
	);

	const dates = transitDates(now);
	/** Enough calls and time for one more request. */
	const canCall = () =>
		result.calls < maxCalls && (deadline === undefined || deadline - Date.now() > 2_000);

	/** One pair's time, or null when the calls or the time ran out first. */
	async function lookUp(
		from: AreaCenter,
		to: AreaCenter,
		arriveBy: string
	): Promise<TransitTime | null> {
		const near = shortWalk(from, to);
		if (near) return near;
		while (dates.length > 0) {
			const date = dates[0];
			if (!canCall()) return null;
			result.calls += 1;
			try {
				const answer = await requestTrips(tripParams(from, to, date, arriveBy), fetcher, deadline);
				const found = readTrips(answer, date, arriveBy);
				if (found) return found;
				// Only trips that arrive too late: ask once for the ones before them.
				if (!answer.Trip?.length || !answer.scrB) return NO_TRIP;
				if (!canCall()) return null;
				result.calls += 1;
				const earlier = await requestTrips(
					tripParams(from, to, date, arriveBy, answer.scrB),
					fetcher,
					deadline
				);
				return readTrips(earlier, date, arriveBy) ?? NO_TRIP;
			} catch (err) {
				// The day is after the timetable ends: the next best day, for this and the rest.
				if (!(err instanceof ResRobotError && err.code === 'SVC_DATATIME_PERIOD')) throw err;
				if (dates.length === 1) throw err;
				dates.shift();
			}
		}
		return null;
	}

	// Homes in the same building share the answer.
	const groups = new Map<string, typeof pending>();
	for (const row of pending) {
		const key = `${row.place_id}|${row.from_lat.toFixed(4)}|${row.from_lng.toFixed(4)}`;
		groups.set(key, [...(groups.get(key) ?? []), row]);
	}

	let failures = 0;
	for (const rows of groups.values()) {
		const [pair] = rows;
		let time: TransitTime | null;
		try {
			time = await lookUp(
				{ lat: pair.from_lat, lng: pair.from_lng },
				{ lat: pair.to_lat, lng: pair.to_lng },
				pair.arrive_by
			);
			failures = 0;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			console.error('Bus and train times failed', message);
			failures += 1;
			const stop = err instanceof ResRobotError && err.stop;
			// One pair ResRobot cannot answer is left for later; the others go on.
			if (!stop && failures < MAX_FAILURES_IN_ROW) continue;
			result.error = message;
			return result;
		}
		if (!time) return result;
		const { error: saveError } = await admin.from('commute_time').upsert(
			rows.map((row) => ({
				listing_id: row.listing_id,
				place_id: row.place_id,
				mode: 'transit' as const,
				...time,
				distance_m: null,
				computed_at: now.toISOString()
			})),
			{ onConflict: 'listing_id,place_id,mode' }
		);
		if (saveError) {
			result.error = `Saving bus times failed: ${saveError.message}`;
			console.error(result.error);
			return result;
		}
		result.saved += rows.length;
		result.left -= rows.length;
	}
	return result;
}
