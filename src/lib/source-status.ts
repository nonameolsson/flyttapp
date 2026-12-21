// How each listing source is doing, for Admin > Hämtning and the admin
// overview's warning: what a failed run's error means in plain words, and
// whether a source is working, failing, paused or no longer fetched.

import type { SourceStatusRow } from '#lib/supabase/database.types.ts';

/** What kind of failure a run's error text describes; each has its own explanation and fix. */
export type FetchErrorKind =
	| 'unknown_source'
	| 'saving'
	| 'database_read'
	| 'blocked'
	| 'moved'
	| 'site_down'
	| 'layout'
	| 'network'
	| 'other';

/** Checked in order; the first match wins. */
const PATTERNS: [FetchErrorKind, RegExp][] = [
	// ingest_listings() knows no source by that name: no landlord row with that id.
	['unknown_source', /\bunknown_source\b/],
	['saving', /^Saving failed\b/],
	['database_read', /^Loading [\w ]+ failed\b/],
	['blocked', /\bHTTP (401|403)\b/],
	['moved', /\bHTTP (404|410)\b/],
	['site_down', /\bHTTP 5\d\d\b/],
	[
		'layout',
		/layout changed|unexpected response|no vacanc|no facts found|Unexpected token|is not valid JSON/i
	],
	[
		'network',
		/fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|timed? ?out|aborted|socket hang up|certificate/i
	]
];

/** What kind of failure an error text from `scrape_run.errors` describes. */
export function fetchErrorKind(error: string): FetchErrorKind {
	return PATTERNS.find(([, pattern]) => pattern.test(error))?.[0] ?? 'other';
}

/**
 * How a source is doing now:
 * - `ok`: its latest run worked;
 * - `failing`: its latest run failed and some search area still uses it;
 * - `paused`: an admin paused it (issue #120);
 * - `unused`: no search area uses it, so no fetch asks it, whatever its last run said;
 * - `waiting`: an area uses it, but it has not run yet.
 */
export type SourceState = 'ok' | 'failing' | 'paused' | 'unused' | 'waiting';

export type SourceStatus = {
	source: string;
	state: SourceState;
	lastRunAt: string | null;
	lastOkAt: string | null;
	/** Failed runs since it last worked (skipped runs not counted). */
	failuresInRow: number;
	failingSince: string | null;
	/** The latest run's error, also for a source no longer used. */
	error: string | null;
	kind: FetchErrorKind | null;
};

const ORDER: Record<SourceState, number> = { failing: 0, waiting: 1, ok: 2, paused: 3, unused: 4 };

/**
 * One status per source: every source a fetch can run, and any other source
 * that is paused. Failing sources come first. `inUse` holds the sources some
 * search area uses now; a failure of a source outside it no longer needs
 * anyone, so the warning clears as soon as no area uses it.
 */
export function sourceStatuses(
	known: string[],
	rows: SourceStatusRow[],
	paused: Set<string>,
	inUse: Set<string>
): SourceStatus[] {
	const bySource = new Map(rows.map((row) => [row.source, row]));
	const names = [...new Set([...known, ...paused])];
	return names
		.map((source): SourceStatus => {
			const row = bySource.get(source);
			const error = row?.last_error ?? null;
			const state: SourceState = paused.has(source)
				? 'paused'
				: !inUse.has(source)
					? 'unused'
					: !row
						? 'waiting'
						: error
							? 'failing'
							: 'ok';
			return {
				source,
				state,
				lastRunAt: row?.last_run_at ?? null,
				lastOkAt: row?.last_ok_at ?? null,
				failuresInRow: row?.failures_in_row ?? 0,
				failingSince: row?.failing_since ?? null,
				error,
				kind: error ? fetchErrorKind(error) : null
			};
		})
		.sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}
