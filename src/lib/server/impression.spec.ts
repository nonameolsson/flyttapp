import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { readImpression } from './impression.ts';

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

const answer = {
	note: 'Ljust vardagsrum.',
	ratings: [
		{ aspect: 'light', value: 5, quote: 'vardagsrummet var superljust' },
		{ aspect: 'storage', value: 1, quote: 'inga garderober alls' }
	]
};

describe('readImpression', () => {
	it('answers the note and the quoted values, and sends no identity numbers', async () => {
		const { model, prompts } = mockModel(answer);
		const text = 'vardagsrummet var superljust, jag är 850101-1234';
		expect(await readImpression(text, { model })).toEqual({
			ok: true,
			impression: {
				note: 'Ljust vardagsrum.',
				ratings: [{ field: 'light', value: 5, quote: 'vardagsrummet var superljust' }]
			}
		});
		expect(prompts[0]).toContain('superljust');
		expect(prompts[0]).not.toContain('850101');
	});

	it('refuses empty text without calling the model', async () => {
		const { model, prompts } = mockModel(answer);
		expect(await readImpression(' ', { model })).toEqual({ ok: false, error: 'empty' });
		expect(prompts).toEqual([]);
	});

	it('says when there is no AI, and when an answer holds nothing', async () => {
		expect(await readImpression('Fint')).toEqual({ ok: false, error: 'unavailable' });
		const { model } = mockModel({ note: '', ratings: [] });
		expect(await readImpression('Fint', { model })).toEqual({ ok: false, error: 'nothing' });
	});
});
