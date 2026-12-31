import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import type {
	Database,
	PendingDigestRecipient,
	UserPreferences
} from '#lib/supabase/database.types.ts';
import { sendDigests } from './digests.ts';
import type { PushOutcome, PushSender } from './push.ts';

// 08:07 in Stockholm: outside the default quiet hours.
const MORNING = new Date('2027-01-13T07:07:00Z');
// 23:07 in Stockholm: inside them.
const NIGHT = new Date('2027-01-13T22:07:00Z');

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
	time_zone: 'Europe/Stockholm',
	digest_mode: 'only',
	digest_time: '08:00:00'
} as UserPreferences;

const LISTING_ID = '00000000-0000-4000-8000-000000000001';

/** A made-up member with one device whose digest is due, with one new listing. */
function recipient(
	options: { subscriptions?: PendingDigestRecipient['subscriptions']; empty?: boolean } = {}
): PendingDigestRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		slot_at: '2027-01-13T07:00:00Z',
		since: '2027-01-12T07:07:00Z',
		preferences,
		areas: [
			{ name: 'Simrishamn', center_lat: SIMRISHAMN.center.lat, center_lng: SIMRISHAMN.center.lng }
		],
		subscriptions: options.subscriptions ?? [
			{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
		],
		listings: options.empty
			? []
			: [
					{
						id: LISTING_ID,
						title: null,
						description: null,
						address: 'Exempelgatan 1',
						area: 'Simrishamn',
						lat: SIMRISHAMN.center.lat,
						lng: SIMRISHAMN.center.lng,
						rooms: 3,
						rent_sek: 8000,
						utilities_sek: null,
						balcony: null,
						garden: null,
						build_year: null,
						renovation_year: null,
						available_from: null,
						available_to: null,
						contract_type: 'unknown',
						first_seen_at: '2027-01-12T15:00:00Z',
						sources: []
					}
				]
	};
}

/** Just enough of the Supabase client, recording each write. */
function fakeAdmin(recipients: PendingDigestRecipient[], alreadyClaimed = false) {
	const writes: { table: string; op: string; value?: unknown; ids?: unknown }[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: recipients, error: null }),
		from: (table: string) => ({
			// No condition ratings (issue #18): the keyword rule stands in.
			select: () => ({
				// Two notifications already unread, for the number on the app's icon.
				eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }),
				in: () => Promise.resolve({ data: [], error: null })
			}),
			upsert: (rows: unknown[]) => {
				writes.push({ table, op: 'upsert', value: rows });
				return {
					select: () =>
						Promise.resolve({
							data: alreadyClaimed ? [] : rows.map((_, i) => ({ id: `claim-${i}` })),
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

describe('sendDigests', () => {
	it('claims the digest, pushes it and keeps it in the in-app list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendDigests(admin, send, MORNING)).toMatchObject({ members: 1, sent: 1 });
		expect(send).toHaveBeenCalledOnce();
		expect(send.mock.calls[0][1]).toMatchObject({
			title: '1 ny bostad sedan i går',
			url: `/?new=${LISTING_ID}`,
			tag: 'digest'
		});
		expect(writes[0]).toMatchObject({
			table: 'digest',
			op: 'upsert',
			value: [{ user_id: 'user-a', slot_at: '2027-01-13T07:00:00Z', listings: 1, sent_at: null }]
		});
		expect(writes[1]).toMatchObject({ op: 'update', value: { sent_at: MORNING.toISOString() } });
		expect(writes[2]).toMatchObject({
			table: 'notification',
			op: 'insert',
			value: [{ user_id: 'user-a', kind: 'digest', listing_id: null }]
		});
	});

	it('records an empty digest as sent without pushing anything', async () => {
		const { admin, writes } = fakeAdmin([recipient({ empty: true })]);
		const send = sender('sent');
		expect(await sendDigests(admin, send, MORNING)).toMatchObject({ empty: 1, sent: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([
			{
				table: 'digest',
				op: 'upsert',
				value: [
					{
						user_id: 'user-a',
						slot_at: '2027-01-13T07:00:00Z',
						listings: 0,
						sent_at: MORNING.toISOString()
					}
				]
			}
		]);
	});

	it('holds the digest during quiet hours without recording it', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendDigests(admin, send, NIGHT)).toMatchObject({ held: 1, sent: 0 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('keeps it in the in-app list at once for a member without push', async () => {
		const { admin, writes } = fakeAdmin([recipient({ subscriptions: [] })]);
		const send = sender('sent');
		expect(await sendDigests(admin, send, NIGHT)).toMatchObject({ recorded: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes.some((w) => w.table === 'notification')).toBe(true);
	});

	it('sends nothing when another run already claimed it', async () => {
		const { admin, writes } = fakeAdmin([recipient()], true);
		const send = sender('sent');
		await sendDigests(admin, send, MORNING);
		expect(send).not.toHaveBeenCalled();
		expect(writes).toHaveLength(1);
	});

	it('releases the claim when nothing could be delivered', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		expect(await sendDigests(admin, sender('failed'), MORNING)).toMatchObject({ failed: 1 });
		expect(writes.at(-1)).toMatchObject({ table: 'digest', op: 'delete', ids: ['claim-0'] });
		expect(writes.some((w) => w.table === 'notification')).toBe(false);
	});
});
