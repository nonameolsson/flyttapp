// The admin overview's usage and quota numbers (issue #123). Counts come from
// admin_usage(); the AI calls per run from the summaries stage's job_run rows.

import type { JobRunRow } from '#lib/job-runs.ts';
import type { AdminUsage, ApiService } from '#lib/supabase/database.types.ts';

/**
 * OpenRouteService's free (Standard) plan: requests per day. HeiGIT's account
 * dashboard shows the current numbers; change them here if the plan changes.
 */
export const API_DAILY_QUOTA = {
	ors_matrix: 500,
	ors_geocode: 1000
} satisfies Partial<Record<ApiService, number>>;

/**
 * ResRobot's free (Bronze) key: calls per month. Trafiklab's pages say both
 * 10,000 and 25,000, so this is the lower one; the key's own page shows the
 * real limit. The server stops at it (src/lib/server/transit.ts).
 */
export const API_MONTHLY_QUOTA = {
	resrobot_trip: 10_000
} satisfies Partial<Record<ApiService, number>>;

/** At this share of a quota the overview warns. */
export const QUOTA_WARNING = 0.8;

export type QuotaUse = {
	used: number;
	limit: number;
	/** Whether `used` has reached QUOTA_WARNING of `limit`. */
	near: boolean;
};

export function quotaUse(used: number, limit: number): QuotaUse {
	return { used, limit, near: limit > 0 && used >= limit * QUOTA_WARNING };
}

/** The UTC day (yyyy-mm-dd) the API counts are kept by. */
export function utcDay(now: Date): string {
	return now.toISOString().slice(0, 10);
}

export type ApiQuota = {
	service: ApiService;
	/** Whether `use` counts today's calls or this month's (both UTC). */
	period: 'day' | 'month';
	use: QuotaUse;
	/** The most calls on one day of the last seven. */
	peak: number;
};

/** Each service's calls today or this month against its quota, and its busiest day of the week. */
export function apiQuotas(
	{ api, api_month }: Pick<AdminUsage, 'api'> & Partial<Pick<AdminUsage, 'api_month'>>,
	now: Date
): ApiQuota[] {
	const today = utcDay(now);
	const peak = (service: ApiService) =>
		Math.max(0, ...api.filter((row) => row.service === service).map((row) => row.calls));
	const daily = Object.entries(API_DAILY_QUOTA) as [keyof typeof API_DAILY_QUOTA, number][];
	const monthly = Object.entries(API_MONTHLY_QUOTA) as [keyof typeof API_MONTHLY_QUOTA, number][];
	return [
		...daily.map(([service, limit]) => ({
			service,
			period: 'day' as const,
			use: quotaUse(
				api.find((row) => row.service === service && row.day === today)?.calls ?? 0,
				limit
			),
			peak: peak(service)
		})),
		...monthly.map(([service, limit]) => ({
			service,
			period: 'month' as const,
			use: quotaUse(api_month?.find((row) => row.service === service)?.calls ?? 0, limit),
			peak: peak(service)
		}))
	];
}

/**
 * The AI calls of the latest summaries run against its cap, and the most any
 * run took, from summaries rows ordered newest first. Null before a run has
 * recorded its calls (older runs, or AI off).
 */
export function aiCallsPerRun(
	rows: Pick<JobRunRow, 'stage' | 'counts'>[]
): { last: QuotaUse; peak: number; runs: number } | null {
	const counted = rows.filter(
		(row) =>
			row.stage === 'summaries' &&
			typeof row.counts.calls === 'number' &&
			typeof row.counts.cap === 'number'
	);
	const latest = counted[0];
	if (!latest) return null;
	return {
		last: quotaUse(latest.counts.calls, latest.counts.cap),
		peak: Math.max(...counted.map((row) => row.counts.calls)),
		runs: counted.length
	};
}

/** The ISO week number of a yyyy-mm-dd date. */
export function isoWeek(day: string): number {
	const date = new Date(`${day}T00:00:00Z`);
	// The Thursday of the same week decides the week's year.
	date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
	const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
	firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
	return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
}
