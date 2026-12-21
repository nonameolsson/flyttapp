import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { describeWishes, swedishToday } from './describe-wishes.ts';

const saved = { rent_min: 8000, rent_max: 10000, rooms_min: 2, rooms_max: 4 };

const weights = {
	price: null,
	size: null,
	freshness: null,
	condition: null,
	outdoor: 7,
	distance: 8,
	move_in: null,
	commute: null
};

function mockModel(answer: unknown) {
	const prompts: unknown[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(options.prompt);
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

const full = {
	rent_min: null,
	rent_max: 9000,
	over_budget_pct: null,
	include_utilities: null,
	radius_km: null,
	rooms_min: 2,
	rooms_max: null,
	target_move_in: '2027-03-01',
	weights,
	unused: ['lugn']
};

describe('describeWishes', () => {
	it('answers the proposal from the model', async () => {
		const { model, prompts } = mockModel(full);
		const result = await describeWishes(
			'En lugn tvåa med trädgård nära centrum, högst 9 000 i månaden, från mars.',
			saved,
			{ today: '2026-12-21', model }
		);
		expect(result).toEqual({
			ok: true,
			described: {
				search: { rent_max: 9000, rooms_min: 2, target_move_in: '2027-03-01' },
				weights: { weight_outdoor: 7, weight_distance: 8 },
				unused: ['lugn']
			}
		});
		// Only the member's text and the date are sent.
		expect(JSON.stringify(prompts[0])).toContain('Today is 2026-12-21.');
		expect(JSON.stringify(prompts[0])).toContain('högst 9 000');
	});

	it('refuses empty text without calling the model', async () => {
		const { model, prompts } = mockModel(full);
		expect(await describeWishes('  ', saved, { model })).toEqual({ ok: false, error: 'empty' });
		expect(prompts).toHaveLength(0);
	});

	it('says so when nothing in the text could be used', async () => {
		const { model } = mockModel({
			...full,
			rent_max: null,
			rooms_min: null,
			target_move_in: null,
			weights: { ...weights, outdoor: null, distance: null },
			unused: []
		});
		expect(await describeWishes('hej', saved, { model })).toEqual({ ok: false, error: 'nothing' });
	});

	it('fails quietly when the answer is not a proposal', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model } = mockModel({ rent_max: 'nio tusen' });
		expect(await describeWishes('en tvåa', saved, { model })).toEqual({
			ok: false,
			error: 'failed'
		});
		error.mockRestore();
	});

	it('is unavailable without a key', async () => {
		expect(await describeWishes('en tvåa', saved)).toEqual({ ok: false, error: 'unavailable' });
	});
});

describe('swedishToday', () => {
	it('gives the date in Sweden', () => {
		expect(swedishToday(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
	});
});
