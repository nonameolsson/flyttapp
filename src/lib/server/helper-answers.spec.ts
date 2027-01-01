import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingHelperAnswers } from '#lib/supabase/database.types.ts';
import { sendHelperAnswers } from './helper-answers.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 13:07 in Stockholm: outside quiet hours.
const DAY = new Date('2027-01-13T12:07:00Z');
const NIGHT = new Date('2027-01-13T22:07:00Z');
const UNTIL = '2027-01-13T11:59:00+00:00';

/** A made-up member with one device and one answer to hear of. */
const recipient = (values: Partial<PendingHelperAnswers> = {}): PendingHelperAnswers => ({
	user_id: 'user-a',
	language: 'sv',
	preferences: {
		quiet_hours_start: '22:00:00',
		quiet_hours_end: '07:00:00',
		time_zone: 'Europe/Stockholm'
	},
	subscriptions: [{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }],
	plan_id: 'plan-1',
	listing_id: 'home-1',
	told_until: null,
	until: UNTIL,
	answers: [{ name: 'Kim', declined: false, parts: [{ kind: 'out', name: null }] }],
	...values
});

/** Just enough of the Supabase client, recording each write. */
function fakeAdmin(recipients: PendingHelperAnswers[], pruneError: string | null = null) {
	const writes: { table: string; op: string; value?: unknown }[] = [];
	const wrote = (table: string, op: string, value?: unknown) => {
		writes.push({ table, op, value });
		return Promise.resolve({ error: null });
	};
	const admin = {
		rpc: (name: string) =>
			Promise.resolve(
				name === 'prune_move_helpers'
					? { data: 2, error: pruneError && { message: pruneError } }
					: { data: recipients, error: null }
			),
		from: (table: string) => ({
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 0, error: null }) }) }),
			upsert: (value: unknown) => wrote(table, 'upsert', value),
			insert: (value: unknown) => wrote(table, 'insert', value),
			update: (value: unknown) => ({ match: () => wrote(table, 'update', value) }),
			delete: () => ({ match: () => wrote(table, 'delete'), in: () => wrote(table, 'delete') })
		})
	};
	return { admin: admin as unknown as SupabaseClient<Database>, writes };
}
const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));
const notices = (writes: { table: string }[]) =>
	writes.filter(({ table }) => table === 'move_helper_notice');

describe('sendHelperAnswers', () => {
	it('tells a member once, and keeps it in the in-app list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendHelperAnswers(admin, send, DAY)).toMatchObject({
			members: 1,
			sent: 1,
			pruned: 2
		});
		expect(send.mock.calls[0][1]).toMatchObject({ title: 'Kim kommer och hjälper till' });
		expect(notices(writes)).toEqual([
			{
				table: 'move_helper_notice',
				op: 'upsert',
				value: { plan_id: 'plan-1', user_id: 'user-a', told_until: UNTIL }
			}
		]);
		expect(writes.some(({ table, op }) => table === 'notification' && op === 'insert')).toBe(true);
	});

	it('waits for the morning, unless no device would sound', async () => {
		const held = fakeAdmin([recipient()]);
		expect(await sendHelperAnswers(held.admin, sender('sent'), NIGHT)).toMatchObject({ held: 1 });
		expect(held.writes).toEqual([]);
		const quiet = fakeAdmin([recipient({ subscriptions: [] })]);
		expect(await sendHelperAnswers(quiet.admin, sender('sent'), NIGHT)).toMatchObject({
			recorded: 1
		});
	});

	it('is tried again when no device received it', async () => {
		const first = fakeAdmin([recipient()]);
		expect(await sendHelperAnswers(first.admin, sender('failed'), DAY)).toMatchObject({
			failed: 1
		});
		expect(notices(first.writes).at(-1)).toMatchObject({ op: 'delete' });
		const later = fakeAdmin([recipient({ told_until: '2027-01-12T10:00:00+00:00' })]);
		await sendHelperAnswers(later.admin, sender('failed'), DAY);
		expect(notices(later.writes).at(-1)).toMatchObject({
			op: 'update',
			value: { told_until: '2027-01-12T10:00:00+00:00' }
		});
	});

	it('says so when the names could not be deleted, and still tells', async () => {
		const { admin } = fakeAdmin([recipient()], 'made up');
		const result = await sendHelperAnswers(admin, sender('sent'), DAY);
		expect(result.sent).toBe(1);
		expect(result.error).toContain('made up');
	});
});
