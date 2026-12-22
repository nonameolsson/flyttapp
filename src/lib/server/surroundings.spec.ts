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
const { queryOverpass } = await import('./overpass.ts');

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
		expect(fetcher.mock.calls[0][0]).toBe('https://overpass.private.coffee/api/interpreter');
		expect(fetcher).toHaveBeenCalledTimes(1);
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
		['is down', () => Promise.resolve(new Response('Bad gateway', { status: 502 }))],
		['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
		['answers with an error page', () => Promise.resolve(new Response('<html></html>'))]
	])('asks the next public server when the first %s', async (_, first) => {
		const fetcher = answer({ elements: [SCHOOL] }).mockImplementationOnce(first);
		const admin = database({ pending_surroundings: [CELL] });
		expect(await refreshSurroundings(admin, { fetcher })).toEqual({ saved: 1 });
		expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
			'https://overpass.private.coffee/api/interpreter',
			'https://ovp.dresel.systems/api/interpreter'
		]);
	});

	it('asks the last server when the two before it fail', async () => {
		const down = () => Promise.resolve(new Response('Bad gateway', { status: 502 }));
		const fetcher = answer({ elements: [SCHOOL] })
			.mockImplementationOnce(down)
			.mockImplementationOnce(down);
		expect(await queryOverpass('', { fetcher })).toHaveLength(1);
		expect(fetcher.mock.calls.at(-1)![0]).toBe('https://overpass-api.de/api/interpreter');
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it("keeps the reason on a server's error page", async () => {
		env.OVERPASS_URL = 'https://overpass.example.com/api/interpreter';
		const page =
			'<p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file </p>';
		const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response(page)));
		await expect(queryOverpass('', { fetcher })).rejects.toThrow(
			'answered with something other than JSON (runtime error: open64: 2 No such file)'
		);
	});

	it('leaves the second server time when the first one hangs', async () => {
		const fetcher = answer({ elements: [SCHOOL] }).mockImplementationOnce(
			(_, init) =>
				new Promise((_resolve, reject) => {
					init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error));
				})
		);
		const features = await queryOverpass('', { deadline: Date.now() + 6_900, fetcher });
		expect(features).toHaveLength(1);
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('asks the first server whatever time is left', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			for (const left of [10_000, 9_999]) {
				const fetcher = answer({ elements: [] });
				await queryOverpass('', { deadline: Date.now() + left, fetcher });
				expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
					'https://overpass.private.coffee/api/interpreter'
				]);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('says what each server answered when none could', async () => {
		const admin = database({ pending_surroundings: [CELL, { ...CELL, cell_lat: 54600 }] });
		const fetcher = answer({}, 502);
		expect(await refreshSurroundings(admin, { fetcher })).toEqual({
			saved: 0,
			error:
				'Overpass (overpass.private.coffee) answered HTTP 502; Overpass (ovp.dresel.systems) answered HTTP 502; Overpass (overpass-api.de) answered HTTP 502'
		});
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it.each([
		['a busy server', answer({}, 429), 'Overpass (overpass.example.com) answered HTTP 429'],
		[
			'a query cut short, which answers 200',
			answer({ elements: [SCHOOL], remark: 'runtime error: Query timed out' }),
			'Overpass (overpass.example.com) stopped early: runtime error: Query timed out'
		]
	])('stops at %s and saves nothing', async (_, fetcher, error) => {
		env.OVERPASS_URL = 'https://overpass.example.com/api/interpreter';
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
		// Once per public server.
		expect(fetcher).toHaveBeenCalledTimes(3);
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
