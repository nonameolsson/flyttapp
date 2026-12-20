import type { SupabaseClient } from '@supabase/supabase-js';
import { describeOutcome, type JobStage } from '#lib/job-runs.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * Runs one stage of the hourly run and records it in `job_run` (issue #118):
 * when it ran, its counts and its errors. A stage that throws is recorded as
 * failed and answers `{ error }`, so the stages after it still run. Logging
 * is a nicety: if the row cannot be written the outcome is still returned.
 */
export async function recordStage<T>(
	admin: SupabaseClient<Database>,
	runId: string,
	stage: JobStage,
	run: () => Promise<T>
): Promise<T | { error: string }> {
	const startedAt = new Date().toISOString();
	let outcome: T | { error: string };
	try {
		outcome = await run();
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error(`Hourly run: ${stage} failed`, message);
		outcome = { error: message.slice(0, 1000) };
	}
	const { counts, errors } = describeOutcome(outcome);
	const { error } = await admin.from('job_run').insert({
		run_id: runId,
		stage,
		started_at: startedAt,
		finished_at: new Date().toISOString(),
		counts,
		errors
	});
	// Before its migration is applied the table is missing.
	if (error) console.error(`Hourly run: logging ${stage} failed`, error.message);
	return outcome;
}

/** Job rows are kept this long. */
export const JOB_RUN_RETENTION_DAYS = 30;
