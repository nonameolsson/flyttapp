import { describe, expect, it } from 'vitest';
import {
	attentionCount,
	attentionItems,
	isStaleRun,
	onlyTodos,
	type AttentionInput
} from './admin-attention.ts';

const now = new Date('2026-12-21T12:00:00Z');

const fine: AttentionInput = {
	health: { env: 0, migrations: 0, cron: false, http: false },
	lastRunAt: '2026-12-21T11:07:00Z',
	failingSources: 0,
	failingStages: 0,
	alertsFailed: false,
	quotas: [{ use: { used: 10, limit: 500, near: false } }],
	pendingSuggestions: 0,
	householdsWithoutAreas: 0
};

const kinds = (input: Partial<AttentionInput>) =>
	attentionItems({ ...fine, ...input }, now).map((item) => item.kind);

describe('isStaleRun', () => {
	it('allows one missed hour, and a fresh install', () => {
		expect(isStaleRun('2026-12-21T10:07:00Z', now)).toBe(false);
		expect(isStaleRun('2026-12-21T09:07:00Z', now)).toBe(true);
		expect(isStaleRun(null, now)).toBe(false);
	});
});

describe('attentionItems', () => {
	it('is empty when nothing is wrong', () => {
		expect(kinds({})).toEqual([]);
	});

	it('puts the most serious first, and routine work last', () => {
		const items = attentionItems(
			{
				...fine,
				health: { env: 1, migrations: 2, cron: false, http: true },
				failingSources: 1,
				failingStages: 1,
				alertsFailed: true,
				quotas: [{ use: { used: 450, limit: 500, near: true } }],
				pendingSuggestions: 3,
				householdsWithoutAreas: 1
			},
			now
		);
		expect(items.map((item) => item.kind)).toEqual([
			'http',
			'sources',
			'stages',
			'alerts',
			'env',
			'migrations',
			'quota',
			'suggestions',
			'no_areas'
		]);
		expect(items.filter((item) => item.level === 'todo').map((item) => item.kind)).toEqual([
			'suggestions',
			'no_areas'
		]);
	});

	it('says that the run has stopped only when nothing else explains it', () => {
		const lastRunAt = '2026-12-21T08:07:00Z';
		expect(kinds({ lastRunAt })).toEqual(['stale']);
		expect(kinds({ lastRunAt, health: { ...fine.health, cron: true } })).toEqual(['cron']);
		expect(kinds({ lastRunAt, health: { ...fine.health, http: true } })).toEqual(['http']);
	});

	it('does not invent work from what could not be read', () => {
		expect(kinds({ pendingSuggestions: null, householdsWithoutAreas: null })).toEqual([]);
	});
});

describe('attentionCount', () => {
	it('adds up what waits in a section', () => {
		const items = attentionItems({ ...fine, failingSources: 2, failingStages: 1 }, now);
		expect(attentionCount(items, '/(app)/admin/fetch')).toBe(3);
		expect(attentionCount(items, '/(app)/admin/health')).toBe(0);
	});

	it('counts the lines on the overview, which lists everything', () => {
		const items = attentionItems({ ...fine, failingSources: 2, pendingSuggestions: 3 }, now);
		expect(attentionCount(items, '/(app)/admin')).toBe(2);
	});
});

describe('onlyTodos', () => {
	it('tells ordinary work from something broken', () => {
		const items = attentionItems({ ...fine, failingSources: 1, pendingSuggestions: 1 }, now);
		expect(onlyTodos(items, '/(app)/admin/landlords')).toBe(true);
		expect(onlyTodos(items, '/(app)/admin/fetch')).toBe(false);
		expect(onlyTodos(items, '/(app)/admin')).toBe(false);
	});
});
