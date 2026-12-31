import type { SupabaseClient } from '@supabase/supabase-js';
import { createAnthropic } from '@ai-sdk/anthropic';
import { MockLanguageModelV4 } from 'ai/test';
import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';

// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { Database } from '#lib/supabase/database.types.ts';
import { AI_MODELS } from './ai.ts';
import { ensurePlanReading, readingState, readPlan } from './plan-reading.ts';

/** The start of a PNG of 192 × 192 pixels: its size is all that is read here. */
const picture = new Uint8Array(40);
picture.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
picture.set([0, 0, 0, 192, 0, 0, 0, 192], 16);
const url = 'https://example.com/plan.png';
const answer = {
	kind: 'flat',
	scale: { x1: 19.2, y1: 96, x2: 96, y2: 96, metres: 5 },
	rooms: [{ name: 'Kök', x1: 0, y1: 0, x2: 96, y2: 96 }],
	doors: [],
	furniture: [{ name: 'Matbord', x1: 19.2, y1: 19.2, x2: 57.6, y2: 57.6 }],
	windows: [],
	north: null,
	wardrobes: [{ room: 'Kök', x1: 0, y1: 76.8, x2: 96, y2: 96 }]
};
const fetcher = (() => Promise.resolve(new Response(picture))) as typeof fetch;

function mockModel(reply: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify(reply) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 1500, noCache: 1500, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 200, text: 200, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

/** An admin client that hands out one claim and remembers what is saved. */
function mockAdmin(claimed: boolean, row: Record<string, unknown> | null = null) {
	const saved: unknown[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: claimed, error: null }),
		from: () => ({
			select: () => ({
				match: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) })
			}),
			update: (values: unknown) => {
				saved.push(values);
				return { match: () => Promise.resolve({ error: null }) };
			}
		})
	} as unknown as SupabaseClient<Database>;
	return { admin, saved };
}

afterEach(() => vi.restoreAllMocks());

describe('readPlan', () => {
	it('sends the drawing with its size and answers in shares of it', async () => {
		const { model, prompts } = mockModel(answer);
		const read = await readPlan(url, { model, fetcher });
		expect(read?.reading.scale).toEqual({ ax: 0.1, ay: 0.5, bx: 0.5, by: 0.5, length_cm: 500 });
		expect(prompts[0]).toContain('192 × 192 pixels');
		expect(prompts[0]).toContain('image/png');
	});

	it('sends a PDF as the picture that the page shows', async () => {
		const { model, prompts } = mockModel(answer);
		const document = await PDFDocument.create();
		document.addPage([595, 842]);
		const file = (await document.save()).slice().buffer;
		await readPlan(url, { model, fetcher: () => Promise.resolve(new Response(file)) });
		expect(prompts[0]).toContain('image/png');
		expect(prompts[0]).toMatch(/The picture is \d+ × \d+ pixels/);
	});

	it('gives up on a page that is not a picture without asking', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model, prompts } = mockModel(answer);
		const page = (() => Promise.resolve(new Response('<html></html>'))) as typeof fetch;
		expect(await readPlan(url, { model, fetcher: page })).toBeNull();
		expect(prompts).toHaveLength(0);
	});

	it('asks Sonnet in a way its API takes: a JSON schema and no forced tool or sampling', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const bodies: Record<string, unknown>[] = [];
		const provider = createAnthropic({
			apiKey: 'made-up',
			fetch: (_, init) => {
				bodies.push(JSON.parse(init?.body as string) as Record<string, unknown>);
				return Promise.resolve(new Response('{}', { status: 400 }));
			}
		});
		await readPlan(url, { model: provider(AI_MODELS.medium), fetcher });
		expect(bodies[0]).toMatchObject({ model: 'claude-sonnet-5-6', max_tokens: 16_000 });
		expect(bodies[0]).toHaveProperty('output_config.format.type', 'json_schema');
		for (const refused of ['tool_choice', 'tools', 'temperature', 'top_p', 'top_k', 'thinking'])
			expect(bodies[0]).not.toHaveProperty(refused);
	});
});

describe('ensurePlanReading', () => {
	const plan = { listing: 'l1', url };

	it('reads and saves a claimed plan', async () => {
		const { admin, saved } = mockAdmin(true);
		const state = await ensurePlanReading(admin, plan, { ...mockModel(answer), fetcher });
		expect(state).toMatchObject({ status: 'done', reading: { kind: 'flat' } });
		expect(saved).toMatchObject([{ reading: { rooms: [{ name: 'Kök' }] } }]);
	});

	it('adds only what is missing to a plan that was read before AI looked for it', async () => {
		const reading = { kind: 'flat', scale: null, rooms: [], doors: [] };
		const row = { reading, failed: false, attempts: 2, updated_at: new Date().toISOString() };
		const { admin, saved } = mockAdmin(true, row);
		const furniture = [{ name: 'Matbord', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 }];
		await ensurePlanReading(admin, plan, { ...mockModel(answer), fetcher });
		const wardrobes = [{ name: 'Kök', x1: 0, y1: 0.4, x2: 0.5, y2: 0.5 }];
		expect(saved).toMatchObject([{ reading: { ...reading, furniture, wardrobes } }]);

		const older = mockAdmin(true, { ...row, reading: { ...reading, furniture: [] } });
		await ensurePlanReading(older.admin, plan, { ...mockModel(answer), fetcher });
		expect(older.saved).toMatchObject([{ reading: { ...reading, furniture: [], wardrobes } }]);

		const { model } = mockModel({ ...answer, kind: 'not_a_plan' });
		expect(await ensurePlanReading(admin, plan, { model, fetcher })).toEqual({
			status: 'done',
			reading: {
				...reading,
				furniture: null,
				wardrobes: null,
				windows: null,
				north: null,
				ratio: null
			}
		});
	});

	it('marks a failed reading, so that it can be tried again', async () => {
		const row = { reading: null, failed: true, attempts: 1, updated_at: new Date().toISOString() };
		const { admin, saved } = mockAdmin(true, row);
		const { model } = mockModel({ ...answer, kind: 'not_a_plan' });
		expect(await ensurePlanReading(admin, plan, { model, fetcher })).toEqual({
			status: 'failed',
			again: true
		});
		expect(saved).toEqual([{ failed: true }]);
	});

	it('does not ask when the plan is being read elsewhere', async () => {
		const row = { reading: null, failed: false, attempts: 1, updated_at: new Date().toISOString() };
		const { model, prompts } = mockModel(answer);
		expect(await ensurePlanReading(mockAdmin(false, row).admin, plan, { model, fetcher })).toEqual({
			status: 'busy'
		});
		expect(prompts).toHaveLength(0);
	});
});

describe('readingState', () => {
	it('stops waiting for an answer that never came, and trying after three times', () => {
		const row = { reading: null, failed: false, attempts: 3, updated_at: '2026-12-30T08:00:00Z' };
		const at = (time: string) => readingState(row, Date.parse(time));
		expect(at('2026-12-30T08:01:00Z')).toEqual({ status: 'busy' });
		expect(at('2026-12-30T08:03:00Z')).toEqual({ status: 'failed', again: false });
		expect(readingState(null)).toEqual({ status: 'none' });
	});
});
