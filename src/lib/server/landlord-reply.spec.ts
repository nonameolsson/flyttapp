import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MockLanguageModelV4 } from 'ai/test';
import type { Database } from '#lib/supabase/database.types.ts';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { documentStates, readReply } from './landlord-reply.ts';

function mockModel(answer: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify(answer) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 300, noCache: 300, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 80, text: 80, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

const offer = {
	kind: 'offer',
	kind_quote: 'vi vill erbjuda er lägenheten',
	viewings: [],
	last_day: { date: '2026-12-28', purpose: 'answer', quote: 'Svara senast 28 december' },
	documents: [],
	summary: 'Ni erbjuds lägenheten.'
};
const text = 'Hej, vi vill erbjuda er lägenheten. Svara senast 28 december. Gäller 850101-1234.';

describe('readReply', () => {
	it('answers the suggestions, and sends the text without identity numbers', async () => {
		const { model, prompts } = mockModel(offer);
		const result = await readReply(text, { today: '2026-12-21', model });
		expect(result).toEqual({
			ok: true,
			reply: {
				kind: 'offer',
				quote: 'vi vill erbjuda er lägenheten',
				viewings: [],
				lastDay: { date: '2026-12-28', purpose: 'answer', quote: 'Svara senast 28 december' },
				documents: [],
				summary: 'Ni erbjuds lägenheten.'
			}
		});
		expect(prompts[0]).toContain('vi vill erbjuda er');
		expect(prompts[0]).not.toContain('850101');
	});

	it('refuses empty text without calling the model', async () => {
		const { model, prompts } = mockModel(offer);
		expect(await readReply(' ', { model })).toEqual({ ok: false, error: 'empty' });
		expect(prompts).toHaveLength(0);
	});

	it('fails quietly on an answer out of shape, and is unavailable without a key', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model } = mockModel({ kind: 'maybe' });
		expect(await readReply(text, { model })).toEqual({ ok: false, error: 'failed' });
		error.mockRestore();
		expect(await readReply(text)).toEqual({ ok: false, error: 'unavailable' });
	});
});

describe('documentStates', () => {
	const tables: Record<string, unknown[]> = {
		profile: [{ id: 'a' }, { id: 'b' }],
		finance_profile: [],
		application_check: [
			{ user_id: 'a', item: 'id', ready: true, ready_on: null, note: null },
			{ user_id: 'b', item: 'id', ready: true, ready_on: null, note: null },
			{ user_id: 'a', item: 'credit_check', ready: true, ready_on: null, note: null }
		]
	};
	const from = vi.fn((table: string) => {
		const answer = Promise.resolve({ data: tables[table], error: null });
		return { select: () => Object.assign(answer, { order: () => answer }) };
	});
	const supabase = { from } as unknown as SupabaseClient<Database>;

	it('says who still lacks a document', async () => {
		expect(
			await documentStates(supabase, [
				{ item: 'id', name: '', quote: '' },
				{ item: 'credit_check', name: '', quote: '' },
				{ item: null, name: 'Vaccinationskort', quote: '' }
			])
		).toEqual([
			{ item: 'id', ready: true, missing: [] },
			{ item: 'credit_check', ready: false, missing: ['b'] }
		]);
	});

	it('reads nothing when no checklist document is asked for', async () => {
		from.mockClear();
		expect(await documentStates(supabase, [])).toEqual([]);
		expect(from).not.toHaveBeenCalled();
	});
});
