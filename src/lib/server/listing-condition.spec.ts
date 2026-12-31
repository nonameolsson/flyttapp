import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { PendingListingCondition } from '#lib/supabase/database.types.ts';
import { createCallBudget } from './ai.ts';
import {
	conditionFor,
	rateCondition,
	runListingConditions,
	withConditions
} from './listing-condition.ts';
import { textHash } from './listing-summary.ts';

const answer = {
	level: 'worn',
	reason_sv: 'Äldre kök och slitna golv.',
	reason_en: 'Dated kitchen and worn floors.',
	phrases: [],
	photos: [1]
};

const reply = () => ({
	content: [{ type: 'text' as const, text: JSON.stringify(answer) }],
	finishReason: { unified: 'stop' as const, raw: undefined },
	usage: {
		inputTokens: { total: 400, noCache: 400, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 60, text: 60, reasoning: undefined }
	},
	warnings: []
});

const apiError = (statusCode: number) =>
	new APICallError({
		message: 'Bad request',
		url: 'https://api.anthropic.com/v1/messages',
		requestBodyValues: {},
		statusCode,
		isRetryable: false
	});

/** As the Anthropic provider: photos go by address, never downloaded here. */
const supportedUrls = { 'image/*': [/^https:/] };

const okModel = () =>
	new MockLanguageModelV4({ supportedUrls, doGenerate: () => Promise.resolve(reply()) });

/** Fails as the API does when it cannot fetch a photo; answers without photos. */
const photoShyModel = (status: number) =>
	new MockLanguageModelV4({
		supportedUrls,
		doGenerate: ({ prompt }) =>
			JSON.stringify(prompt).includes('"type":"file"')
				? Promise.reject(apiError(status))
				: Promise.resolve(reply())
	});

function pending(id: string, description: string, photos = ['https://example.com/1.jpg']) {
	return {
		id,
		title: 'Tvåa',
		description,
		type: 'apartment',
		build_year: null,
		renovation_year: null,
		photos,
		text_hash: textHash('Tvåa', description),
		photos_hash: textHash(photos.join('\n'), null)
	} satisfies PendingListingCondition;
}

/** A stand-in for the admin client: the pending listings, saved ratings and upserts. */
function fakeAdmin(rows: PendingListingCondition[], saved: Record<string, unknown>[] = []) {
	const upserts: Record<string, unknown>[] = [];
	const admin = {
		rpc: vi.fn(() => Promise.resolve({ data: rows, error: null })),
		from: vi.fn(() => ({
			select: () => ({
				in: (column: string, values: string[]) =>
					Promise.resolve({
						data: saved.filter((row) => values.includes(row[column] as string)),
						error: null
					})
			}),
			upsert: (row: Record<string, unknown>) => {
				upserts.push(row);
				return Promise.resolve({ error: null });
			}
		}))
	};
	return { admin: admin as never, upserts };
}

/** The photos' host, answering HEAD with each photo's size in bytes. */
const photoHost = (sizes: Record<string, number> = {}) =>
	vi.fn((url: string) =>
		Promise.resolve(
			new Response(null, { headers: { 'content-length': String(sizes[url] ?? 200_000) } })
		)
	) as unknown as typeof fetch;

const later = () => Date.now() + 60_000;

describe('conditionFor', () => {
	const saved = { text_hash: textHash('Tvåa', 'Ej nyrenoverad'), level: 'worn' as const };

	it('uses the rating while the text is unchanged', () => {
		expect(conditionFor(saved, 'Tvåa', 'Ej nyrenoverad')).toBe(0.35);
	});

	it('says nothing when the AI could not tell, whatever the keywords match', () => {
		expect(conditionFor({ ...saved, level: 'unknown' }, 'Tvåa', 'Ej nyrenoverad')).toBeNull();
	});

	it('falls back to the keywords without a rating or when the text has changed', () => {
		expect(conditionFor(null, 'Tvåa', 'Nyrenoverad')).toBe('good');
		expect(conditionFor(saved, 'Tvåa', 'Renoveringsbehov')).toBe('poor');
	});
});

describe('withConditions', () => {
	it('adds each listing’s rating or the keyword rule', async () => {
		const { admin } = fakeAdmin(
			[],
			[{ listing_id: 'a', text_hash: textHash('Tvåa', 'Ljus'), level: 'as_new' }]
		);
		const listings = await withConditions(admin, [
			{ id: 'a', title: 'Tvåa', description: 'Ljus' },
			{ id: 'b', title: 'Etta', description: 'Sliten' }
		]);
		expect(listings.map((listing) => listing.condition)).toEqual([1, 'poor']);
	});
});

describe('rateCondition', () => {
	it('answers with the rating and the model', async () => {
		expect(
			await rateCondition(pending('a', 'Ljus'), { model: okModel(), fetcher: photoHost() })
		).toEqual({
			...answer,
			model: 'mock-model-id'
		});
	});

	it('rates the text alone when a photo cannot be read, and counts both calls', async () => {
		const budget = createCallBudget(5);
		const result = await rateCondition(pending('a', 'Ljus'), {
			model: photoShyModel(400),
			fetcher: photoHost(),
			budget
		});
		expect(result).toMatchObject({ level: 'worn', photos: [] });
		expect(budget.used).toBe(2);
	});

	it('leaves out only the photo that is too large, and keeps the numbers of the rest', async () => {
		const [small, huge] = ['https://example.com/1.jpg', 'https://example.com/2.jpg'];
		const model = okModel();
		const result = await rateCondition(pending('a', 'Ljus', [huge, small]), {
			model,
			fetcher: photoHost({ [huge]: 8_000_000 })
		});
		const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
		expect(sent).not.toContain(huge);
		expect(sent).toContain(small);
		expect(sent).toContain('Photo 2:');
		expect(sent).not.toContain('Photo 1:');
		// The model named photo 1, which it never saw.
		expect(result).toMatchObject({ level: 'worn', photos: [] });
	});

	it('sends a photo whose host does not say its size', async () => {
		const model = okModel();
		await rateCondition(pending('a', 'Ljus'), {
			model,
			fetcher: vi.fn(() => Promise.reject(new Error('timeout')))
		});
		expect(JSON.stringify(model.doGenerateCalls[0].prompt)).toContain('https://example.com/1.jpg');
	});

	it('does not ask again after other failures', async () => {
		const budget = createCallBudget(5);
		const result = await rateCondition(pending('a', 'Ljus'), {
			model: photoShyModel(401),
			fetcher: photoHost(),
			budget
		});
		expect(result).toHaveProperty('error');
		expect(budget.used).toBe(1);
	});
});

describe('runListingConditions', () => {
	it('reuses a rating of the same text and photos, and rates the same home once', async () => {
		const model = okModel();
		const known = pending('c', 'Mörk etta');
		const { admin, upserts } = fakeAdmin(
			[pending('a', 'Ljus'), pending('b', 'Ljus'), known, pending('d', 'Ljus', [])],
			[{ ...known, ...answer, level: 'good', model: 'm' }]
		);
		const result = await runListingConditions(admin, {
			budget: createCallBudget(10),
			deadline: later(),
			fetcher: photoHost(),
			model
		});
		expect(result).toEqual({ made: 2, reused: 2, failed: 0, left: 0, calls: 2 });
		expect(model.doGenerateCalls).toHaveLength(2);
		expect(upserts.map((row) => [row.listing_id, row.level]).sort()).toEqual([
			['a', 'worn'],
			['b', 'worn'],
			['c', 'good'],
			['d', 'worn']
		]);
	});

	it('stops at its share of the budget and leaves the rest', async () => {
		const { admin } = fakeAdmin(['1', '2', '3', '4', '5'].map((n) => pending(n, `Ljus ${n}`)));
		const budget = createCallBudget(10);
		const result = await runListingConditions(admin, {
			budget,
			deadline: later(),
			fetcher: photoHost(),
			maxCalls: 3,
			model: okModel()
		});
		expect(result).toMatchObject({ made: 3, left: 2, calls: 3 });
		expect(budget.remaining).toBe(7);
	});

	it('records why ratings failed and saves nothing for them', async () => {
		const { admin, upserts } = fakeAdmin([pending('a', 'Ljus')]);
		const result = await runListingConditions(admin, {
			budget: createCallBudget(10),
			deadline: later(),
			fetcher: photoHost(),
			model: photoShyModel(401)
		});
		expect(result).toMatchObject({ made: 0, failed: 1 });
		expect(result.error).toContain('HTTP 401');
		expect(upserts).toEqual([]);
	});
});
