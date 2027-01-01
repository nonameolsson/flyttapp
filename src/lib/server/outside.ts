import { classifyRings, VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import {
	FAR_M,
	metresFrom,
	NEAR_M,
	outsideQuery,
	readMap,
	viewFrom,
	type HomeView,
	type House,
	type Outside,
	type Spot
} from '#lib/outside.ts';
import { cellCenter, type Cell, type GeomElement } from '#lib/surroundings.ts';
import { queryOverpass, timeLimit } from './overpass.ts';
import { USER_AGENT } from './sources/types.ts';
import { createAdminClient } from './supabase.ts';

/**
 * Looks up what can be seen from a home's windows in 3D (spec 7.21), once per place of about
 * 100 m, and keeps it in `outside_view`. Houses, paths and trees close by come from Overpass;
 * water, and houses further away, from OpenFreeMap's tiles, where the sea has an outline too.
 * Only the rounded position is sent.
 */

type Admin = SupabaseClient<Database>;
type Options = { deadline?: number; fetcher?: typeof fetch };

const TILES_URL = 'https://tiles.openfreemap.org/planet';
/** The closest that the tiles go: about 1.4 km across in Sweden. */
const ZOOM = 14;
/** What the tiles give a house whose height is not in the map. */
const NO_HEIGHT = 5;

const LOOKUP_MS = 25_000;
/** A place that failed is asked about again only after this long. */
const RETRY_MS = 15 * 60_000;
const OLD_MS = 180 * 24 * 60 * 60_000;

async function get(url: string, { deadline, fetcher = fetch }: Options) {
	const response = await fetcher(url, {
		headers: { 'user-agent': USER_AGENT },
		signal: timeLimit(10_000, deadline)
	});
	// In the middle of a sea there is no tile.
	if (response.status === 204 || response.status === 404) return null;
	if (!response.ok) throw new Error(`OpenFreeMap answered HTTP ${response.status}`);
	return response;
}

/** The water, and the houses beyond those that Overpass gives, in metres from the middle of the cell. */
export function readTile(
	bytes: Uint8Array,
	[x, y]: [number, number],
	center: { lat: number; lng: number }
): Pick<Outside, 'houses' | 'water'> {
	const metres = metresFrom(center);
	const across = 2 ** ZOOM;
	const tile = new VectorTile(new Pbf(bytes));
	const shapes = (name: string) => {
		const layer = tile.layers[name];
		return Array.from({ length: layer?.length ?? 0 }, (_, i) => layer.feature(i)).filter(
			({ type }) => type === 3
		);
	};
	const ringsOf = (shape: VectorTileFeature): Spot[][][] =>
		classifyRings(shape.loadGeometry()).map((rings) =>
			rings.map((ring) =>
				ring.slice(0, -1).map((at) => {
					const [east, south] = [
						(x + at.x / shape.extent) / across,
						(y + at.y / shape.extent) / across
					];
					const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * south))) * 180) / Math.PI;
					return metres({ lat, lng: east * 360 - 180 });
				})
			)
		);
	const houses = shapes('building').flatMap((shape): House[] => {
		const { render_height: height } = shape.properties;
		const known = typeof height === 'number' && height !== NO_HEIGHT ? height : null;
		return ringsOf(shape).flatMap(([ring]) => {
			const isNear = ring.some(([e, n]) => Math.max(Math.abs(e), Math.abs(n)) <= NEAR_M);
			const isFar = ring.every((at) => Math.hypot(...at) > FAR_M);
			return ring.length < 3 || isNear || isFar ? [] : [{ ring, height: known }];
		});
	});
	return { houses, water: shapes('water').flatMap(ringsOf) };
}

async function loadTiles(center: { lat: number; lng: number }, options: Options) {
	const about = await get(TILES_URL, options);
	// The address has the day the map was made in it.
	const { tiles } = (await about?.json()) as { tiles?: string[] };
	if (!tiles?.[0]) throw new Error('OpenFreeMap did not say where its tiles are');
	const across = 2 ** ZOOM;
	const lat = (center.lat * Math.PI) / 180;
	const x = Math.floor(((center.lng + 180) / 360) * across);
	const y = Math.floor(((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * across);
	const around = [-1, 0, 1].flatMap((dx) =>
		[-1, 0, 1].map((dy) => [x + dx, y + dy] as [number, number])
	);
	return Promise.all(
		around.map(async (at) => {
			const url = tiles[0]
				.replace('{z}', String(ZOOM))
				.replace('{x}', String(at[0]))
				.replace('{y}', String(at[1]));
			const bytes = new Uint8Array((await (await get(url, options))?.arrayBuffer()) ?? []);
			return bytes.length > 0 ? readTile(bytes, at, center) : { houses: [], water: [] };
		})
	);
}

async function lookUp(admin: Admin, cell: Cell, options: Options): Promise<Outside> {
	// Noted before asking, so that a lookup that fails or hangs is not repeated at once.
	const { error: claimError } = await admin
		.from('outside_view')
		.upsert({ ...cell, attempted_at: new Date().toISOString() });
	if (claimError) throw new Error(`Saving the view failed: ${claimError.message}`);
	const center = cellCenter(cell);
	const [elements, tiles] = await Promise.all([
		queryOverpass<GeomElement>(outsideQuery(center), options),
		loadTiles(center, options)
	]);
	const outside = readMap(elements, center);
	outside.houses.push(...tiles.flatMap(({ houses }) => houses));
	outside.water.push(...tiles.flatMap(({ water }) => water));
	const { error } = await admin
		.from('outside_view')
		.upsert({ ...cell, outside, fetched_at: new Date().toISOString() });
	if (error) throw new Error(`Saving the view failed: ${error.message}`);
	return outside;
}

/** `failed`: the map could not be had just now; `unplaced`: it has no house where the home is. */
export type OutsideAnswer =
	{ status: 'done'; view: HomeView } | { status: 'failed' } | { status: 'unplaced' };

/** What one of the household's homes looks out on, looked up when nobody has asked there before. */
export async function loadOutside(
	supabase: Admin,
	listing: { id: string; lat: number; lng: number },
	{ fetcher = fetch }: { fetcher?: typeof fetch } = {}
): Promise<OutsideAnswer> {
	try {
		const { data, error } = await supabase.rpc('listing_outside', { p_listing: listing.id });
		if (error) throw new Error(`Loading the view failed: ${error.message}`);
		const saved = data[0];
		if (!saved) return { status: 'unplaced' };
		const cell = { cell_lat: saved.cell_lat, cell_lng: saved.cell_lng };
		const isOlder = (at: string | null, ms: number) => !at || Date.now() - Date.parse(at) > ms;
		let { outside } = saved;
		if (isOlder(saved.fetched_at, OLD_MS) && isOlder(saved.attempted_at, RETRY_MS)) {
			try {
				const deadline = Date.now() + LOOKUP_MS;
				outside = await lookUp(createAdminClient(), cell, { deadline, fetcher });
			} catch (err) {
				// An old answer is better than none.
				console.error('Looking up the view failed', err instanceof Error ? err.message : err);
			}
		}
		if (!outside) return { status: 'failed' };
		const view = viewFrom(outside, cell, listing);
		return view ? { status: 'done', view } : { status: 'unplaced' };
	} catch (err) {
		console.error(err instanceof Error ? err.message : err);
		return { status: 'failed' };
	}
}
