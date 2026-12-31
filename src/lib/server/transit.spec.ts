import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ RESROBOT_API_KEY: 'secret-key' }));
vi.mock('$app/env/private', () => env);

const { computeTransitTimes } = await import('./transit.ts');

const now = new Date('2027-01-07T12:00:00Z');
const DATE = '2027-01-12';

/** A made-up home and place pair some kilometres apart. */
function pair(n: number, over: Record<string, unknown> = {}) {
	return {
		listing_id: `listing-${n}`,
		place_id: 'work',
		from_lat: 55.5 + n / 100,
		from_lng: 14.3,
		to_lat: 55.4,
		to_lng: 14,
		arrive_by: '08:30:00',
		...over
	};
}

function fakeAdmin(pending: unknown[], used = 0) {
	const saved: Record<string, unknown>[] = [];
	const recorded: unknown[] = [];
	const admin = {
		rpc: (name: string, args: unknown) => {
			if (name === 'record_api_usage') recorded.push(args);
			const data = { pending_transit_times: pending, api_usage_this_month: used }[name] ?? null;
			return Promise.resolve({ data, error: null });
		},
		from: () => ({
			upsert: (rows: Record<string, unknown>[]) => {
				saved.push(...rows);
				return Promise.resolve({ error: null });
			}
		})
	};
	return { admin: admin as never, saved, recorded };
}

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function trips(arrives = '08:20', extra = {}) {
	const at = (time: string) => ({ date: DATE, time: `${time}:00` });
	const leg = { type: 'JNY', Origin: at('07:40'), Destination: at(arrives) };
	return answer({ Trip: [{ duration: 'PT40M', LegList: { Leg: [leg] } }], ...extra });
}
/** A fetch that gives these answers in turn, the last one again after that. */
function fetcher(...answers: (() => Response)[]) {
	let i = 0;
	return vi.fn<typeof fetch>(() => Promise.resolve(answers[Math.min(i++, answers.length - 1)]()));
}
const asked = (fake: { mock: { calls: unknown[][] } }, i: number) =>
	new URL(fake.mock.calls[i][0] as string);

let errors: { mock: { calls: unknown[][] } };
beforeEach(() => {
	errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	env.RESROBOT_API_KEY = 'secret-key';
});

describe('computeTransitTimes', () => {
	it('saves the time, changes and trips, and counts the call', async () => {
		const { admin, saved, recorded } = fakeAdmin([pair(1)]);
		const fake = fetcher(() => trips());
		expect(await computeTransitTimes(admin, { fetcher: fake, now })).toEqual({
			calls: 1,
			saved: 1,
			left: 0
		});
		expect(saved).toMatchObject([
			{ listing_id: 'listing-1', mode: 'transit', minutes: 40, changes: 0, departures: 1 }
		]);
		expect(asked(fake, 0).searchParams.get('date')).toBe(DATE);
		expect(recorded).toEqual([{ p_service: 'resrobot_trip', p_calls: 1 }]);
	});

	it('does nothing without a key', async () => {
		env.RESROBOT_API_KEY = '';
		const fake = fetcher(() => trips());
		await computeTransitTimes(fakeAdmin([pair(1)]).admin, { fetcher: fake, now });
		expect(fake).not.toHaveBeenCalled();
	});

	it('keeps "no trip" as an answer', async () => {
		const { admin, saved } = fakeAdmin([pair(1), pair(2)]);
		const fake = fetcher(
			() => answer({ errorCode: 'SVC_NO_RESULT', errorText: 'none' }),
			() => answer({ Trip: [] })
		);
		expect(await computeTransitTimes(admin, { fetcher: fake, now })).toMatchObject({ saved: 2 });
		expect(saved.map((row) => row.minutes)).toEqual([null, null]);
	});

	it('asks for earlier trips when all arrive too late', async () => {
		const { admin, saved } = fakeAdmin([pair(1)]);
		const fake = fetcher(
			() => trips('08:50', { scrB: 'earlier' }),
			() => trips('08:10')
		);
		expect(await computeTransitTimes(admin, { fetcher: fake, now })).toMatchObject({ calls: 2 });
		expect(asked(fake, 1).searchParams.get('context')).toBe('earlier');
		expect(saved).toMatchObject([{ minutes: 40 }]);
	});

	it('asks once for homes in the same building and never for a place next door', async () => {
		const { admin, saved } = fakeAdmin([
			pair(1),
			pair(1, { listing_id: 'neighbour' }),
			pair(3, { to_lat: 55.531, to_lng: 14.3 })
		]);
		const fake = fetcher(() => trips());
		expect(await computeTransitTimes(admin, { fetcher: fake, now })).toEqual({
			calls: 1,
			saved: 3,
			left: 0
		});
		expect(saved[2]).toMatchObject({ minutes: 2, changes: null });
	});

	it('stops at the cap and at the month’s quota', async () => {
		const pending = Array.from({ length: 50 }, (_, i) => pair(i + 1));
		const run = (used: number, options = {}) =>
			computeTransitTimes(fakeAdmin(pending, used).admin, {
				fetcher: fetcher(() => trips()),
				now,
				...options
			});
		expect(await run(0)).toMatchObject({ calls: 40, left: 10 });
		expect(await run(8_995)).toMatchObject({ calls: 5, left: 45 });
		expect(await run(9_000)).toMatchObject({ calls: 0, left: 50 });
		// A listing's own page may use what the hourly run leaves.
		expect(await run(9_000, { listingId: 'x' })).toMatchObject({ calls: 6 });
		expect(await run(10_000, { listingId: 'x' })).toMatchObject({ calls: 0 });
	});

	it('takes a nearer day when the timetable ends before the Tuesday', async () => {
		const { admin, saved } = fakeAdmin([pair(1), pair(2)]);
		const fake = fetcher(
			() => answer({ errorCode: 'SVC_DATATIME_PERIOD' }, 400),
			() => answer({ Trip: [] })
		);
		await computeTransitTimes(admin, { fetcher: fake, now: new Date('2026-12-21T12:00:00Z') });
		expect([0, 1, 2].map((i) => asked(fake, i).searchParams.get('date'))).toEqual([
			DATE,
			'2026-12-22',
			'2026-12-22'
		]);
		expect(saved).toHaveLength(2);
	});

	it('skips a pair that fails, but stops on a rejected key without showing it', async () => {
		const { admin, saved } = fakeAdmin([pair(1), pair(2)]);
		const failing = fetcher(
			() => answer({ errorCode: 'INT_ERR' }, 500),
			() => trips()
		);
		const result = await computeTransitTimes(admin, { fetcher: failing, now });
		expect(result).toEqual({ calls: 2, saved: 1, left: 1 });
		expect(saved).toMatchObject([{ listing_id: 'listing-2' }]);

		const refused = fetcher(() => answer({ errorCode: 'API_AUTH' }, 403));
		const stopped = await computeTransitTimes(fakeAdmin([pair(1), pair(2)]).admin, {
			fetcher: refused,
			now
		});
		expect(stopped).toMatchObject({ calls: 1, error: 'ResRobot answered HTTP 403 API_AUTH' });
		expect(JSON.stringify(errors.mock.calls)).not.toContain('secret-key');
	});

	it('gives up when ResRobot keeps failing', async () => {
		const pending = Array.from({ length: 9 }, (_, i) => pair(i + 1));
		const result = await computeTransitTimes(fakeAdmin(pending).admin, {
			fetcher: fetcher(() => answer({}, 503)),
			now
		});
		expect(result).toMatchObject({ calls: 5, saved: 0, left: 9 });
		expect(result.error).toContain('HTTP 503');
	});
});
