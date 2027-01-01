import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingReminderRecipient } from '#lib/supabase/database.types.ts';
import type { PushOutcome, PushSender } from './push.ts';
import { sendReminders } from './reminders.ts';

// 13:07 in Stockholm, three days after the listing was saved: outside quiet hours.
const DAY = new Date('2027-01-13T12:07:00Z');
// 23:07 in Stockholm: inside them.
const NIGHT = new Date('2027-01-13T22:07:00Z');

/** A made-up member with one device and a listing saved three days ago. */
function recipient(): PendingReminderRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		preferences: {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm',
			reminder_hours_before: [24, 2],
			reminder_saved_days: 3,
			reminder_follow_up_days: 7
		},
		subscriptions: [
			{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
		],
		listings: [
			{
				id: 'listing-1',
				title: null,
				address: 'Testgatan 1',
				area: 'Exempelby',
				rent_sek: 8000,
				rooms: 3,
				closes_at: null,
				removed_at: null,
				status: 'saved',
				status_at: '2027-01-10T10:00:00Z',
				viewing_at: null,
				answer_by: null,
				letter_at: null,
				kept_waiting_at: null,
				sources: ['qasa'],
				sent: []
			}
		]
	};
}

/** Just enough of the Supabase client for sendReminders, recording each write. */
function fakeAdmin(recipients: PendingReminderRecipient[]) {
	const writes: { table: string; op: string; value?: unknown; ids?: unknown }[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
		from: (table: string) => ({
			// Two notifications already unread, for the number on the app's icon.
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }) }),
			upsert: (rows: { listing_id: string }[]) => {
				writes.push({ table, op: 'upsert', value: rows });
				return {
					select: () =>
						Promise.resolve({
							data: rows.map((row, i) => ({ id: `reminder-${i}`, listing_id: row.listing_id })),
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

describe('sendReminders', () => {
	it('sends a due reminder and records it as sent', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendReminders(admin, send, DAY);

		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Sparad i 3 dagar – dags att ansöka?',
			url: '/listings/listing-1'
		});
		expect(writes[0]).toMatchObject({
			table: 'reminder',
			op: 'upsert',
			value: [
				{
					listing_id: 'listing-1',
					user_id: 'user-a',
					kind: 'saved',
					target_at: '2027-01-10T10:00:00Z',
					lead_hours: 72
				}
			]
		});
		expect(writes[1]).toMatchObject({ op: 'update', value: { sent_at: DAY.toISOString() } });
		expect(writes[2]).toMatchObject({
			table: 'notification',
			op: 'insert',
			value: [
				{
					user_id: 'user-a',
					kind: 'saved',
					listing_id: 'listing-1',
					title: 'Sparad i 3 dagar – dags att ansöka?',
					url: '/listings/listing-1'
				}
			]
		});
	});

	it('holds reminders during quiet hours without recording them', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendReminders(admin, send, NIGHT)).toMatchObject({ sent: 0, held: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('releases the claim when nothing could be delivered', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendReminders(admin, sender('failed'), DAY);
		expect(result).toMatchObject({ sent: 0, failed: 1 });
		expect(writes.at(-1)).toMatchObject({ table: 'reminder', op: 'delete', ids: ['reminder-0'] });
		expect(writes.some((w) => w.table === 'notification')).toBe(false);
	});

	describe('for a member without push', () => {
		const noPush = () => ({ ...recipient(), subscriptions: [] });

		it('records the reminder in the list, keeps the claim and sends nothing', async () => {
			const { admin, writes } = fakeAdmin([noPush()]);
			const send = sender('sent');
			const result = await sendReminders(admin, send, DAY);

			expect(result).toMatchObject({ members: 1, sent: 0, recorded: 1, held: 0, failed: 0 });
			expect(send).not.toHaveBeenCalled();
			expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual([
				'reminder.upsert',
				'reminder.update',
				'notification.insert'
			]);
		});

		it('does not wait for quiet hours, since the list is silent', async () => {
			const { admin } = fakeAdmin([noPush()]);
			expect(await sendReminders(admin, sender('sent'), NIGHT)).toMatchObject({
				recorded: 1,
				held: 0
			});
		});
	});

	it('records for everyone when push is not set up, and keeps the claim', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendReminders(admin, null, NIGHT);

		expect(result).toMatchObject({ sent: 0, recorded: 1, held: 0, failed: 0 });
		expect(writes.some((w) => w.op === 'delete')).toBe(false);
	});
});
