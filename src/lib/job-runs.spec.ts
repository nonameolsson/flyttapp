import { describe, expect, it } from 'vitest';
import {
	describeOutcome,
	failingStages,
	latestByStage,
	skippedReason,
	type JobRunRow
} from './job-runs.ts';

describe('describeOutcome', () => {
	it('keeps the numbers, one level deep', () => {
		expect(
			describeOutcome({
				defaultPlaces: { areas: 1, places: 4, errors: 0 },
				travelTimes: { requests: 2, saved: 30, left: 0 }
			})
		).toEqual({
			counts: {
				'defaultPlaces.areas': 1,
				'defaultPlaces.places': 4,
				'defaultPlaces.errors': 0,
				'travelTimes.requests': 2,
				'travelTimes.saved': 30,
				'travelTimes.left': 0
			},
			errors: null
		});
	});

	it('finds a top-level error and errors in parts', () => {
		expect(describeOutcome({ error: 'boom' })).toEqual({ counts: {}, errors: 'boom' });
		expect(
			describeOutcome({ defaultPlaces: { error: 'overpass down' }, travelTimes: { saved: 3 } })
		).toEqual({ counts: { 'travelTimes.saved': 3 }, errors: 'defaultPlaces: overpass down' });
	});

	it('ignores text, lists and deeper values', () => {
		expect(describeOutcome({ note: 'hello', list: [1, 2], a: { b: { c: 1 } }, sent: 2 })).toEqual({
			counts: { sent: 2 },
			errors: null
		});
		expect(describeOutcome(undefined)).toEqual({ counts: {}, errors: null });
	});

	it('keeps why a stage was skipped', () => {
		const outcome = describeOutcome({ skipped: 'switched_off' });
		expect(outcome).toEqual({ counts: { 'skipped.switched_off': 1 }, errors: null });
		expect(skippedReason(outcome)).toBe('switched_off');
		expect(skippedReason({ counts: { made: 3 } })).toBeNull();
		expect(describeOutcome({ skipped: 'Not a reason!' }).counts).toEqual({});
	});
});

function row(
	stage: JobRunRow['stage'],
	startedAt: string,
	errors: string | null = null
): JobRunRow {
	return {
		run_id: startedAt,
		stage,
		started_at: startedAt,
		finished_at: startedAt,
		counts: {},
		errors
	};
}

describe('latestByStage and failingStages', () => {
	const rows = [
		row('summaries', '2026-12-20T12:07:50Z', 'timeout'),
		row('alerts', '2026-12-20T12:07:20Z'),
		row('alerts', '2026-12-20T11:07:20Z', 'push failed'),
		row('places', '2026-12-20T12:07:10Z')
	];

	it('keeps the newest row per stage, in the run’s order', () => {
		expect(latestByStage(rows).map((r) => `${r.stage} ${r.started_at}`)).toEqual([
			'places 2026-12-20T12:07:10Z',
			'alerts 2026-12-20T12:07:20Z',
			'summaries 2026-12-20T12:07:50Z'
		]);
	});

	it('reports only stages whose latest run failed', () => {
		expect(failingStages(rows)).toEqual(['summaries']);
	});
});
