import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { APICallError } from 'ai';
import {
	aiEnabled,
	aiModel,
	createCallBudget,
	shareOfBudget,
	describeError,
	generateStructured
} from './ai.ts';

const schema = z.object({ summary: z.string(), redFlags: z.array(z.string()) });

function mockModel(text: string) {
	return new MockLanguageModelV4({
		doGenerate: () =>
			Promise.resolve({
				content: [{ type: 'text', text }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 120, noCache: 120, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 30, text: 30, reasoning: undefined }
				},
				warnings: []
			})
	});
}

function failingModel() {
	return new MockLanguageModelV4({
		doGenerate: () => Promise.reject(new Error('overloaded'))
	});
}

describe('generateStructured', () => {
	it('returns the parsed answer and token use', async () => {
		const result = await generateStructured({
			task: 'test',
			schema,
			prompt: 'Tvåa med balkong, 8 500 kr.',
			model: mockModel('{"summary":"Bright two-room flat","redFlags":[]}')
		});
		expect(result).toEqual({
			ok: true,
			output: { summary: 'Bright two-room flat', redFlags: [] },
			model: 'mock-model-id',
			inputTokens: 120,
			outputTokens: 30
		});
	});

	it('fails quietly when the answer does not match the schema', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const result = await generateStructured({
			task: 'test',
			schema,
			prompt: 'x',
			model: mockModel('{"summary":42}')
		});
		expect(result).toMatchObject({ ok: false, reason: 'failed' });
		expect(error).toHaveBeenCalledOnce();
		error.mockRestore();
	});

	it('fails quietly when the call fails', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const result = await generateStructured({
			task: 'test',
			schema,
			prompt: 'x',
			model: failingModel()
		});
		expect(result).toEqual({ ok: false, reason: 'failed', error: 'Error: overloaded' });
		expect(String(error.mock.calls[0])).toContain('AI test failed');
		error.mockRestore();
	});

	it('asks for a short answer, not the model maximum', async () => {
		const model = mockModel('{"summary":"ok","redFlags":[]}');
		await generateStructured({ task: 'test', schema, prompt: 'x', model });
		expect(model.doGenerateCalls[0].maxOutputTokens).toBe(4_000);
	});

	it('skips the call once the budget is spent', async () => {
		const budget = createCallBudget(1);
		const model = mockModel('{"summary":"ok","redFlags":[]}');
		const first = await generateStructured({ task: 'test', schema, prompt: 'x', model, budget });
		const second = await generateStructured({ task: 'test', schema, prompt: 'x', model, budget });
		expect(first.ok).toBe(true);
		expect(second).toEqual({ ok: false, reason: 'budget' });
		expect(model.doGenerateCalls).toHaveLength(1);
	});

	it('is unavailable without an API key', async () => {
		expect(aiEnabled()).toBe(false);
		expect(aiModel()).toBeNull();
		expect(await generateStructured({ task: 'test', schema, prompt: 'x' })).toEqual({
			ok: false,
			reason: 'unavailable'
		});
	});
});

describe('describeError', () => {
	it("keeps the API's status and message", () => {
		const error = new APICallError({
			message: 'Bad Request',
			url: 'https://api.anthropic.com/v1/messages',
			requestBodyValues: {},
			statusCode: 404,
			responseBody:
				'{"type":"error","error":{"type":"not_found_error","message":"model: claude-x"}}'
		});
		expect(describeError(error)).toBe('AI_APICallError: Bad Request · HTTP 404 · model: claude-x');
	});

	it('describes anything else briefly', () => {
		expect(describeError(new Error('boom'))).toBe('Error: boom');
		expect(describeError('x'.repeat(400))).toHaveLength(300);
	});
});

describe('createCallBudget', () => {
	it('counts calls up to the limit', () => {
		const budget = createCallBudget(2);
		expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
		expect(budget.used).toBe(2);
		expect(budget.remaining).toBe(0);
	});
});

describe('shareOfBudget', () => {
	it('takes no more than its share, and counts against the run', () => {
		const run = createCallBudget(5);
		const share = shareOfBudget(run, 2);
		expect([share.take(), share.take(), share.take()]).toEqual([true, true, false]);
		expect(share).toMatchObject({ used: 2, remaining: 0, limit: 2 });
		expect(run.used).toBe(2);
	});

	it('gets nothing from a spent budget', () => {
		const run = createCallBudget(1);
		run.take();
		const share = shareOfBudget(run, 2);
		expect(share.take()).toBe(false);
		expect(share.remaining).toBe(0);
	});
});
