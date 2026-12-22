import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { createCallBudget } from './ai.ts';
import {
	ensureListingSummary,
	remakeListingSummary,
	runListingSummaries,
	summarizeListing,
	textHash
} from './listing-summary.ts';

const answer = {
	summary_sv: 'Ljus tvåa nära hamnen, ledig i februari.',
	summary_en: 'Bright two-room flat near the harbour, available in February.',
	red_flags: [{ sv: 'Kontraktets längd saknas', en: 'Contract length not stated', quote: null }]
};

function mockModel(text = JSON.stringify(answer)) {
	const model = new MockLanguageModelV4({
		doGenerate: () =>
			Promise.resolve({
				content: [{ type: 'text', text }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 400, noCache: 400, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 60, text: 60, reasoning: undefined }
				},
				warnings: []
			})
	});
	return model;
}

const facts = {
	type: 'apartment' as const,
	area: 'Simrishamn',
	rooms: 2,
	size_m2: 54,
	rent_sek: 8500,
	available_from: null,
	available_to: null,
	contract_type: 'unknown' as const,
	furnished: null
};

function pending(id: string, description: string) {
	return { id, title: 'Tvåa', description, ...facts, text_hash: textHash('Tvåa', description) };
}

/** A stand-in for the admin client: the pending listings, saved summaries and upserts. */
function fakeAdmin(rows: ReturnType<typeof pending>[], saved: Record<string, unknown>[] = []) {
	const upserts: Record<string, unknown>[] = [];
	const admin = {
		rpc: vi.fn(() => Promise.resolve({ data: rows, error: null })),
		from: vi.fn(() => ({
			select: () => ({
				in: (_column: string, hashes: string[]) =>
					Promise.resolve({
						data: saved.filter((row) => hashes.includes(row.text_hash as string)),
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

describe('textHash', () => {
	it('matches public.listing_text_hash() in the database', () => {
		// select public.listing_text_hash('Tvåa', 'Ljus') (see the SQL test).
		expect(textHash('Tvåa', 'Ljus')).toBe('153fc043f04ec1c51c9eee01e58f958a');
		expect(textHash(null, null)).toBe('68b329da9893e34099c7d8ad5cb9c940');
	});
});

describe('summarizeListing', () => {
	it('returns the tidied answer with the model', async () => {
		const result = await summarizeListing(
			{ title: 'Tvåa', description: 'Ljus tvåa', ...facts },
			{ model: mockModel() }
		);
		expect(result).toEqual({ ...answer, model: 'mock-model-id' });
	});

	it('answers null without a key', async () => {
		expect(await summarizeListing({ title: 'Tvåa', description: 'Ljus', ...facts })).toBeNull();
	});
});

describe('runListingSummaries', () => {
	it('summarises pending listings and reuses a summary of the same text', async () => {
		const model = mockModel();
		const { admin, upserts } = fakeAdmin(
			[pending('a', 'Ljus tvåa'), pending('b', 'Ljus tvåa'), pending('c', 'Mörk etta')],
			[
				{
					text_hash: textHash('Tvåa', 'Mörk etta'),
					summary_sv: 'Etta',
					summary_en: 'Studio',
					red_flags: [],
					model: 'm'
				}
			]
		);
		const result = await runListingSummaries(admin, {
			budget: createCallBudget(10),
			deadline: Date.now() + 60_000,
			model
		});
		expect(result).toEqual({ made: 2, reused: 1, failed: 0, left: 0, calls: 2, cap: 10 });
		expect(upserts.map((row) => row.listing_id).sort()).toEqual(['a', 'b', 'c']);
		expect(upserts.find((row) => row.listing_id === 'c')).toMatchObject({ summary_en: 'Studio' });
		expect(model.doGenerateCalls.length).toBeLessThanOrEqual(2);
	});

	it('stops at the budget and leaves the rest', async () => {
		const { admin } = fakeAdmin([pending('a', 'Ett'), pending('b', 'Två'), pending('c', 'Tre')]);
		const result = await runListingSummaries(admin, {
			budget: createCallBudget(0),
			deadline: Date.now() + 60_000,
			model: mockModel()
		});
		expect(result).toEqual({ made: 0, reused: 0, failed: 0, left: 3, calls: 0, cap: 0 });
	});

	it('leaves what the budget does not reach waiting, not failed', async () => {
		const { admin, upserts } = fakeAdmin(
			['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => pending(id, `Lägenhet ${id}`))
		);
		// Not a multiple of the calls made at once, so the last batch is a smaller one.
		const result = await runListingSummaries(admin, {
			budget: createCallBudget(6),
			deadline: Date.now() + 60_000,
			model: mockModel()
		});
		expect(result).toEqual({ made: 6, reused: 0, failed: 0, left: 2, calls: 6, cap: 6 });
		expect(upserts).toHaveLength(6);
	});

	it('counts failed calls and keeps why they failed', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { admin, upserts } = fakeAdmin([pending('a', 'Ett'), pending('b', 'Två')]);
		const result = await runListingSummaries(admin, {
			budget: createCallBudget(10),
			deadline: Date.now() + 60_000,
			model: new MockLanguageModelV4({
				doGenerate: () => Promise.reject(new Error('invalid x-api-key'))
			})
		});
		expect(result).toEqual({
			made: 0,
			reused: 0,
			failed: 2,
			left: 0,
			calls: 2,
			cap: 10,
			error: '2 failed: Error: invalid x-api-key (2)'
		});
		expect(upserts).toEqual([]);
		error.mockRestore();
	});

	it('stops at the deadline', async () => {
		const { admin } = fakeAdmin([pending('a', 'Ett')]);
		const result = await runListingSummaries(admin, {
			budget: createCallBudget(),
			deadline: Date.now() + 1_000,
			model: mockModel()
		});
		expect(result.left).toBe(1);
	});
});

describe('ensureListingSummary', () => {
	const listing = { id: 'a', title: 'Tvåa', description: 'Ljus tvåa', ...facts };

	it('keeps a saved summary of the same text', async () => {
		const { admin, upserts } = fakeAdmin([]);
		const saved = { text_hash: textHash('Tvåa', 'Ljus tvåa'), ...answer, model: 'm' };
		expect(await ensureListingSummary(admin, listing, saved)).toBe(saved);
		expect(upserts).toEqual([]);
	});

	it('makes and saves a new one when the text changed', async () => {
		const { admin, upserts } = fakeAdmin([]);
		const saved = { text_hash: textHash('Tvåa', 'Gammal text'), ...answer, model: 'm' };
		const result = await ensureListingSummary(admin, listing, saved, { model: mockModel() });
		expect(result?.summary_en).toBe(answer.summary_en);
		expect(upserts).toHaveLength(1);
		expect(upserts[0]).toMatchObject({ listing_id: 'a', text_hash: textHash('Tvåa', 'Ljus tvåa') });
	});

	it('makes nothing for a listing without text', async () => {
		const { admin } = fakeAdmin([]);
		expect(await ensureListingSummary(admin, { ...listing, description: null }, null)).toBeNull();
	});
});

describe('remakeListingSummary', () => {
	function adminWith(listing: Record<string, unknown> | null) {
		const upserts: Record<string, unknown>[] = [];
		const updates: Record<string, unknown>[] = [];
		const admin = {
			from: (table: string) =>
				table === 'listing'
					? {
							select: () => ({
								eq: () => ({ maybeSingle: () => Promise.resolve({ data: listing, error: null }) })
							})
						}
					: {
							upsert: (row: Record<string, unknown>) => {
								upserts.push(row);
								return Promise.resolve({ error: null });
							},
							update: (row: Record<string, unknown>) => {
								updates.push(row);
								return { eq: () => ({ neq: () => Promise.resolve({ error: null, count: 2 }) }) };
							}
						}
		};
		return { admin: admin as never, upserts, updates };
	}
	const listing = { id: 'a', title: 'Tvåa', description: 'Ljus tvåa', ...facts };

	it('makes a fresh summary and shares it with the same text elsewhere', async () => {
		const { admin, upserts, updates } = adminWith(listing);
		const result = await remakeListingSummary(admin, 'a', { model: mockModel() });
		expect(result).toMatchObject({ ok: true, listings: 3 });
		expect(upserts[0]).toMatchObject({ listing_id: 'a', summary_en: answer.summary_en });
		expect(updates[0]).toMatchObject({ summary_en: answer.summary_en });
	});

	it('says why it could not', async () => {
		expect(await remakeListingSummary(adminWith(null).admin, 'x')).toEqual({
			ok: false,
			reason: 'not_found'
		});
		expect(
			await remakeListingSummary(adminWith({ ...listing, description: ' ' }).admin, 'a')
		).toEqual({ ok: false, reason: 'no_text' });
		expect(await remakeListingSummary(adminWith(listing).admin, 'a')).toEqual({
			ok: false,
			reason: 'failed'
		});
	});
});
