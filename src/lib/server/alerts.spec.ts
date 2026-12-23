import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import type {
	Database,
	ListingConditionRow,
	PendingAlertRecipient,
	UserPreferences
} from '#lib/supabase/database.types.ts';
import { sendAlerts } from './alerts.ts';
import { textHash } from './listing-summary.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 13:00 in Stockholm: outside the default quiet hours.
const DAY = new Date('2026-12-19T12:00:00Z');
// 23:00 in Stockholm: inside them.
const NIGHT = new Date('2026-12-19T22:00:00Z');

const preferences = {
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0,
	rent_min: 8000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12,
	alert_threshold: 70,
	quiet_hours_start: '22:00:00',
	quiet_hours_end: '07:00:00',
	time_zone: 'Europe/Stockholm'
} as UserPreferences;

/** A made-up member with one device and one strong new listing. */
function recipient(): PendingAlertRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		preferences,
		areas: [
			{ name: 'Simrishamn', center_lat: SIMRISHAMN.center.lat, center_lng: SIMRISHAMN.center.lng }
		],
		subscriptions: [
			{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
		],
		listings: [
			{
				id: 'listing-1',
				title: null,
				description: 'Nyrenoverad.',
				address: 'Testgatan 1',
				area: 'Simrishamn',
				lat: SIMRISHAMN.center.lat,
				lng: SIMRISHAMN.center.lng,
				rooms: 3,
				rent_sek: 8000,
				utilities_sek: null,
				balcony: true,
				garden: null,
				build_year: null,
				renovation_year: null,
				available_from: null,
				available_to: null,
				contract_type: 'unknown',
				first_seen_at: DAY.toISOString(),
				sources: []
			}
		]
	};
}

/** Just enough of the Supabase client for sendAlerts, recording each write. */
function fakeAdmin(
	recipients: PendingAlertRecipient[],
	alreadyClaimed = false,
	ratings: Pick<ListingConditionRow, 'listing_id' | 'text_hash' | 'level'>[] = []
) {
	const writes: { table: string; op: string; value?: unknown; ids?: unknown }[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
		from: (table: string) => ({
			// The AI's condition ratings (issue #18).
			select: () => ({
				// Two notifications already unread, for the number on the app's icon.
				eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }),
				in: () => Promise.resolve({ data: ratings, error: null })
			}),
			upsert: (rows: { listing_id: string }[]) => {
				writes.push({ table, op: 'upsert', value: rows });
				return {
					select: () =>
						Promise.resolve({
							data: alreadyClaimed
								? []
								: rows.map((row, i) => ({ id: `alert-${i}`, listing_id: row.listing_id })),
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

describe('sendAlerts', () => {
	it('sends a strong new listing and records it as sent', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendAlerts(admin, send, DAY);

		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		const [target, payload] = send.mock.calls[0];
		expect(target.endpoint).toBe('https://push.example.com/1');
		expect(payload.url).toBe('/listings/listing-1');
		expect(payload.title).toMatch(/\/100$/);
		expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual([
			'alert.upsert',
			'alert.update',
			'notification.insert'
		]);
		expect(writes[1]).toMatchObject({ value: { sent_at: DAY.toISOString() }, ids: ['alert-0'] });
	});

	it('keeps a sent alert for the in-app list, without the push-only fields', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		await sendAlerts(admin, send, DAY);

		expect(Object.keys(send.mock.calls[0][1]).sort()).toEqual([
			'body',
			'tag',
			'title',
			'unread',
			'url'
		]);
		const insert = writes.find((w) => w.table === 'notification');
		expect(insert?.value).toEqual([
			{
				user_id: 'user-a',
				kind: 'alert',
				listing_id: 'listing-1',
				change_id: null,
				title: send.mock.calls[0][1].title,
				body: send.mock.calls[0][1].body,
				url: '/listings/listing-1',
				created_at: DAY.toISOString()
			}
		]);
	});

	it('sends the unread count this alert makes, for the app icon', async () => {
		const { admin } = fakeAdmin([recipient()]);
		const send = sender('sent');
		await sendAlerts(admin, send, DAY);
		expect(send.mock.calls[0][1].unread).toBe(3);
	});

	it('keeps nothing in the list when no device received the alert', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		await sendAlerts(admin, sender('failed'), DAY);
		expect(writes.some((w) => w.table === 'notification')).toBe(false);
	});

	it('holds alerts during quiet hours without recording them', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendAlerts(admin, send, NIGHT);

		expect(result).toMatchObject({ sent: 0, held: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('skips listings below the threshold', async () => {
		const member = recipient();
		member.preferences = { ...preferences, alert_threshold: 100 };
		const { admin, writes } = fakeAdmin([member]);
		const send = sender('sent');

		expect(await sendAlerts(admin, send, DAY)).toMatchObject({ sent: 0, held: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('scores with the AI condition rating rather than the keyword (issue #18)', async () => {
		const member = recipient();
		const only = { ...preferences, alert_threshold: 90 };
		for (const key of Object.keys(only) as (keyof UserPreferences)[])
			if (key.startsWith('weight_') && key !== 'weight_condition')
				Object.assign(only, { [key]: 0 });
		member.preferences = only;
		const { admin } = fakeAdmin([member], false, [
			{ listing_id: 'listing-1', text_hash: textHash(null, 'Nyrenoverad.'), level: 'worn' }
		]);
		expect(await sendAlerts(admin, sender('sent'), DAY)).toMatchObject({ sent: 0 });

		// Without the rating the word alone reaches the threshold.
		const { admin: unrated } = fakeAdmin([{ ...recipient(), preferences: only }]);
		expect(await sendAlerts(unrated, sender('sent'), DAY)).toMatchObject({ sent: 1 });
	});

	it('does not send what another run already claimed', async () => {
		const { admin } = fakeAdmin([recipient()], true);
		const send = sender('sent');
		await sendAlerts(admin, send, DAY);
		expect(send).not.toHaveBeenCalled();
	});

	it('releases the claim when nothing could be delivered, so the next run retries', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendAlerts(admin, sender('failed'), DAY);

		expect(result).toMatchObject({ sent: 0, failed: 1 });
		expect(writes.at(-1)).toMatchObject({ table: 'alert', op: 'delete', ids: ['alert-0'] });
	});

	it('removes subscriptions the push service says are gone', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendAlerts(admin, sender('gone'), DAY);

		expect(result.removedSubscriptions).toBe(1);
		expect(writes).toContainEqual({ table: 'push_subscription', op: 'delete', ids: ['sub-1'] });
	});

	describe('for a member without push', () => {
		const noPush = () => ({ ...recipient(), subscriptions: [] });

		it('records the alert in the list, keeps the claim and sends nothing', async () => {
			const { admin, writes } = fakeAdmin([noPush()]);
			const send = sender('sent');
			const result = await sendAlerts(admin, send, DAY);

			expect(result).toMatchObject({ members: 1, sent: 0, recorded: 1, held: 0, failed: 0 });
			expect(send).not.toHaveBeenCalled();
			expect(writes.map((w) => `${w.table}.${w.op}`)).toEqual([
				'alert.upsert',
				'alert.update',
				'notification.insert'
			]);
			expect(writes[1]).toMatchObject({ value: { sent_at: DAY.toISOString() } });
			expect(writes.some((w) => w.op === 'delete')).toBe(false);
		});

		it('does not wait for quiet hours, since the list is silent', async () => {
			const { admin, writes } = fakeAdmin([noPush()]);
			const result = await sendAlerts(admin, sender('sent'), NIGHT);

			expect(result).toMatchObject({ recorded: 1, held: 0 });
			expect(writes.some((w) => w.table === 'notification')).toBe(true);
		});

		it('records nothing twice when another run already claimed the alert', async () => {
			const { admin, writes } = fakeAdmin([noPush()], true);
			expect(await sendAlerts(admin, sender('sent'), DAY)).toMatchObject({ recorded: 0 });
			expect(writes.some((w) => w.table === 'notification')).toBe(false);
		});
	});

	it('records for everyone when push is not set up, and keeps the claim', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendAlerts(admin, null, NIGHT);

		expect(result).toMatchObject({ sent: 0, recorded: 1, held: 0, failed: 0 });
		expect(writes.some((w) => w.table === 'notification')).toBe(true);
		expect(writes.some((w) => w.op === 'delete')).toBe(false);
	});
});
