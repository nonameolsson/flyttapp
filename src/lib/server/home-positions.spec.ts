import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '#lib/supabase/database.types.ts';

const env = vi.hoisted(() => ({ ORS_API_KEY: 'test-key', RESROBOT_API_KEY: '' }));
vi.mock('$app/env/private', () => env);
vi.mock('./supabase.ts', () => ({ createAdminClient: () => null }));

const { findHomePositions } = await import('./home-positions.ts');

// Made-up streets and positions.
const row = (address: string) => ({
	address_key: address.toLowerCase(),
	town_key: 'linköping',
	address,
	area: 'Linköping',
	municipality: 'Linköping',
	town_lat: 58.41,
	town_lng: 15.62
});

function database(pending: ReturnType<typeof row>[]) {
	const saved: { p_address_key: string; p_lat: number | null }[] = [];
	const rpc = vi.fn((name: string, args: Record<string, unknown>) => {
		if (name === 'pending_geocodes') return Promise.resolve({ data: pending, error: null });
		saved.push(args as (typeof saved)[number]);
		return Promise.resolve({ data: args.p_lat === null ? 0 : 1, error: null });
	});
	return { admin: { rpc } as unknown as SupabaseClient<Database>, saved };
}

const answer = (street: string, number: string) =>
	new Response(
		JSON.stringify({
			features: [
				{
					geometry: { coordinates: [15.6, 58.4] },
					properties: { layer: 'address', street, housenumber: number, locality: 'Linköping' }
				}
			]
		})
	);
const nothing = () => new Response(JSON.stringify({ features: [] }));

describe('findHomePositions', () => {
	it('saves what is found and what is not', async () => {
		const { admin, saved } = database([
			row('Provgatan 1'),
			row('Borttappad väg 2'),
			row('Utan Nummer')
		]);
		const fetcher = vi.fn<typeof fetch>((url) =>
			Promise.resolve((url as string).includes('Provgatan') ? answer('Provgatan', '1') : nothing())
		);
		const result = await findHomePositions(admin, { fetcher });
		expect(result).toEqual({ lookups: 2, found: 1, notFound: 2, homes: 1 });
		expect(saved.map((s) => [s.p_address_key, s.p_lat])).toEqual([
			['provgatan 1', 58.4],
			['borttappad väg 2', null],
			['utan nummer', null]
		]);
		const [url, init] = fetcher.mock.calls[0];
		expect(url as string).toContain('layers=address');
		expect(url as string).toContain('focus.point.lat=58.41');
		expect(new Headers(init?.headers).get('authorization')).toBe('test-key');
	});

	it('stops at the first error and saves nothing for it', async () => {
		const { admin, saved } = database([row('Provgatan 1'), row('Provgatan 2')]);
		const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 429 })));
		const result = await findHomePositions(admin, { fetcher });
		expect(result.error).toBe('OpenRouteService answered HTTP 429');
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(saved).toEqual([]);
	});

	it('makes no more calls than the limit, and saves no half-tried address', async () => {
		const { admin, saved } = database([row('Provgatan 1'), row('Provgatan 2 A')]);
		const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(nothing()));
		const result = await findHomePositions(admin, { fetcher, limit: 2 });
		expect(result).toMatchObject({ lookups: 2, notFound: 1 });
		expect(result.error).toBeUndefined();
		expect(saved.map((s) => s.p_address_key)).toEqual(['provgatan 1']);
	});

	it('does nothing without a key', async () => {
		env.ORS_API_KEY = '';
		vi.resetModules();
		const { findHomePositions: without } = await import('./home-positions.ts');
		const { admin } = database([row('Provgatan 1')]);
		const fetcher = vi.fn<typeof fetch>();
		expect(await without(admin, { fetcher })).toEqual({
			lookups: 0,
			found: 0,
			notFound: 0,
			homes: 0
		});
		expect(fetcher).not.toHaveBeenCalled();
		env.ORS_API_KEY = 'test-key';
	});
});
