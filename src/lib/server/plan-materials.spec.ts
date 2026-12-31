import type { SupabaseClient } from '@supabase/supabase-js';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';

// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { Database } from '#lib/supabase/database.types.ts';
import { ensureMaterials, materialsState, photosHash, readMaterials } from './plan-materials.ts';

/** The start of a PNG of 192 × 192 pixels: its size is all that is read here. */
const picture = new Uint8Array(40);
picture.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
picture.set([0, 0, 0, 192, 0, 0, 0, 192], 16);
const home = {
	listing: 'l1',
	url: 'https://example.com/plan.png',
	rooms: [{ name: 'Kök', x1: 0, y1: 0, x2: 0.5, y2: 0.5 }],
	photos: [
		'https://example.com/1.jpg',
		'https://example.com/gone.jpg',
		'https://example.com/huge.jpg'
	]
};
const reply = {
	rooms: [{ room: 1, floor: { kind: 'tiles', colour: '#cccccc' }, walls: null }],
	kitchen: null
};
const fetcher = ((url: string, init?: RequestInit) =>
	Promise.resolve(
		init?.method !== 'HEAD'
			? new Response(picture)
			: url.includes('gone')
				? new Response(null, { status: 404 })
				: new Response(null, {
						headers: { 'content-length': url.includes('huge') ? '9000000' : '9' }
					})
	)) as typeof fetch;

function mockModel() {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		// The photos stay addresses, as Anthropic fetches them itself.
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
const row = (more: Record<string, unknown> = {}) => ({
	materials: null,
	photos_hash: photosHash(home.photos),
	failed: false,
	attempts: 1,
	updated_at: new Date().toISOString(),
	...more
});

afterEach(() => vi.restoreAllMocks());

describe('readMaterials', () => {
	it('sends the drawing, the rooms and the photos that can be sent', async () => {
		const { model, prompts } = mockModel();
		const read = await readMaterials(home, { model, fetcher });
		expect(read?.materials.rooms).toHaveLength(1);
		expect(prompts[0]).toContain('1. Kök (0,0 to 96,96)');
		expect(prompts[0]).toContain('example.com/1.jpg');
		expect(prompts[0]).not.toMatch(/gone|huge/);
	});

	it('does not ask without a photo', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model, prompts } = mockModel();
		expect(await readMaterials({ ...home, photos: [] }, { model, fetcher })).toBeNull();
		expect(prompts).toHaveLength(0);
	});
});

describe('ensureMaterials', () => {
	it('reads and saves a claimed home', async () => {
		const { admin, saved } = mockAdmin(true);
		const state = await ensureMaterials(admin, home, { ...mockModel(), fetcher });
		expect(state.status).toBe('done');
		expect(saved).toMatchObject([{ materials: { rooms: [{ floor: { kind: 'tiles' } }] } }]);
	});

	it('marks a failed reading, so that it can be tried again', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { admin, saved } = mockAdmin(true, row({ failed: true }));
		// No key and no model.
		expect(await ensureMaterials(admin, home, { fetcher })).toEqual({
			status: 'failed',
			again: true
		});
		expect(saved).toEqual([{ failed: true }]);
	});

	it('does not ask while another page does', async () => {
		const { model, prompts } = mockModel();
		expect(await ensureMaterials(mockAdmin(false, row()).admin, home, { model, fetcher })).toEqual({
			status: 'busy'
		});
		expect(prompts).toHaveLength(0);
	});
});

describe('materialsState', () => {
	const hash = photosHash(home.photos);
	it('is asked again when the ad has other photos', () => {
		const done = row({ materials: { rooms: [], kitchen: null } }) as never;
		expect(materialsState(done, hash).status).toBe('done');
		expect(materialsState(done, photosHash(['https://example.com/new.jpg']))).toEqual({
			status: 'none'
		});
	});
	it('stops waiting for an answer that never came', () => {
		const old = row({ attempts: 3, updated_at: '2026-12-30T08:00:00Z' }) as never;
		expect(materialsState(old, hash)).toEqual({ status: 'failed', again: false });
	});
});
