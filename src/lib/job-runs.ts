// The stages of the hourly run after the fetch (issue #118), as the admin
// pages show them. Each stage leaves one `job_run` row per run, written by
// src/lib/server/job-runs.ts.

export const JOB_STAGES = [
	'places',
	'alerts',
	'reminders',
	'queue_reminders',
	'vacancy_pages',
	'prune_notifications',
	'summaries'
] as const;

export type JobStage = (typeof JOB_STAGES)[number];

export type JobRunRow = {
	run_id: string;
	stage: JobStage;
	started_at: string;
	finished_at: string;
	counts: Record<string, number>;
	errors: string | null;
};

/**
 * What a stage's outcome says for its row: the numbers in it (one level of
 * nesting flattened, e.g. `travelTimes.saved`) and its errors, top-level or
 * in a part (e.g. the places stage's travel times).
 */
export function describeOutcome(outcome: unknown): {
	counts: Record<string, number>;
	errors: string | null;
} {
	const counts: Record<string, number> = {};
	const errors: string[] = [];
	const walk = (value: unknown, prefix: string, depth: number) => {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return;
		for (const [key, inner] of Object.entries(value)) {
			const name = prefix ? `${prefix}.${key}` : key;
			if (typeof inner === 'number' && Number.isFinite(inner)) counts[name] = inner;
			else if (key === 'error' && typeof inner === 'string' && inner)
				errors.push(prefix ? `${prefix}: ${inner}` : inner);
			else if (depth < 1) walk(inner, name, depth + 1);
		}
	};
	walk(outcome, '', 0);
	return { counts, errors: errors.length > 0 ? errors.join('; ').slice(0, 2000) : null };
}

/** The newest row of each stage, in the stages' order, from rows ordered newest first. */
export function latestByStage(rows: JobRunRow[]): JobRunRow[] {
	const latest = new Map<JobStage, JobRunRow>();
	for (const row of rows) if (!latest.has(row.stage)) latest.set(row.stage, row);
	return JOB_STAGES.flatMap((stage) => latest.get(stage) ?? []);
}

/** The stages whose latest run failed. */
export function failingStages(rows: JobRunRow[]): JobStage[] {
	return latestByStage(rows)
		.filter((row) => row.errors)
		.map((row) => row.stage);
}
