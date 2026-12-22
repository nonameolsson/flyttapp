// What the admin pages ask someone to act on: one list, so that the
// overview's slips and the counts in the section menu always agree.

import type { HealthProblems } from '#lib/admin.ts';
import type { QuotaUse } from '#lib/usage.ts';

/** The hourly job should have run by now; one missed hour can be a late start. */
export const STALE_RUN_MS = 2 * 60 * 60 * 1000;

/**
 * Every kind, most serious first, with where it is handled. A `problem` is
 * something broken; a `todo` is ordinary work that waits.
 */
const KINDS = {
	cron: { level: 'problem', route: '/(app)/admin/health', hash: '#admin-cron' },
	http: { level: 'problem', route: '/(app)/admin/health', hash: '#admin-cron' },
	stale: { level: 'problem', route: '/(app)/admin/health', hash: '#admin-cron' },
	sources: { level: 'problem', route: '/(app)/admin/fetch', hash: '' },
	stages: { level: 'problem', route: '/(app)/admin/fetch', hash: '#admin-stages' },
	alerts: { level: 'problem', route: '/(app)/admin/alerts', hash: '' },
	env: { level: 'problem', route: '/(app)/admin/health', hash: '#admin-env' },
	migrations: { level: 'problem', route: '/(app)/admin/health', hash: '#admin-migrations' },
	quota: { level: 'problem', route: '/(app)/admin', hash: '#admin-usage' },
	suggestions: { level: 'todo', route: '/(app)/admin/landlords', hash: '' },
	no_areas: { level: 'todo', route: '/(app)/admin/households', hash: '' }
} as const;

export type AttentionKind = keyof typeof KINDS;

export type AttentionItem = {
	kind: AttentionKind;
	level: 'problem' | 'todo';
	/** The admin section where it is handled, and the part of it. */
	route: (typeof KINDS)[AttentionKind]['route'];
	hash: string;
	/** How many things it covers, for the section menu. */
	count: number;
};

/** What the checks found. Null or false where a check could not be read. */
export type AttentionInput = {
	health: HealthProblems;
	/** When the hourly run last did anything (ISO); null if it never has. */
	lastRunAt: string | null;
	failingSources: number;
	failingStages: number;
	alertsFailed: boolean;
	quotas: { use: QuotaUse }[];
	pendingSuggestions: number | null;
	householdsWithoutAreas: number | null;
};

/** Whether the hourly run has been silent for too long. A fresh install is not. */
export function isStaleRun(lastRunAt: string | null, now: Date): boolean {
	return !!lastRunAt && now.getTime() - new Date(lastRunAt).getTime() > STALE_RUN_MS;
}

/** Everything that needs someone, most serious first. */
export function attentionItems(input: AttentionInput, now: Date): AttentionItem[] {
	const { health } = input;
	const counts: Record<AttentionKind, number> = {
		cron: Number(health.cron),
		http: Number(health.http),
		// A paused job or a failing call already says why nothing runs.
		stale: Number(!health.cron && !health.http && isStaleRun(input.lastRunAt, now)),
		sources: input.failingSources,
		stages: input.failingStages,
		alerts: Number(input.alertsFailed),
		env: health.env,
		migrations: health.migrations,
		quota: input.quotas.filter((quota) => quota.use.near).length,
		suggestions: input.pendingSuggestions ?? 0,
		no_areas: input.householdsWithoutAreas ?? 0
	};
	return (Object.keys(KINDS) as AttentionKind[])
		.filter((kind) => counts[kind] > 0)
		.map((kind) => ({ kind, ...KINDS[kind], count: counts[kind] }));
}

/**
 * How many things wait in one admin section, for its place in the menu. The
 * overview lists them all, so its own count is the lines there.
 */
export function attentionCount(items: AttentionItem[], route: string): number {
	if (route === '/(app)/admin') return items.length;
	return items.filter((item) => item.route === route).reduce((sum, item) => sum + item.count, 0);
}

/** Whether a section only has ordinary work waiting: its count is not red then. */
export function onlyTodos(items: AttentionItem[], route: string): boolean {
	return items
		.filter((item) => route === '/(app)/admin' || item.route === route)
		.every((item) => item.level === 'todo');
}

/** The parts of the admin overview that are read on their own and can fail on their own. */
export type AdminPart =
	'fetch' | 'stages' | 'alerts' | 'ai' | 'households' | 'landlords' | 'admins' | 'health' | 'usage';
