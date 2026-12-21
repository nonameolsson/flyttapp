import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ ORS_API_KEY: 'test-key' }));
vi.mock('./supabase.ts', () => ({ createAdminClient: () => ({}) }));

const { computeTravelTimes, geocodeAddress } = await import('./places.ts');

/** A fetcher that records each URL and answers 503, so nothing is saved. */
function recordingFetcher() {
	const urls: string[] = [];
	const fetcher = ((input: RequestInfo | URL) => {
		urls.push(input instanceof Request ? input.url : input.toString());
		return Promise.resolve(new Response('down', { status: 503 }));
	}) as typeof fetch;
	return { urls, fetcher };
}

// api.openrouteservice.org answers 410 Gone since 2026-11-24; HeiGIT moved it to api.heigit.org.
describe('OpenRouteService addresses', () => {
	it('looks up addresses at HeiGIT’s Pelias geocoder', async () => {
		const { urls, fetcher } = recordingFetcher();
		await geocodeAddress('Storgatan 1, Simrishamn', null, fetcher);
		expect(urls).toHaveLength(1);
		expect(urls[0]).toMatch(/^https:\/\/api\.heigit\.org\/pelias\/v1\/search\?/);
	});

	it('asks HeiGIT’s openrouteservice matrix for travel times', async () => {
		const { urls, fetcher } = recordingFetcher();
		const pending = [
			{ listing_id: 'l1', household_id: 'h1', lat: 55.56, lng: 14.35, mode: 'driving' }
		];
		const places = [{ id: 'p1', household_id: 'h1', lat: 55.55, lng: 14.36 }];
		const query = {
			select: () => query,
			in: () => query,
			eq: () => Promise.resolve({ data: places, error: null })
		};
		const admin = {
			rpc: () => Promise.resolve({ data: pending, error: null }),
			from: () => query
		} as unknown as Parameters<typeof computeTravelTimes>[0];

		const result = await computeTravelTimes(admin, { fetcher });
		expect(urls).toEqual(['https://api.heigit.org/openrouteservice/v2/matrix/driving-car']);
		expect(result.error).toMatch(/HTTP 503/);
	});
});
