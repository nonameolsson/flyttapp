import type { SupabaseClient } from '@supabase/supabase-js';
import Pbf from 'pbf';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Outside } from '#lib/outside.ts';
import type { Database } from '#lib/supabase/database.types.ts';

vi.mock('$app/env/private', () => ({ OVERPASS_URL: 'https://overpass.example.com/api' }));

type Row = Record<string, unknown>;
const upserts: Row[] = [];
const database = (saved: Row | null) =>
	({
		rpc: () => Promise.resolve({ data: saved ? [saved] : [], error: null }),
		from: () => ({
			upsert: (row: Row) => {
				upserts.push(row);
				return Promise.resolve({ error: null });
			}
		})
	}) as unknown as SupabaseClient<Database>;
vi.mock('./supabase.ts', () => ({ createAdminClient: () => database(null) }));
const { loadOutside, readTile } = await import('./outside.ts');

/** A tile with squares in it, each given by its layer, its corner and its side in the tile's 4096. */
function tileOf(squares: { layer: string; x: number; y: number; side: number; height?: number }[]) {
	const pbf = new Pbf();
	for (const { layer, x, y, side, height } of squares)
		pbf.writeMessage(
			3,
			(_, out) => {
				out.writeVarintField(15, 2);
				out.writeStringField(1, layer);
				out.writeMessage(
					2,
					(_, feature) => {
						if (height !== undefined) feature.writePackedVarint(2, [0, 0]);
						feature.writeVarintField(3, 3);
						const zig = (n: number) => (n << 1) ^ (n >> 31);
						const steps = [side, 0, 0, side, -side, 0].map(zig);
						feature.writePackedVarint(4, [9, zig(x), zig(y), 26, ...steps, 15]);
					},
					null
				);
				if (height !== undefined) {
					out.writeStringField(3, 'render_height');
					out.writeMessage(4, (_, value) => value.writeVarintField(5, height), null);
				}
				out.writeVarintField(5, 4096);
			},
			null
		);
	return pbf.finish();
}

const Z = 2 ** 14;
const TILE: [number, number] = [8942, 5250];
/** The middle of that tile. */
const CENTER = {
	lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (TILE[1] + 0.5)) / Z))) * 180) / Math.PI,
	lng: ((TILE[0] + 0.5) / Z) * 360 - 180
};

describe('readTile', () => {
	it('gives the water around, in metres from the middle', () => {
		const { water } = readTile(
			tileOf([{ layer: 'water', x: 2048, y: 2048, side: 1000 }]),
			TILE,
			CENTER
		);
		const [[ring]] = water;
		const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
		expect(Math.min(...xs)).toBeCloseTo(0, 0);
		// Down in a tile is south.
		expect(Math.max(...ys)).toBeCloseTo(0, 0);
		expect(Math.max(...xs)).toBeCloseTo(-Math.min(...ys), 0);
	});

	it('gives only the houses that are not close by, and knows when a height is made up', () => {
		const house = { layer: 'building', side: 20 };
		const { houses } = readTile(
			tileOf([
				{ ...house, x: 2048, y: 2048, height: 20 },
				{ ...house, x: 3800, y: 2048, height: 20 }
			]),
			TILE,
			CENTER
		);
		expect(houses.map(({ height }) => height)).toEqual([20]);
		const unknown = tileOf([{ ...house, x: 3800, y: 2048, height: 5 }]);
		expect(readTile(unknown, TILE, CENTER).houses[0].height).toBeNull();
	});
});

describe('loadOutside', () => {
	const HOME = { id: 'h1', lat: 54.5, lng: 16.5 };
	const CELL = { cell_lat: 54500, cell_lng: 16500 };
	const d = 0.00005;
	const corners = [
		[-d, -d],
		[-d, d],
		[d, d],
		[d, -d],
		[-d, -d]
	].map(([lat, lon]) => ({ lat: 54.5 + lat, lon: 16.5 + lon }));
	const OWN = { type: 'way', id: 1, tags: { building: 'yes' }, geometry: corners };
	const TREE = { type: 'node', id: 2, lat: 54.501, lon: 16.5, tags: { natural: 'tree' } };
	const servers = (overpass: () => Response) =>
		vi.fn<typeof fetch>((input) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.includes('overpass')) return Promise.resolve(overpass());
			if (url.endsWith('/planet'))
				return Promise.resolve(Response.json({ tiles: ['https://t.example.com/{z}/{x}/{y}.pbf'] }));
			return Promise.resolve(new Response(null, { status: 204 }));
		});
	const found = () => Response.json({ elements: [OWN, TREE] });
	const NEVER = { ...CELL, outside: null, fetched_at: null, attempted_at: null };
	const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

	beforeEach(() => {
		upserts.length = 0;
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	it('looks a place up once, notes the attempt first and saves the answer', async () => {
		const fetcher = servers(found);
		const answer = await loadOutside(database(NEVER), HOME, { fetcher });
		expect(answer).toMatchObject({ status: 'done', view: { houses: [], trees: [[0, 111.2]] } });
		expect(upserts[0]).toEqual({ ...CELL, attempted_at: expect.any(String) as string });
		expect(upserts[1]).toMatchObject({ ...CELL, outside: { trees: [[0, 111.2]] } });
		expect(fetcher.mock.calls.filter(([url]) => (url as string).includes('/14/'))).toHaveLength(9);
	});

	it('uses what is saved without asking anyone', async () => {
		const fetcher = servers(found);
		await loadOutside(database(NEVER), HOME, { fetcher });
		const { outside } = upserts[1] as { outside: Outside };
		fetcher.mockClear();
		const saved = { ...CELL, outside, fetched_at: ago(10), attempted_at: ago(10) };
		expect(await loadOutside(database(saved), HOME, { fetcher })).toMatchObject({ status: 'done' });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('saves nothing when a server fails, and then waits before it asks again', async () => {
		const fetcher = servers(() => new Response('', { status: 504 }));
		expect(await loadOutside(database(NEVER), HOME, { fetcher })).toEqual({ status: 'failed' });
		expect(upserts).toHaveLength(1);
		fetcher.mockClear();
		const tried = { ...NEVER, attempted_at: new Date().toISOString() };
		expect(await loadOutside(database(tried), HOME, { fetcher })).toEqual({ status: 'failed' });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('keeps an old answer when a new one cannot be had', async () => {
		await loadOutside(database(NEVER), HOME, { fetcher: servers(found) });
		const { outside } = upserts[1] as { outside: Outside };
		const old = { ...CELL, outside, fetched_at: ago(400), attempted_at: ago(400) };
		const fetcher = servers(() => new Response('', { status: 504 }));
		expect(await loadOutside(database(old), HOME, { fetcher })).toMatchObject({ status: 'done' });
		expect(fetcher).toHaveBeenCalled();
	});

	it('says so when the map has no house there', async () => {
		const fetcher = servers(() => Response.json({ elements: [TREE] }));
		expect(await loadOutside(database(NEVER), HOME, { fetcher })).toEqual({ status: 'unplaced' });
	});
});
