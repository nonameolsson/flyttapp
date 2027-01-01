import { describe, expect, it } from 'vitest';
import {
	checkEnv,
	checkMigrations,
	healthProblems,
	invitationAgeDays,
	isFirstAdminEmail,
	isStaleInvitation,
	latestBySource
} from './admin.ts';

describe('checkEnv', () => {
	it('reports set, missing and too short without values', () => {
		const checks = checkEnv({
			PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
			SUPABASE_SECRET_KEY: undefined,
			FETCH_SECRET: 'short',
			PUBLIC_VAPID_PUBLIC_KEY: '',
			VAPID_PRIVATE_KEY: undefined,
			VAPID_SUBJECT: undefined,
			ORS_API_KEY: undefined,
			RESROBOT_API_KEY: undefined,
			ANTHROPIC_API_KEY: undefined,
			SONIOX_API_KEY: undefined,
			GITHUB_ISSUES_TOKEN: undefined
		});
		expect(Object.fromEntries(checks.map((c) => [c.name, c.state]))).toEqual({
			PUBLIC_SUPABASE_URL: 'set',
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'set',
			SUPABASE_SECRET_KEY: 'missing',
			FETCH_SECRET: 'too_short',
			PUBLIC_VAPID_PUBLIC_KEY: 'missing',
			VAPID_PRIVATE_KEY: 'missing',
			VAPID_SUBJECT: 'missing',
			ORS_API_KEY: 'missing',
			RESROBOT_API_KEY: 'missing',
			ANTHROPIC_API_KEY: 'missing',
			SONIOX_API_KEY: 'missing',
			GITHUB_ISSUES_TOKEN: 'missing'
		});
		expect(JSON.stringify(checks)).not.toContain('example.supabase.co');
		expect(checks.find((c) => c.name === 'VAPID_SUBJECT')?.required).toBe(false);
	});

	it('names the feature each optional key turns on (issue #119)', () => {
		const checks = checkEnv({
			PUBLIC_SUPABASE_URL: 'x',
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'x',
			SUPABASE_SECRET_KEY: 'x',
			FETCH_SECRET: 'x'.repeat(32),
			PUBLIC_VAPID_PUBLIC_KEY: 'x',
			VAPID_PRIVATE_KEY: 'x',
			VAPID_SUBJECT: undefined,
			ORS_API_KEY: 'x',
			RESROBOT_API_KEY: 'x',
			ANTHROPIC_API_KEY: undefined,
			SONIOX_API_KEY: undefined,
			GITHUB_ISSUES_TOKEN: undefined
		});
		const byName = Object.fromEntries(checks.map((c) => [c.name, c]));
		expect(byName.ANTHROPIC_API_KEY).toEqual({
			name: 'ANTHROPIC_API_KEY',
			state: 'missing',
			required: false,
			feature: 'ai'
		});
		expect(byName.ORS_API_KEY).toMatchObject({ state: 'set', feature: 'travel_times' });
		expect(byName.GITHUB_ISSUES_TOKEN).toMatchObject({
			required: false,
			feature: 'adapter_issues'
		});
		expect(byName.VAPID_SUBJECT.feature).toBeNull();
		expect(byName.FETCH_SECRET.feature).toBeNull();
		// Missing optional keys are notices, not problems.
		expect(healthProblems(checks, [], null).env).toBe(0);
	});

	it('accepts a fetch secret of 32 characters', () => {
		const checks = checkEnv({
			PUBLIC_SUPABASE_URL: undefined,
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
			SUPABASE_SECRET_KEY: undefined,
			FETCH_SECRET: 'x'.repeat(32),
			PUBLIC_VAPID_PUBLIC_KEY: undefined,
			VAPID_PRIVATE_KEY: undefined,
			VAPID_SUBJECT: undefined,
			ORS_API_KEY: undefined,
			RESROBOT_API_KEY: undefined,
			ANTHROPIC_API_KEY: undefined,
			SONIOX_API_KEY: undefined,
			GITHUB_ISSUES_TOKEN: undefined
		});
		expect(checks.find((c) => c.name === 'FETCH_SECRET')?.state).toBe('set');
	});
});

describe('checkMigrations', () => {
	const files = [
		'/supabase/migrations/20261219100000_listings.sql',
		'/supabase/migrations/20261219080000_household_and_users.sql',
		'/supabase/migrations/README.md'
	];

	it('marks each file as applied or not, in order', () => {
		expect(checkMigrations(files, ['20261219080000'])).toEqual([
			{ version: '20261219080000', file: '20261219080000_household_and_users.sql', applied: true },
			{ version: '20261219100000', file: '20261219100000_listings.sql', applied: false }
		]);
	});

	it('says nothing about applied when there is no history', () => {
		expect(checkMigrations(files, null).map((c) => c.applied)).toEqual([null, null]);
	});
});

describe('latestBySource', () => {
	const runs = [
		{ source: 'qasa', started_at: '2026-12-19T13:07:00Z', errors: null },
		{ source: 'boio', started_at: '2026-12-19T13:07:00Z', errors: 'HTTP 500' },
		{ source: 'qasa', started_at: '2026-12-19T12:07:00Z', errors: 'timeout' },
		{ source: 'boio', started_at: '2026-12-19T12:07:00Z', errors: null }
	];

	it('keeps the newest run of each source', () => {
		expect(latestBySource(runs)).toEqual([runs[0], runs[1]]);
	});
});

describe('healthProblems', () => {
	const env = checkEnv({
		PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
		PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
		SUPABASE_SECRET_KEY: undefined,
		FETCH_SECRET: 'x'.repeat(40),
		PUBLIC_VAPID_PUBLIC_KEY: undefined,
		VAPID_PRIVATE_KEY: undefined,
		VAPID_SUBJECT: undefined,
		ORS_API_KEY: undefined,
		RESROBOT_API_KEY: undefined,
		ANTHROPIC_API_KEY: undefined,
		SONIOX_API_KEY: undefined,
		GITHUB_ISSUES_TOKEN: undefined
	});
	const migrations = checkMigrations(['1_a.sql', '2_b.sql'], ['1']);

	it('counts missing required variables, unapplied migrations, the job and its last call', () => {
		const problems = healthProblems(env, migrations, {
			cron_jobs: [{ active: false }],
			http_responses: [{ status_code: 502, timed_out: false, error: null }]
		});
		expect(problems).toEqual({ env: 1, migrations: 1, cron: true, http: true });
	});

	it('does not count what it cannot know', () => {
		const problems = healthProblems(env, checkMigrations(['1_a.sql'], null), null);
		expect(problems).toEqual({ env: 1, migrations: 0, cron: false, http: false });
	});

	it('is quiet when the job runs and answers', () => {
		const problems = healthProblems([], [], {
			cron_jobs: [{ active: true }],
			http_responses: [{ status_code: 200, timed_out: false, error: null }]
		});
		expect(problems).toEqual({ env: 0, migrations: 0, cron: false, http: false });
	});
});

describe('isFirstAdminEmail', () => {
	it('matches the setting regardless of case and spaces', () => {
		expect(isFirstAdminEmail(' Admin@Example.com ', 'admin@example.com')).toBe(true);
	});

	it('is false for another email or when either is empty', () => {
		expect(isFirstAdminEmail('admin@example.com', 'other@example.com')).toBe(false);
		expect(isFirstAdminEmail(undefined, 'admin@example.com')).toBe(false);
		expect(isFirstAdminEmail('  ', '')).toBe(false);
		expect(isFirstAdminEmail('admin@example.com', undefined)).toBe(false);
	});
});

describe('invitation age', () => {
	const now = new Date('2026-12-21T12:00:00Z');

	it('counts whole days since the email went out', () => {
		expect(invitationAgeDays('2026-12-21T09:00:00Z', now)).toBe(0);
		expect(invitationAgeDays('2026-12-20T11:59:00Z', now)).toBe(1);
		expect(invitationAgeDays('2026-12-11T12:00:00Z', now)).toBe(10);
	});

	it('never goes below zero for a clock that runs ahead', () => {
		expect(invitationAgeDays('2026-12-22T12:00:00Z', now)).toBe(0);
	});

	it('marks an invitation stale after seven days', () => {
		expect(isStaleInvitation('2026-12-15T12:00:01Z', now)).toBe(false);
		expect(isStaleInvitation('2026-12-14T12:00:00Z', now)).toBe(true);
	});
});
