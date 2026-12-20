import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingVacancyPageRecipient } from '#lib/supabase/database.types.ts';
import type { PushOutcome, PushSender } from './push.ts';
import type { SourceResult } from './sources/index.ts';
import type { SourceAdapter } from './sources/types.ts';
import { recordVacancyPages, sendVacancyPageNotices } from './vacancy-pages.ts';

// 13:07 in Stockholm: outside quiet hours.
const DAY = new Date('2027-01-13T12:07:00Z');
// 23:07 in Stockholm: inside them.
const NIGHT = new Date('2027-01-13T22:07:00Z');

/** A made-up member with one device and one vacancy page change. */
function recipient(
	subscriptions: PendingVacancyPageRecipient['subscriptions'] = [
		{ id: 'sub-1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' }
	]
): PendingVacancyPageRecipient {
	return {
		user_id: 'user-a',
		language: 'sv',
		preferences: {
			quiet_hours_start: '22:00:00',
			quiet_hours_end: '07:00:00',
			time_zone: 'Europe/Stockholm'
		},
		subscriptions,
		changes: [
			{
				id: 'change-1',
				landlord_id: 'pahitte_fastigheter',
				landlord: 'Påhitte Fastigheter',
				detected_at: '2027-01-13T11:07:00Z'
			}
		]
	};
}

/** Just enough of the Supabase client, recording each write and RPC call. */
function fakeAdmin(recipients: PendingVacancyPageRecipient[], recorded = false) {
	const writes: { table: string; op: string; value?: unknown; ids?: unknown }[] = [];
	const rpc = vi.fn((...[name]: [name: string, args?: unknown]) =>
		Promise.resolve({
			data: name === 'record_vacancy_page' ? recorded : recipients,
			error: null
		})
	);
	const admin = {
		rpc,
		from: (table: string) => ({
			upsert: (rows: { change_id: string }[]) => {
				writes.push({ table, op: 'upsert', value: rows });
				return {
					select: () =>
						Promise.resolve({
							data: rows.map((row, i) => ({ id: `claim-${i}`, change_id: row.change_id })),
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
	return { admin: admin as unknown as SupabaseClient<Database>, writes, rpc };
}

const sender = (outcome: PushOutcome) => vi.fn<PushSender>(() => Promise.resolve(outcome));

function adapter(name: string, fingerprint?: string | null): SourceAdapter {
	return {
		name: name as SourceAdapter['name'],
		keyFor: () => name,
		fetchListings: () => Promise.resolve([]),
		...(fingerprint !== undefined ? { fingerprint: () => fingerprint } : {})
	};
}

describe('recordVacancyPages', () => {
	it('keeps the fingerprint of each vacancy page read, with its new listings', async () => {
		const { admin, rpc } = fakeAdmin([], true);
		const results: SourceResult[] = [
			{ source: 'qasa', found: 4, new: 1, error: null },
			{ source: 'pahitte_fastigheter' as SourceResult['source'], found: 1, new: 0, error: null }
		];
		const changes = await recordVacancyPages(
			admin,
			[adapter('qasa'), adapter('pahitte_fastigheter', 'abc-def-1')],
			results
		);
		expect(changes).toBe(1);
		expect(rpc).toHaveBeenCalledTimes(1);
		expect(rpc).toHaveBeenCalledWith('record_vacancy_page', {
			p_landlord: 'pahitte_fastigheter',
			p_hash: 'abc-def-1',
			p_new: 0
		});
	});

	it('leaves a page alone when it was not read or its run failed', async () => {
		const { admin, rpc } = fakeAdmin([], true);
		const results: SourceResult[] = [
			{ source: 'exempel_hyr' as SourceResult['source'], found: 0, new: 0, error: 'HTTP 503' }
		];
		const changes = await recordVacancyPages(
			admin,
			[adapter('exempel_hyr', 'abc'), adapter('pahitte_fastigheter', null)],
			results
		);
		expect(changes).toBe(0);
		expect(rpc).not.toHaveBeenCalled();
	});
});

describe('sendVacancyPageNotices', () => {
	it('tells the member, records it and keeps it in the in-app list', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		const result = await sendVacancyPageNotices(admin, send, DAY);

		expect(result).toMatchObject({ members: 1, sent: 1, held: 0, failed: 0 });
		expect(send.mock.calls[0][1]).toMatchObject({
			title: 'Påhitte Fastigheter har uppdaterat sin vakanssida',
			url: '/landlords/pahitte_fastigheter/vacancies'
		});
		expect(writes[0]).toMatchObject({
			table: 'vacancy_page_notice',
			op: 'upsert',
			value: [{ change_id: 'change-1', user_id: 'user-a' }]
		});
		expect(writes[1]).toMatchObject({ op: 'update', value: { sent_at: DAY.toISOString() } });
		expect(writes[2]).toMatchObject({
			table: 'notification',
			op: 'insert',
			value: [{ user_id: 'user-a', kind: 'vacancy_page', listing_id: null }]
		});
	});

	it('holds notices during quiet hours without recording them', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const send = sender('sent');
		expect(await sendVacancyPageNotices(admin, send, NIGHT)).toMatchObject({ sent: 0, held: 1 });
		expect(send).not.toHaveBeenCalled();
		expect(writes).toEqual([]);
	});

	it('keeps a notice in the in-app list at once for a member without push', async () => {
		const { admin, writes } = fakeAdmin([recipient([])]);
		expect(await sendVacancyPageNotices(admin, sender('sent'), NIGHT)).toMatchObject({
			recorded: 1
		});
		expect(writes.some((w) => w.table === 'notification')).toBe(true);
	});

	it('releases the claim when nothing could be delivered', async () => {
		const { admin, writes } = fakeAdmin([recipient()]);
		const result = await sendVacancyPageNotices(admin, sender('failed'), DAY);
		expect(result).toMatchObject({ sent: 0, failed: 1 });
		expect(writes.at(-1)).toMatchObject({
			table: 'vacancy_page_notice',
			op: 'delete',
			ids: ['claim-0']
		});
		expect(writes.some((w) => w.table === 'notification')).toBe(false);
	});
});
