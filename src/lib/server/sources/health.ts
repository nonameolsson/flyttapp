import { ADAPTERS } from './index.ts';
import { landlordKey, type SourceArea } from './types.ts';
import type { FetchedSourceName } from '#lib/supabase/database.types.ts';

/** A fetch run as far as the feed's source health note cares (public.scrape_run). */
export type HealthRun = {
	source: string;
	finished_at: string | null;
	errors: string | null;
	keys: string[] | null;
	failed_keys: string[] | null;
	/** Why the run was skipped ('paused' or 'busy'); missing in older callers. */
	skipped?: string | null;
};

/**
 * The keys a source fetches for a household's areas. A source without an
 * adapter of its own is a landlord's vacancy page, keyed by the landlord's id.
 */
export function sourceKeys(source: string, areas: SourceArea[]): string[] {
	const keyFor =
		ADAPTERS.find((adapter) => adapter.name === source)?.keyFor ??
		landlordKey(source as FetchedSourceName);
	return [...new Set(areas.map(keyFor).filter((key) => key !== null))];
}

/** Every key any source fetches for a household's areas, to narrow the query. */
export function householdKeys(areas: SourceArea[]): string[] {
	const sources = new Set<string>([
		...ADAPTERS.map((adapter) => adapter.name),
		...areas.flatMap((area) => area.landlords)
	]);
	return [...new Set([...sources].flatMap((source) => sourceKeys(source, areas)))];
}

/**
 * The feed's source health from runs ordered newest first (spec 5, 7.10):
 * the latest run of each source that fetched one of this household's keys,
 * which sources failed for this household, and when listings were last
 * fetched. A run that failed at other households' keys only is not a
 * failure here; one that failed as a whole is. A skipped run (a paused or
 * busy source) clears an earlier failure but fetched nothing, so it does not
 * count as a fetch.
 */
export function sourceHealth(
	runs: HealthRun[],
	areas: SourceArea[]
): { failingSources: string[]; lastFetchedAt: string | null } {
	const latest = new Map<string, HealthRun>();
	for (const run of runs) {
		if (latest.has(run.source)) continue;
		const keys = sourceKeys(run.source, areas);
		if (run.keys?.some((key) => keys.includes(key))) latest.set(run.source, run);
	}

	const failingSources = [...latest.values()]
		.filter(
			(run) =>
				run.errors &&
				(run.failed_keys === null ||
					run.failed_keys.some((key) => sourceKeys(run.source, areas).includes(key)))
		)
		.map((run) => run.source);

	const lastFetchedAt =
		[...latest.values()]
			.filter((run) => !run.skipped)
			.map((run) => run.finished_at)
			.filter((at): at is string => at !== null)
			.sort()
			.at(-1) ?? null;

	return { failingSources, lastFetchedAt };
}
