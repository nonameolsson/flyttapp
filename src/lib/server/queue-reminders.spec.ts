import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingQueueReminderRecipient } from '#lib/supabase/database.types.ts';
import type { PushOutcome, PushSender } from './push.ts';
import { sendQueueReminders } from './queue-reminders.ts';

// 13:07 in Stockholm: outside quiet hours.
const DAY = new Date('2027-01-13T12:07:00Z');
// 23:07 in Stockholm: inside them.
const NIGHT = new Date('2027-01-13T22:07:00Z');

/** A made-up member with one device and a queue to renew in 30 days. */
function recipient(
	subscriptions: PendingQueueReminderRecipient['subscriptions'] = [
		{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
	]
): PendingQueueReminderRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		preferences: {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm'
		},
		subscriptions,
		queues: [
			{
				id: 'queue-1',
				name: 'Exempel Bostäder',
				url: null,
				due_on: '2027-02-12',
				lead_days: [30]
			}
		]
	};
}

/** Just enough of the Supabase client, recording each write. */
function fakeAdmin(recipients: PendingQueueReminderRecipient[]) {
	const writes: { table: string; op: string; value?: unknown; ids?: unknown }[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
		from: (table: string) => ({
			// Two notifications already unread, for the number on the app's icon.
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }) }),
			upsert: (rows: { queue_id: string }[]) => {
				writes.push({ table, op: 'upsert', value: rows });
				return {
					select: () =>
						Promise.resolve({
							data: rows.map((row, i) => ({ id: `claim-${i}`, queue_id: row.queue_id })),
							error: null
						})
				};
			},
			insert: (rows: unknown) => {
				writes.push({ table, op: 'insert', value: rows });
				return Promise.resolve({ error: null });
			},
			update: (value: unknown) => ({
				in: (_: string, ids: unknown) => {
					writes.push({ table, op: 'update', value, ids });
					return Promise.resolve({ error: null });
				}
			}),
			delete: () => ({
				in: (_: string, ids: unknown) => {
					writes.push({ table, op: 'delete', ids });
					return Promise.resolve({ error: null });
				}
			})
		})
	};
	return { admin: admin as unknown as SupabaseClient<Database>, writes };
}

const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));

describe('sendQueueReminders', () => {
	it('sends a due reminder, records it and keeps it in the in-app list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendQueueReminders(admin, send, DAY);

		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Dags att förnya din köplats',
			url: '/search/queues'
		});
		expect(writes[0]).toMatchObject({
			table: 'queue_reminder',
			op: 'upsert',
			value: [{ queue_id: 'queue-1', user_id: 'user-a', due_on: '2027-02-12', lead_days: 30 }]
		});
		expect(writes[1]).toMatchObject({ op: 'update', value: { sent_at: DAY.toISOString() } });
		expect(writes[2]).toMatchObject({
			table: 'notification',
			op: 'insert',
			value: [{ user_id: 'user-a', kind: 'queue', listing_id: null, url: '/search/queues' }]
		});
	});

	it('holds reminders during quiet hours without recording them', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendQueueReminders(admin, send, NIGHT)).toMatchObject({ sent: 0, held: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('keeps a reminder in the in-app list at once for a member without push', async () => {
		const { admin, writes } = fakeAdmin([recipient([])]);
		const send = sender('sent');
		expect(await sendQueueReminders(admin, send, NIGHT)).toMatchObject({ recorded: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes.some((w) => w.table === 'notification')).toBe(true);
	});

	it('releases the claim when nothing could be delivered', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendQueueReminders(admin, sender('failed'), DAY);
		expect(result).toMatchObject({ sent: 0, failed: 1 });
		expect(writes.at(-1)).toMatchObject({
			table: 'queue_reminder',
			op: 'delete',
			ids: ['claim-0']
		});
		expect(writes.some((w) => w.table === 'notification')).toBe(false);
	});
});
