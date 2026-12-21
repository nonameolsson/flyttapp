import { describe, expect, it } from 'vitest';
import { householdKeys, sourceHealth, sourceKeys, type HealthRun } from './health.ts';

const SIMRISHAMN = {
	name: 'Simrishamn',
	qasaArea: 'se/simrishamn',
	landlords: ['simrishamns_bostader', 'exempel_hyresvard']
};

const run = (run: Partial<HealthRun> & Pick<HealthRun, 'source'>): HealthRun => ({
	finished_at: '2026-12-19T10:00:00Z',
	errors: null,
	keys: null,
	failed_keys: null,
	...run
});

describe('sourceKeys', () => {
	it('uses each adapter, and a landlord id for a vacancy page', () => {
		expect(sourceKeys('qasa', [SIMRISHAMN])).toEqual(['se/simrishamn']);
		expect(sourceKeys('boio', [SIMRISHAMN])).toEqual(['simrishamn']);
		expect(sourceKeys('simrishamns_bostader', [SIMRISHAMN])).toEqual(['simrishamns_bostader']);
		expect(sourceKeys('exempel_hyresvard', [SIMRISHAMN])).toEqual(['exempel_hyresvard']);
		expect(sourceKeys('mkb_fastighets_ab', [SIMRISHAMN])).toEqual([]);
	});

	it('lists every key once for the query', () => {
		expect(householdKeys([SIMRISHAMN, SIMRISHAMN]).sort()).toEqual([
			'exempel_hyresvard',
			'se/simrishamn',
			'simrishamn',
			'simrishamns_bostader'
		]);
	});
});

describe('sourceHealth', () => {
	it("ignores a failure at another household's key", () => {
		const health = sourceHealth(
			[
				run({
					source: 'qasa',
					errors: 'se/ystad: HTTP 500',
					keys: ['se/simrishamn', 'se/ystad'],
					failed_keys: ['se/ystad'],
					finished_at: '2026-12-19T11:00:00Z'
				})
			],
			[SIMRISHAMN]
		);
		expect(health).toEqual({ failingSources: [], lastFetchedAt: '2026-12-19T11:00:00Z' });
	});

	it("reports a failure at the household's own key, or of the whole run", () => {
		const health = sourceHealth(
			[
				run({
					source: 'qasa',
					errors: 'HTTP 500',
					keys: ['se/simrishamn'],
					failed_keys: ['se/simrishamn']
				}),
				run({ source: 'boio', errors: 'Saving failed', keys: ['simrishamn', 'ystad'] })
			],
			[SIMRISHAMN]
		);
		expect(health.failingSources).toEqual(['qasa', 'boio']);
	});

	it("skips runs that did not fetch the household's keys", () => {
		const health = sourceHealth(
			[
				// Another household's run, then older runs: one without keys from
				// before they were recorded, and this household's own.
				run({
					source: 'qasa',
					errors: 'HTTP 500',
					keys: ['se/ystad'],
					finished_at: '2026-12-19T12:00:00Z'
				}),
				run({ source: 'qasa', errors: 'HTTP 500', finished_at: '2026-12-19T11:00:00Z' }),
				run({ source: 'qasa', keys: ['se/simrishamn'], finished_at: '2026-12-19T10:00:00Z' }),
				run({ source: 'qasa', errors: 'old', keys: ['se/simrishamn'] })
			],
			[SIMRISHAMN]
		);
		expect(health).toEqual({ failingSources: [], lastFetchedAt: '2026-12-19T10:00:00Z' });
	});

	it('clears a failure once the source is paused, without counting it as a fetch', () => {
		const health = sourceHealth(
			[
				run({
					source: 'boio',
					keys: ['simrishamn'],
					skipped: 'paused',
					finished_at: '2026-12-19T12:00:00Z'
				}),
				run({ source: 'boio', errors: 'HTTP 500', keys: ['simrishamn'] }),
				run({ source: 'qasa', keys: ['se/simrishamn'], finished_at: '2026-12-19T11:00:00Z' })
			],
			[SIMRISHAMN]
		);
		expect(health).toEqual({ failingSources: [], lastFetchedAt: '2026-12-19T11:00:00Z' });
	});

	it('has nothing to report without areas', () => {
		expect(sourceHealth([run({ source: 'qasa', keys: ['se/simrishamn'] })], [])).toEqual({
			failingSources: [],
			lastFetchedAt: null
		});
	});
});
