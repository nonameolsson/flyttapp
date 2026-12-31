import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { interpretSearch, matchWords } from './feed-search.ts';

function mockModel(text: string) {
	return new MockLanguageModelV4({
		doGenerate: () =>
			Promise.resolve({
				content: [{ type: 'text', text }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 300, noCache: 300, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 40, text: 40, reasoning: undefined }
				},
				warnings: []
			})
	});
}

describe('interpretSearch', () => {
	it("uses the model's filters", async () => {
		const model = mockModel(
			JSON.stringify({ rooms_min: 3, rooms_max: 3, rent_max: 9000, unused: ['nära skolan'] })
		);
		const result = await interpretSearch({
			text: 'trea under 9000 nära skolan',
			today: '2026-12-21',
			useAi: true,
			model
		});
		expect(result.by).toBe('ai');
		expect(result.query).toMatchObject({ roomsMin: 3, roomsMax: 3, rentMax: 9000 });
		expect(result.unused).toEqual(['nära skolan']);
		// Only the member's text and the day go to the model.
		const call = model.doGenerateCalls[0];
		expect(JSON.stringify(call.prompt)).toContain('trea under 9000 nära skolan');
		expect(JSON.stringify(call.prompt)).toContain('2026-12-21');
	});

	it('falls back to the rules when the answer does not fit', async () => {
		const result = await interpretSearch({
			text: '2 rum med balkong',
			today: '2026-12-21',
			useAi: true,
			model: mockModel('not json')
		});
		// AI is on but failed: the member is told so, not that AI is off.
		expect(result.by).toBe('failed');
		expect(result.query).toMatchObject({ roomsMin: 2, balcony: true });
	});

	it('uses the rules without AI', async () => {
		const result = await interpretSearch({
			text: 'max 8000 kr',
			today: '2026-12-21',
			useAi: false
		});
		expect(result).toMatchObject({ by: 'off', query: { rentMax: 8000 } });
	});

	it('counts a missing key as off, not as a failure', async () => {
		const result = await interpretSearch({ text: 'tvåa', today: '2026-12-21', useAi: true });
		expect(result).toMatchObject({ by: 'off', query: { roomsMin: 2 } });
	});
});

describe('matchWords', () => {
	const rows = [
		{
			id: 'a',
			title: 'Trea',
			description: 'Diskmaskin och hiss.',
			address: null,
			area: 'Simrishamn',
			listing_summary: null
		},
		{
			id: 'b',
			title: 'Tvåa',
			description: 'Nära hamnen.',
			address: null,
			area: null,
			listing_summary: { summary_sv: 'Ljus tvåa med hiss', summary_en: 'Bright, with a lift' }
		}
	];

	/** Answers `result` for the live homes and `removed` for those whose ad is gone. */
	function fakeSupabase(
		result: { data: typeof rows | null; error: { message: string } | null },
		removed: typeof rows = []
	) {
		const from = () => {
			let gone = false;
			const chain = {
				select: () => chain,
				is: () => chain,
				not: () => {
					gone = true;
					return chain;
				},
				order: () => chain,
				limit: () => chain,
				then: (done: (value: unknown) => void) =>
					done(gone ? { data: removed, error: null } : result)
			};
			return chain;
		};
		return { from: vi.fn(from) } as unknown as Parameters<typeof matchWords>[0];
	}

	it('answers the ids whose text or summary has every word', async () => {
		const supabase = fakeSupabase({ data: rows, error: null });
		expect((await matchWords(supabase, ['hiss'])).ids).toEqual(['a', 'b']);
		expect((await matchWords(supabase, ['hiss', 'diskmaskin'])).ids).toEqual(['a']);
	});

	it('reads a place with one wrong letter, and says so', async () => {
		const supabase = fakeSupabase({ data: rows, error: null });
		expect(await matchWords(supabase, ['simrishman'])).toEqual({
			ids: ['a'],
			words: ['simrishamn'],
			guessed: [{ from: 'simrishman', to: 'simrishamn' }]
		});
	});

	it('also matches a followed home whose ad is gone', async () => {
		const supabase = fakeSupabase({ data: [rows[0]], error: null }, [rows[1]]);
		expect((await matchWords(supabase, ['hiss'])).ids).toEqual(['a', 'b']);
	});

	it('answers null when the listings cannot be read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const supabase = fakeSupabase({ data: null, error: { message: 'boom' } });
		expect(await matchWords(supabase, ['hiss'])).toEqual({
			ids: null,
			words: ['hiss'],
			guessed: []
		});
	});
});
