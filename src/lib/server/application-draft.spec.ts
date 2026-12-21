import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { draftApplication } from './application-draft.ts';

function mockModel(text: string) {
	const prompts: unknown[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(options.prompt);
			return Promise.resolve({
				content: [{ type: 'text', text }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 400, noCache: 400, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 60, text: 60, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

const listing = {
	title: 'Tvåa',
	address: 'Storgatan 1',
	area: 'Simrishamn',
	type: 'apartment',
	rooms: 2,
	size_m2: 54,
	rent_sek: 8500,
	available_from: null,
	description: 'Husdjur välkomna.'
};

/** A stand-in for the member's client: the listing and the summary payload. */
function fakeSupabase(found: typeof listing | null = listing) {
	const rpc = vi.fn(() =>
		Promise.resolve({
			data: {
				fields: ['income'],
				combined_income: 52000,
				members: [{ monthly_income: 30000 }]
			},
			error: null
		})
	);
	const supabase = {
		rpc,
		from: () => ({
			select: () => ({
				eq: () => ({ maybeSingle: () => Promise.resolve({ data: found, error: null }) })
			})
		})
	};
	return { supabase: supabase as never, rpc };
}

const request = { message: 'Hej!\n\nVänliga hälsningar', language: 'sv' as const, fields: [] };

describe('draftApplication', () => {
	it('is off without a key', async () => {
		const { supabase } = fakeSupabase();
		expect(await draftApplication(supabase, 'l1', request)).toEqual({ ok: false, reason: 'off' });
	});

	it('drafts without finance facts when no field is ticked', async () => {
		const { supabase, rpc } = fakeSupabase();
		const { model, prompts } = mockModel(JSON.stringify({ message: 'Hej! Vi har en katt.' }));
		const result = await draftApplication(supabase, 'l1', request, { model });
		expect(result).toEqual({ ok: true, message: 'Hej! Vi har en katt.' });
		expect(rpc).not.toHaveBeenCalled();
		expect(JSON.stringify(prompts)).toContain('(none shared)');
	});

	it('asks the database only for the ticked fields, with the listing rent', async () => {
		const { supabase, rpc } = fakeSupabase();
		const { model, prompts } = mockModel(JSON.stringify({ message: 'Hej!' }));
		await draftApplication(supabase, 'l1', { ...request, fields: ['income'] }, { model });
		expect(rpc).toHaveBeenCalledWith('preview_summary', { p_fields: ['income'], p_rent: 8500 });
		expect(JSON.stringify(prompts)).toMatch(/52\s000/);
	});

	it('answers not_found for a listing outside the household', async () => {
		const { supabase } = fakeSupabase(null);
		const { model } = mockModel(JSON.stringify({ message: 'Hej!' }));
		expect(await draftApplication(supabase, 'l1', request, { model })).toEqual({
			ok: false,
			reason: 'not_found'
		});
	});

	it('fails on an answer that is not a message', async () => {
		const { supabase } = fakeSupabase();
		const { model } = mockModel('not json');
		expect(await draftApplication(supabase, 'l1', request, { model })).toEqual({
			ok: false,
			reason: 'failed'
		});
	});
});
