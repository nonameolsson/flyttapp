import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingChangeRecipient } from '#lib/supabase/database.types.ts';
import { sendHomeChanges } from './home-changes.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 13:00 and 23:00 in Stockholm: outside and inside the quiet hours.
const DAY = new Date('2027-01-05T12:00:00Z');
const NIGHT = new Date('2027-01-05T22:00:00Z');

const lowered = {
	id: 'change-1',
	field: 'rent_sek' as const,
	old_value: '9800',
	new_value: '9200',
	changed_at: '2027-01-05T11:07:00Z'
};

/** A made-up member with one device and a saved home whose rent was lowered. */
function recipient(overrides: Partial<PendingChangeRecipient> = {}): PendingChangeRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		preferences: {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm'
		},
		subscriptions: [
			{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
		],
		homes: [
			{
				listing: {
					id: 'listing-1',
					title: null,
					address: 'Testgatan 1',
					area: 'Exempelby',
					rent_sek: 9200,
					rooms: 3
				},
				changes: [lowered]
			}
		],
		...overrides
	};
}

/** Just enough of the Supabase client, recording each write. `claimed`: the changes this run gets. */
function fakeAdmin(recipients: PendingChangeRecipient[], claimed = ['change-1']) {
	const writes: { table: string; op: string; value?: unknown }[] = [];
	const after = (table: string, op: string) => ({
		eq: () => ({
			in: (_: string, ids: string[]) => {
				writes.push({ table, op, value: ids });
				return Promise.resolve({ error: null });
			}
		})
	});
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
		from: (table: string) => ({
			// Two notifications already unread, for the number on the app's icon.
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }) }),
			upsert: (value: unknown) => {
				writes.push({ table, op: 'upsert', value });
				return {
					select: () =>
						Promise.resolve({ data: claimed.map((change_id) => ({ change_id })), error: null })
				};
			},
			update: () => after(table, 'update'),
			delete: () => after(table, 'delete'),
			insert: (value: unknown) => {
				writes.push({ table, op: 'insert', value });
				return Promise.resolve({ error: null });
			}
		})
	};
	return { admin: admin as unknown as SupabaseClient<Database>, writes };
}

const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));
const steps = (writes: { table: string; op: string }[]) =>
	writes.map((write) => `${write.table}.${write.op}`);

describe('sendHomeChanges', () => {
	it('claims the change, pushes it and keeps it in the list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendHomeChanges(admin, send, DAY);

		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		expect(send.mock.calls[0][1]).toMatchObject({ url: '/listings/listing-1', unread: 3 });
		expect(steps(writes)).toEqual([
			'listing_change_notice.upsert',
			'listing_change_notice.update',
			'notification.insert'
		]);
		expect(writes[2].value).toMatchObject([
			{ user_id: 'user-a', kind: 'listing_change', listing_id: 'listing-1' }
		]);
	});

	it('waits during quiet hours without claiming', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendHomeChanges(admin, send, NIGHT)).toMatchObject({ held: 1, sent: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('keeps it in the list at once for a member without push, also at night', async () => {
		const { admin, writes } = fakeAdmin([recipient({ subscriptions: [] })]);
		expect(await sendHomeChanges(admin, sender('sent'), NIGHT)).toMatchObject({ recorded: 1 });
		expect(steps(writes)).toContain('notification.insert');
	});

	it('releases the claim when no device received it', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		expect(await sendHomeChanges(admin, sender('failed'), DAY)).toMatchObject({ failed: 1 });
		expect(steps(writes)).toEqual(['listing_change_notice.upsert', 'listing_change_notice.delete']);
	});

	it('sends nothing that another run has claimed', async () => {
		const { admin, writes } = fakeAdmin([recipient()], []);
		const send = sender('sent');
		expect(await sendHomeChanges(admin, send, DAY)).toMatchObject({ sent: 0, failed: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['listing_change_notice.upsert']);
	});

	it('says nothing of a rent that went back, and does not look at it again', async () => {
		const back = { ...lowered, id: 'change-2', old_value: '9200', new_value: '9800' };
		const [home] = recipient().homes;
		const { admin, writes } = fakeAdmin(
			[recipient({ homes: [{ ...home, changes: [lowered, back] }] })],
			['change-1', 'change-2']
		);
		const send = sender('sent');
		expect(await sendHomeChanges(admin, send, DAY)).toMatchObject({ sent: 0, recorded: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(steps(writes)).toEqual(['listing_change_notice.upsert', 'listing_change_notice.update']);
	});
});
