import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { interpretSearch } from './feed-search.ts';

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
		expect(result.by).toBe('rules');
		expect(result.query).toMatchObject({ roomsMin: 2, balcony: true });
	});

	it('uses the rules without AI', async () => {
		const result = await interpretSearch({
			text: 'max 8000 kr',
			today: '2026-12-21',
			useAi: false
		});
		expect(result).toMatchObject({ by: 'rules', query: { rentMax: 8000 } });
	});
});
