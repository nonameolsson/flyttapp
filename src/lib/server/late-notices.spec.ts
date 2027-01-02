import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingMoveLate } from '#lib/supabase/database.types.ts';
import { sendLateNotices } from './late-notices.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 06:07 in Stockholm: in quiet hours.
const EARLY = new Date('2027-02-01T05:07:00Z');
const UNTIL = '2027-02-01T05:06:00+00:00';

/** Made up. */
const recipient = (values: Partial<PendingMoveLate> = {}): PendingMoveLate => ({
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
	soon: true,
	lates: [{ name: 'Kim', to: '08:15', kind: 'out', part: null }],
	...values
});

function fakeAdmin(recipients: PendingMoveLate[]) {
	const writes: { table: string; op: string; value?: unknown }[] = [];
	const wrote = (table: string, op: string, value?: unknown) => {
		writes.push({ table, op, value });
		return Promise.resolve({ error: null });
	};
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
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

describe('sendLateNotices', () => {
	it('tells each member, in quiet hours too when the friend is soon to be there', async () => {
		const { admin, writes } = fakeAdmin([recipient(), recipient({ user_id: 'user-b' })]);
		const send = sender('sent');
		expect(await sendLateNotices(admin, send, EARLY)).toBe(2);
		expect(send).toHaveBeenCalledTimes(2);
		expect(writes.filter(({ table }) => table === 'move_late_notice')).toEqual(
			['user-a', 'user-b'].map((user_id) => ({
				table: 'move_late_notice',
				op: 'upsert',
				value: { plan_id: 'plan-1', user_id, told_until: UNTIL }
			}))
		);
	});

	it('waits for the morning when nobody knows when the part is', async () => {
		const { admin, writes } = fakeAdmin([recipient({ soon: false })]);
		const send = sender('sent');
		expect(await sendLateNotices(admin, send, EARLY)).toBe(0);
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('is tried again when it reached no device', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		expect(await sendLateNotices(admin, sender('failed'), EARLY)).toBe(0);
		expect(writes.map(({ op }) => op)).toEqual(['upsert', 'delete']);
	});
});
