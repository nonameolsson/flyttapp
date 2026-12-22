import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '#lib/supabase/database.types.ts';

const env = vi.hoisted(() => ({ OVERPASS_URL: undefined as string | undefined }));
vi.mock('$app/env/private', () => env);

type Row = Record<string, unknown>;
const upserts: Row[] = [];

/** A stand-in for the database: rpc answers by name, and what was saved. */
function database(answers: Record<string, unknown[]>) {
	return {
		rpc: (name: string) => Promise.resolve({ data: answers[name] ?? [], error: null }),
		from: () => ({
			upsert: (row: Row) => {
				upserts.push(row);
				return Promise.resolve({ error: null });
			}
		})
	} as unknown as SupabaseClient<Database>;
}

vi.mock('./supabase.ts', () => ({ createAdminClient: () => database({}) }));

const { loadSurroundings, NotLookedUp, refreshSurroundings } = await import('./surroundings.ts');

const answer = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
const SCHOOL = { type: 'node', id: 1, lat: 54.501, lon: 16.5, tags: { amenity: 'school' } };
const CELL = { cell_lat: 54500, cell_lng: 16500 };
const LISTING = { id: 'l1', lat: 54.5, lng: 16.5 };

beforeEach(() => {
	upserts.length = 0;
	env.OVERPASS_URL = undefined;
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('refreshSurroundings', () => {
	it('notes the attempt, then saves what it found', async () => {
		const admin = database({ pending_surroundings: [CELL] });
		const fetcher = answer({ elements: [SCHOOL] });
		expect(await refreshSurroundings(admin, { fetcher })).toEqual({ saved: 1 });
		expect(fetcher.mock.calls[0][0]).toBe('https://overpass-api.de/api/interpreter');
		expect(upserts[0]).toEqual({ ...CELL, attempted_at: expect.any(String) as string });
		expect(upserts[1]).toMatchObject({ ...CELL, features: [{ kind: 'school' }] });
	});

	it('asks the server in OVERPASS_URL when it is set', async () => {
		env.OVERPASS_URL = 'https://overpass.example.com/api/interpreter';
		const fetcher = answer({ elements: [] });
		await refreshSurroundings(database({ pending_surroundings: [CELL] }), { fetcher });
		expect(fetcher.mock.calls[0][0]).toBe(env.OVERPASS_URL);
	});

	it.each([
		['a busy server', answer({}, 429), 'Overpass answered HTTP 429'],
		[
			'a query cut short, which answers 200',
			answer({ elements: [SCHOOL], remark: 'runtime error: Query timed out' }),
			'Overpass stopped early: runtime error: Query timed out'
		]
	])('stops at %s and saves nothing', async (_, fetcher, error) => {
		const admin = database({ pending_surroundings: [CELL, { ...CELL, cell_lat: 54600 }] });
		expect(await refreshSurroundings(admin, { fetcher })).toEqual({ saved: 0, error });
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(upserts).toHaveLength(1);
	});
});

describe('loadSurroundings', () => {
	const saved = (row: Row) => database({ listing_surroundings: [{ ...CELL, ...row }] });

	it('uses what is saved without asking', async () => {
		const fetcher = answer({});
		const features = [{ kind: 'school', name: null, lines: [[[54.501, 16.5]]] }];
		const area = await loadSurroundings(saved({ features }), LISTING, { fetcher });
		expect(area!.closeBy.find(({ kinds }) => kinds[0] === 'school')!.nearest!.metres).toBeCloseTo(
			111,
			0
		);
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('looks a new place up at once', async () => {
		const fetcher = answer({ elements: [SCHOOL] });
		const area = await loadSurroundings(saved({ features: null, attempted_at: null }), LISTING, {
			fetcher
		});
		expect(area!.closeBy.find(({ kinds }) => kinds[0] === 'school')!.nearest!.kind).toBe('school');
	});

	it('does not ask again right after a failure, and never fails the page', async () => {
		const fetcher = answer({}, 504);
		const attempted_at = new Date().toISOString();
		expect(
			await loadSurroundings(saved({ features: null, attempted_at }), LISTING, { fetcher })
		).toBeNull();
		expect(fetcher).not.toHaveBeenCalled();
		expect(
			await loadSurroundings(saved({ features: null, attempted_at: null }), LISTING, { fetcher })
		).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('looks nothing up for a page fetched ahead of a tap', async () => {
		const fetcher = answer({ elements: [] });
		await expect(
			loadSurroundings(saved({ features: null, attempted_at: null }), LISTING, {
				fetcher,
				compute: false
			})
		).rejects.toBeInstanceOf(NotLookedUp);
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('has nothing for a listing without a position', async () => {
		expect(await loadSurroundings(database({}), { id: 'l1', lat: null, lng: null })).toBeNull();
	});
});
