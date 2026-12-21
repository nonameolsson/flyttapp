import { describe, expect, it } from 'vitest';
import type { SourceStatusRow } from '#lib/supabase/database.types.ts';
import { fetchErrorKind, sourceStatuses } from './source-status.ts';

describe('fetchErrorKind', () => {
	it.each([
		['Saving failed: unknown_source', 'unknown_source'],
		['Saving failed: invalid_listings', 'saving'],
		['Loading saved listings failed: timeout', 'database_read'],
		['Boio answered HTTP 403', 'blocked'],
		["Acme's vacancy page answered HTTP 404", 'moved'],
		['Qasa answered HTTP 503', 'site_down'],
		['HKM: no vacancies found on the page (layout changed?)', 'layout'],
		['Stångåstaden: no vacancy list in the answer (layout changed?)', 'layout'],
		['Simrishamns Bostäder: unexpected response', 'layout'],
		['fetch failed', 'network'],
		['The operation was aborted due to timeout', 'network'],
		['Qasa: Something odd', 'other']
	])('%s is %s', (error, kind) => {
		expect(fetchErrorKind(error)).toBe(kind);
	});

	it('reads a failure of several keys by the first that matches', () => {
		expect(fetchErrorKind('malmo: Boio answered HTTP 500; lund: fetch failed')).toBe('site_down');
	});
});

const row = (source: string, fields: Partial<SourceStatusRow> = {}): SourceStatusRow => ({
	source,
	last_run_at: '2026-12-21T12:07:00Z',
	last_error: null,
	last_ok_at: '2026-12-21T12:07:00Z',
	failures_in_row: 0,
	failing_since: null,
	...fields
});

describe('sourceStatuses', () => {
	const failed = row('stangastaden', {
		last_error: 'Saving failed: unknown_source',
		last_ok_at: null,
		failures_in_row: 3,
		failing_since: '2026-12-21T10:07:00Z'
	});

	it('marks a failing source in use as failing, first', () => {
		const statuses = sourceStatuses(
			['qasa', 'stangastaden'],
			[row('qasa'), failed],
			new Set(),
			new Set(['qasa', 'stangastaden'])
		);
		expect(statuses.map((s) => [s.source, s.state])).toEqual([
			['stangastaden', 'failing'],
			['qasa', 'ok']
		]);
		expect(statuses[0]).toMatchObject({ failuresInRow: 3, kind: 'unknown_source' });
	});

	it('clears a failure once no area uses the source, keeping its last error', () => {
		const [status] = sourceStatuses(['stangastaden'], [failed], new Set(), new Set());
		expect(status).toMatchObject({ state: 'unused', error: 'Saving failed: unknown_source' });
	});

	it('shows a paused source as paused, even one no fetch knows any more', () => {
		const statuses = sourceStatuses(['qasa'], [failed], new Set(['stangastaden']), new Set());
		expect(statuses.map((s) => [s.source, s.state])).toEqual([
			['stangastaden', 'paused'],
			['qasa', 'unused']
		]);
	});

	it('says a source in use without runs is waiting for its first', () => {
		const [status] = sourceStatuses(['hkm'], [], new Set(), new Set(['hkm']));
		expect(status).toMatchObject({ state: 'waiting', lastRunAt: null, kind: null });
	});
});
