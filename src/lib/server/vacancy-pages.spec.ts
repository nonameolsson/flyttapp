import type { SupabaseClient } from '@supabase/supabase-js';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import type { Database, PendingVacancyPageRecipient } from '#lib/supabase/database.types.ts';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { createCallBudget } from './ai.ts';
import type { PushOutcome, PushSender } from './push.ts';
import type { SourceResult } from './sources/index.ts';
import type { SourceAdapter } from './sources/types.ts';
import {
	describeVacancyPageChanges,
	recordVacancyPages,
	sendVacancyPageNotices
} from './vacancy-pages.ts';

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
				detected_at: '2027-01-13T11:07:00Z',
				summary_sv: null,
				summary_en: null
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
			// Two notifications already unread, for the number on the app's icon.
			select: () => ({ eq: () => ({ is: () => Promise.resolve({ count: 2, error: null }) }) }),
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
		...(fingerprint !== undefined
			? {
					fingerprint: () => fingerprint,
					pageText: () => (fingerprint ? 'Lediga lägenheter' : null)
				}
			: {})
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
			p_new: 0,
			p_text: 'Lediga lägenheter'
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

	it('says what changed when the AI described it, labelled as AI', async () => {
		const told = recipient();
		told.changes[0].summary_sv = 'En tvåa på Påhittegatan har lagts till.';
		told.changes[0].summary_en = 'A two-room flat on Påhittegatan was added.';
		const { admin } = fakeAdmin([told]);
		const send = sender('sent');
		await sendVacancyPageNotices(admin, send, DAY);
		expect(send.mock.calls[0][1].body).toBe(
			'En tvåa på Påhittegatan har lagts till. (sammanfattat av AI)'
		);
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

const BEFORE = 'Lediga lägenheter\nUppdaterad 2027-01-12\nKontakta oss på telefon.';
const AFTER =
	'Lediga lägenheter\nUppdaterad 2027-01-13\nKontakta oss på telefon.\nTvå rum på Påhittegatan 3, hör av dig!';

/** A model that answers `answer` as JSON, or fails. */
function mockModel(
	answer: unknown = {
		summary_sv: 'En tvåa på Påhittegatan har lagts till.',
		summary_en: 'A two-room flat on Påhittegatan was added.'
	}
) {
	return new MockLanguageModelV4({
		doGenerate: () =>
			answer instanceof Error
				? Promise.reject(answer)
				: Promise.resolve({
						content: [{ type: 'text', text: JSON.stringify(answer) }],
						finishReason: { unified: 'stop', raw: undefined },
						usage: {
							inputTokens: {
								total: 200,
								noCache: 200,
								cacheRead: undefined,
								cacheWrite: undefined
							},
							outputTokens: { total: 30, text: 30, reasoning: undefined }
						},
						warnings: []
					})
	});
}

/** Just enough of the client for the changes to describe, recording each update. */
function changesAdmin(rows: { id: string; before_text: string; after_text: string }[]) {
	const updates: { id: unknown; value: Record<string, unknown> }[] = [];
	const query = {
		select: () => query,
		is: () => query,
		not: () => query,
		gt: () => query,
		order: () => query,
		limit: () => Promise.resolve({ data: rows, error: null }),
		update: (value: Record<string, unknown>) => ({
			eq: (_: string, id: unknown) => {
				updates.push({ id, value });
				return Promise.resolve({ error: null });
			}
		})
	};
	const admin = { from: () => query } as unknown as SupabaseClient<Database>;
	return { admin, updates };
}

describe('describeVacancyPageChanges', () => {
	it('saves the sentence about what was added, sending only the changed text', async () => {
		const { admin, updates } = changesAdmin([
			{ id: 'change-1', before_text: BEFORE, after_text: AFTER }
		]);
		const model = mockModel();
		const result = await describeVacancyPageChanges(admin, { budget: createCallBudget(), model });

		expect(result).toEqual({ described: 1, undescribed: 0 });
		const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
		expect(sent).toContain('Två rum på Påhittegatan 3');
		// A changed date is no change, and unchanged text is not sent.
		expect(sent).not.toContain('Uppdaterad');
		expect(sent).not.toContain('Kontakta oss');
		expect(updates[0]).toMatchObject({
			id: 'change-1',
			value: {
				summary_sv: 'En tvåa på Påhittegatan har lagts till.',
				summary_en: 'A two-room flat on Påhittegatan was added.',
				summary_model: 'mock-model-id'
			}
		});
		expect(updates[0].value.described_at).toEqual(expect.any(String));
	});

	it('marks a change tried without a sentence when the call fails or only dates changed', async () => {
		const { admin, updates } = changesAdmin([
			{ id: 'change-1', before_text: BEFORE, after_text: AFTER },
			{ id: 'change-2', before_text: BEFORE, after_text: BEFORE.replace('12', '11') }
		]);
		const model = mockModel(new Error('overloaded'));
		const result = await describeVacancyPageChanges(admin, { budget: createCallBudget(), model });

		expect(result).toEqual({ described: 0, undescribed: 2 });
		expect(model.doGenerateCalls.length).toBeGreaterThan(0);
		for (const update of updates) {
			expect(update.value).toMatchObject({ summary_model: null });
			expect(update.value).not.toHaveProperty('summary_sv');
			expect(update.value.described_at).toEqual(expect.any(String));
		}
	});

	it('leaves changes for the next run once the budget is spent', async () => {
		const { admin, updates } = changesAdmin([
			{ id: 'change-1', before_text: BEFORE, after_text: AFTER }
		]);
		const model = mockModel();
		const result = await describeVacancyPageChanges(admin, {
			budget: createCallBudget(0),
			model
		});
		expect(result).toEqual({ described: 0, undescribed: 0 });
		expect(model.doGenerateCalls).toHaveLength(0);
		expect(updates).toEqual([]);
	});
});
