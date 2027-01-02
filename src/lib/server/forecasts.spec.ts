import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '#lib/supabase/database.types.ts';
import { forecastUrl, readForecast, refreshForecasts } from './forecasts.ts';

/** As SMHI answers, made up. */
const answer = (data: Record<string, unknown> = {}) => ({
	createdTime: '2027-01-14T06:18:08Z',
	referenceTime: '2027-01-14T06:00:00Z',
	geometry: { type: 'Point', coordinates: [14.1, 56.1] },
	timeSeries: [
		{
			time: '2027-01-14T07:00:00Z',
			intervalParametersStartTime: '2027-01-14T06:00:00Z',
			data: {
				air_temperature: 4.4,
				wind_speed_of_gust: 11.3,
				probability_of_precipitation: 97,
				precipitation_frozen_part: 0,
				...data
			}
		}
	]
});
const saved = {
	from: '2027-01-14T06:00:00Z',
	to: '2027-01-14T07:00:00Z',
	temp: 4.4,
	chance: 97,
	frozen: 0,
	gust: 11.3
};

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

describe('readForecast', () => {
	it('keeps what the app shows', () => {
		expect(readForecast(answer())).toEqual({ made_at: '2027-01-14T06:00:00Z', hours: [saved] });
		// −9: nothing is expected to fall.
		expect(readForecast(answer({ precipitation_frozen_part: -9 })).hours[0].frozen).toBeNull();
	});

	it('leaves out hours without a value, and refuses an answer with none', () => {
		const whole = answer();
		const lacks = answer({ air_temperature: 9999 });
		const both = { ...whole, timeSeries: [...lacks.timeSeries, ...whole.timeSeries] };
		expect(readForecast(both).hours).toEqual([saved]);
		expect(() => readForecast(lacks)).toThrow('without any hours');
		expect(() => readForecast({ error: 'no' })).toThrow();
	});
});

const towns = [
	{ town_id: 1, lat: 56.123456, lng: 14.1 },
	{ town_id: 2, lat: 60.1, lng: 16.1 }
];
function fakeAdmin() {
	const writes: { op: string; value?: unknown; id?: number }[] = [];
	const admin = {
		rpc: () => Promise.resolve({ data: towns, error: null }),
		from: () => ({
			delete: () => ({ lt: () => Promise.resolve({ error: null }) }),
			upsert: (value: { town_id: number }) => {
				writes.push({ op: 'asked', id: value.town_id });
				return Promise.resolve({ error: null });
			},
			update: (value: unknown) => ({
				eq: (_: string, id: number) => {
					writes.push({ op: 'saved', id, value });
					return Promise.resolve({ error: null });
				}
			})
		})
	} as unknown as SupabaseClient<Database>;
	return { admin, writes };
}
const deadline = () => Date.now() + 10_000;

describe('refreshForecasts', () => {
	it('asks once per town and sends its position and nothing else', async () => {
		const { admin, writes } = fakeAdmin();
		const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(answer())));
		expect(await refreshForecasts(admin, { deadline: deadline(), fetcher })).toEqual({
			asked: 2,
			saved: 2
		});
		expect(fetcher.mock.calls.map(([url]) => url)).toEqual(towns.map(forecastUrl));
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toBe(
			'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/14.1000/lat/56.1235/data.json'
		);
		expect(Object.keys(init ?? {}).sort()).toEqual(['headers', 'signal']);
		expect(Object.keys(init?.headers ?? {})).toEqual(['user-agent']);
		expect(writes.map(({ op, id }) => `${op} ${id}`)).toEqual([
			'asked 1',
			'saved 1',
			'asked 2',
			'saved 2'
		]);
	});

	it('goes on when SMHI does not answer for one of them, and keeps what was there', async () => {
		const { admin, writes } = fakeAdmin();
		const fetcher = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response('', { status: 503 }))
			.mockResolvedValueOnce(Response.json(answer()));
		const result = await refreshForecasts(admin, { deadline: deadline(), fetcher });
		expect(result).toMatchObject({ asked: 2, saved: 1 });
		expect(result.error).toContain('HTTP 503');
		expect(writes.filter(({ op }) => op === 'saved').map(({ id }) => id)).toEqual([2]);
	});

	it('asks for nothing once the time is up', async () => {
		const { admin } = fakeAdmin();
		const fetcher = vi.fn<typeof fetch>();
		await refreshForecasts(admin, { deadline: Date.now() - 1, fetcher });
		expect(fetcher).not.toHaveBeenCalled();
	});
});
