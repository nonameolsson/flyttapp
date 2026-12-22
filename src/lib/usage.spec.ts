import { describe, expect, it } from 'vitest';
import { aiCallsPerRun, apiQuotas, isoWeek, quotaUse } from './usage.ts';

describe('quotaUse', () => {
	it('warns from 80 % of the limit', () => {
		expect(quotaUse(399, 500).near).toBe(false);
		expect(quotaUse(400, 500).near).toBe(true);
		expect(quotaUse(0, 0).near).toBe(false);
	});
});

describe('apiQuotas', () => {
	const now = new Date('2026-12-21T12:00:00Z');

	it("sets today's and this month's calls against each service's quota", () => {
		const quotas = apiQuotas(
			{
				api: [
					{ service: 'ors_matrix', day: '2026-12-21', calls: 420 },
					{ service: 'ors_matrix', day: '2026-12-20', calls: 450 },
					{ service: 'ors_geocode', day: '2026-12-19', calls: 3 },
					{ service: 'resrobot_trip', day: '2026-12-19', calls: 90 }
				],
				api_month: [{ service: 'resrobot_trip', calls: 8000 }]
			},
			now
		);
		expect(quotas).toEqual([
			{
				service: 'ors_matrix',
				period: 'day',
				use: { used: 420, limit: 500, near: true },
				peak: 450
			},
			{
				service: 'ors_geocode',
				period: 'day',
				use: { used: 0, limit: 1000, near: false },
				peak: 3
			},
			{
				service: 'resrobot_trip',
				period: 'month',
				use: { used: 8000, limit: 10_000, near: true },
				peak: 90
			}
		]);
	});

	it('counts by the UTC day', () => {
		const lateEvening = new Date('2026-12-21T23:30:00Z');
		const [matrix] = apiQuotas(
			{ api: [{ service: 'ors_matrix', day: '2026-12-21', calls: 5 }] },
			lateEvening
		);
		expect(matrix.use.used).toBe(5);
	});
});

describe('aiCallsPerRun', () => {
	it('gives the latest run against its cap and the busiest run', () => {
		expect(
			aiCallsPerRun([
				{ stage: 'summaries', counts: { made: 3, calls: 3, cap: 40 } },
				{ stage: 'alerts', counts: { sent: 2 } },
				{ stage: 'summaries', counts: { made: 40, calls: 40, cap: 40 } },
				// Before runs counted their calls.
				{ stage: 'summaries', counts: { made: 1 } }
			])
		).toEqual({ last: { used: 3, limit: 40, near: false }, peak: 40, runs: 2 });
	});

	it('is null before a run has counted its calls', () => {
		expect(aiCallsPerRun([{ stage: 'summaries', counts: { 'skipped.no_key': 1 } }])).toBeNull();
	});
});

describe('isoWeek', () => {
	it('numbers weeks the ISO way', () => {
		expect(isoWeek('2026-12-21')).toBe(52);
		expect(isoWeek('2026-12-28')).toBe(53);
		expect(isoWeek('2027-01-04')).toBe(1);
		expect(isoWeek('2026-01-01')).toBe(1);
	});
});
