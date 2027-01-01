import type { SupabaseClient } from '@supabase/supabase-js';
import { MockLanguageModelV4 } from 'ai/test';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { Database } from '#lib/supabase/database.types.ts';
import {
	comparedHash,
	comparedState,
	comparePhotos,
	ensureCompared,
	ownPhotos
} from './plan-photos.ts';

const drawn = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#fff' } })
	.png()
	.toBuffer();
const home = {
	listing: 'l1',
	url: 'https://example.com/plan.png',
	mirrored: false,
	rooms: [{ name: 'Kök', x1: 0, y1: 0, x2: 0.4, y2: 1 }],
	windows: [],
	doors: [{ x: 0.1, y: 0 }],
	photos: ['https://example.com/1.jpg', 'https://example.com/gone.jpg']
};
const photo = { key: 'own', data: new Uint8Array([1]) };
const reply = {
	compared: true,
	differences: [
		{ kind: 'window_missing', photo: 1, room: 1, side: 'left', along: 0.5, opening: null }
	]
};
const fetcher = ((url: string) =>
	Promise.resolve(
		url.includes('gone') ? new Response(null, { status: 404 }) : new Response(new Uint8Array(drawn))
	)) as typeof fetch;

function mockModel() {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		supportedUrls: { 'image/*': [/^https:/] },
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

describe('comparePhotos', () => {
	it('turns a mirrored plan for the question, and the answer back', async () => {
		const { model, prompts } = mockModel();
		const made = await comparePhotos({ ...home, mirrored: true }, [photo], { model, fetcher });
		// The kitchen is to the right in the home, and its left wall is its right one on the drawing.
		expect(prompts[0]).toContain('1. Kök (120,0 to 200,100)');
		expect(made?.compared.found).toMatchObject([{ photo: 'own', at: { x: 0.4, y: 0.5 } }]);
	});
});

describe('ensureCompared', () => {
	it("sends the ad's photos that are there, and keeps the answer", async () => {
		const { model, prompts } = mockModel();
		const { admin, saved } = mockAdmin(true);
		const state = await ensureCompared(admin, home, { model, fetcher });
		expect(state).toMatchObject({
			status: 'done',
			compared: { found: [{ at: { x: 0, y: 0.5 } }] }
		});
		expect(prompts[0]).toContain('example.com/1.jpg');
		expect(prompts[0]).not.toContain('gone');
		expect(saved).toMatchObject([{ compared: { unsure: false } }]);
	});

	it('can be tried again when it failed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const row = {
			compared: null,
			photos_hash: comparedHash(home.photos, false),
			failed: true,
			attempts: 1,
			updated_at: new Date().toISOString()
		};
		const { admin, saved } = mockAdmin(true, row);
		// No key and no model.
		expect(await ensureCompared(admin, home, { fetcher })).toEqual({
			status: 'failed',
			again: true
		});
		expect(saved).toEqual([{ failed: true }]);
	});
});

it('compares again when the plan has been turned', () => {
	const row = {
		compared: { found: [], unsure: false },
		photos_hash: comparedHash(home.photos, false),
		failed: false,
		attempts: 1,
		updated_at: new Date().toISOString()
	};
	expect(comparedState(row, comparedHash(home.photos, false)).status).toBe('done');
	expect(comparedState(row, comparedHash(home.photos, true)).status).toBe('none');
});

describe('ownPhotos', () => {
	const supabase = (row: object | null) =>
		({
			from: () => {
				const query = {
					select: () => query,
					eq: () => query,
					maybeSingle: () => Promise.resolve({ data: row, error: null })
				};
				return query;
			},
			storage: {
				from: () => ({
					createSignedUrl: () =>
						Promise.resolve({ data: { signedUrl: 'https://example.com/signed' }, error: null })
				})
			}
		}) as unknown as SupabaseClient<Database>;

	it('are sent as files, without a link to them', async () => {
		const photos = await ownPhotos(supabase({ path: 'a', small_path: 'b' }), 'l1', ['p1'], fetcher);
		expect(photos).toMatchObject([{ key: 'p1' }]);
		expect(photos?.[0].data).toBeInstanceOf(Uint8Array);
	});
	it('are none when one of them is not the household’s', async () => {
		expect(await ownPhotos(supabase(null), 'l1', ['p1'], fetcher)).toBeNull();
	});
});
