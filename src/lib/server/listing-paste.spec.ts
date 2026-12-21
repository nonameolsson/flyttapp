import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { readPastedListing } from './listing-paste.ts';

const now = new Date('2026-12-21T12:00:00Z');
const answer = {
	address: null,
	area: null,
	type: 'house',
	contract_type: null,
	rent_sek: 8500,
	utilities_included: null,
	utilities_sek: null,
	rooms: 3,
	size_m2: null,
	balcony: null,
	garden: true,
	furnished: null,
	build_year: null,
	renovation_year: null,
	available_from: null,
	available_to: null,
	closes_at: null
};

function mockModel(reply: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify(reply) }],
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

afterEach(() => vi.restoreAllMocks());

describe('readPastedListing', () => {
	const pasted = 'Litet hus, åtta och ett halvt tusen, tre rum och täppa';

	it('fills the form with what the AI read, from the text and the date only', async () => {
		const { model, prompts } = mockModel(answer);
		const read = await readPastedListing({
			pasted,
			areas: ['Hemlig ort'],
			useAi: true,
			now,
			model
		});
		expect(read.by).toBe('ai');
		expect(read.values).toMatchObject({ type: 'house', rent_sek: '8500', rooms: '3' });
		expect(prompts[0]).toContain('Today is 2026-12-21.');
		expect(prompts[0]).not.toContain('Hemlig ort');
	});

	it('takes identity numbers out of what is sent', async () => {
		const { model, prompts } = mockModel(answer);
		const text = 'Hus uthyres, 19811218-9876';
		const read = await readPastedListing({ pasted: text, areas: [], useAi: true, now, model });
		expect(read.by).toBe('ai');
		expect(prompts[0]).toContain('Hus uthyres');
		expect(prompts[0]).not.toContain('9876');
	});

	it('keeps the link the text was shared with', async () => {
		const { model } = mockModel(answer);
		const url = 'https://www.facebook.com/groups/1/posts/2';
		const read = await readPastedListing({
			pasted: `Hus, se https://example.com/bilder\n\n${url}`,
			url,
			areas: [],
			useAi: true,
			now,
			model
		});
		expect(read.values.url).toBe(url);
	});

	it('says when second hand is assumed from the Facebook link', async () => {
		const url = 'https://www.facebook.com/groups/1/posts/2';
		const options = { pasted: 'Hus, tre rum', url, areas: [], useAi: true, now };
		const silent = await readPastedListing({ ...options, model: mockModel(answer).model });
		expect(silent).toMatchObject({
			by: 'ai',
			contractAssumed: true,
			values: { contract_type: 'second_hand' }
		});
		const stated = { ...answer, contract_type: 'second_hand' };
		const said = await readPastedListing({ ...options, model: mockModel(stated).model });
		expect(said.contractAssumed).toBe(false);
	});

	it('uses the rules without calling the AI when it is off or there is only a link', async () => {
		const { model, prompts } = mockModel(answer);
		const off = await readPastedListing({ pasted: '3 rum', areas: [], useAi: false, now, model });
		expect(off).toMatchObject({ by: 'rules', values: { rooms: '3' } });
		const link = await readPastedListing({
			pasted: 'https://www.facebook.com/share/p/abc/',
			areas: [],
			useAi: true,
			now,
			model
		});
		expect(link.by).toBe('rules');
		expect(prompts).toHaveLength(0);
	});

	it('falls back to the rules when the call fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model } = mockModel({ rent_sek: 'mycket' });
		const read = await readPastedListing({
			pasted: '3 rum, 80 kvm',
			areas: [],
			useAi: true,
			now,
			model
		});
		expect(read).toMatchObject({ by: 'failed', values: { rooms: '3', size_m2: '80' } });
	});
});
