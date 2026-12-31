import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ ORS_API_KEY: 'test-key', RESROBOT_API_KEY: '' }));
vi.mock('./supabase.ts', () => ({ createAdminClient: () => null }));

const { geocodeAddress } = await import('./places.ts');

describe('geocodeAddress', () => {
	it('asks the geocoder on api.heigit.org with the key', async () => {
		const fetcher = vi.fn<typeof fetch>(() =>
			Promise.resolve(
				new Response(
					JSON.stringify({
						features: [
							{ geometry: { coordinates: [14.35, 55.55] }, properties: { label: 'Storgatan 1' } }
						]
					})
				)
			)
		);
		const result = await geocodeAddress('Storgatan 1', null, fetcher);
		expect(result).toEqual({ ok: true, lat: 55.55, lng: 14.35, label: 'Storgatan 1' });
		const [url, init] = fetcher.mock.calls[0];
		expect(url as string).toMatch(/^https:\/\/api\.heigit\.org\/pelias\/v1\/search\?/);
		expect(new Headers(init?.headers).get('authorization')).toBe('test-key');
	});
});
