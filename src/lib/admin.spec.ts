import { describe, expect, it } from 'vitest';
import { checkEnv, checkMigrations } from './admin.ts';

describe('checkEnv', () => {
	it('reports set, missing and too short without values', () => {
		const checks = checkEnv({
			PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
			SUPABASE_SECRET_KEY: undefined,
			FETCH_SECRET: 'short',
			PUBLIC_VAPID_PUBLIC_KEY: '',
			VAPID_PRIVATE_KEY: undefined,
			VAPID_SUBJECT: undefined
		});
		expect(Object.fromEntries(checks.map((c) => [c.name, c.state]))).toEqual({
			PUBLIC_SUPABASE_URL: 'set',
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'set',
			SUPABASE_SECRET_KEY: 'missing',
			FETCH_SECRET: 'too_short',
			PUBLIC_VAPID_PUBLIC_KEY: 'missing',
			VAPID_PRIVATE_KEY: 'missing',
			VAPID_SUBJECT: 'missing'
		});
		expect(JSON.stringify(checks)).not.toContain('example.supabase.co');
		expect(checks.find((c) => c.name === 'VAPID_SUBJECT')?.required).toBe(false);
	});

	it('accepts a fetch secret of 32 characters', () => {
		const checks = checkEnv({
			PUBLIC_SUPABASE_URL: undefined,
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
			SUPABASE_SECRET_KEY: undefined,
			FETCH_SECRET: 'x'.repeat(32),
			PUBLIC_VAPID_PUBLIC_KEY: undefined,
			VAPID_PRIVATE_KEY: undefined,
			VAPID_SUBJECT: undefined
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
