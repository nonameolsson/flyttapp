import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));
const ensure = vi.hoisted(() => vi.fn());
vi.mock('./plan-reading.ts', () => ({ ensurePlanReading: ensure, PLAN_TIMEOUT_MS: 60_000 }));

import type { Database, PendingPlanRecipient } from '#lib/supabase/database.types.ts';
import { createCallBudget } from './ai.ts';
import { fillPlanRatios, readPlansAhead } from './plan-ahead.ts';

type Home = PendingPlanRecipient['listings'][number];
const home = (id: string, over: Partial<Home> = {}): Home => ({
	id,
	title: null,
	description: null,
	address: 'Påhittade gatan 1',
	area: null,
	lat: null,
	lng: null,
	rooms: 2,
	rent_sek: 8000,
	utilities_sek: null,
	balcony: null,
	garden: null,
	build_year: null,
	renovation_year: null,
	available_from: null,
	available_to: null,
	contract_type: 'first_hand',
	first_seen_at: new Date().toISOString(),
	sources: [],
	saved: false,
	plans: [{ url: `https://example.com/${id}.png`, known: false }],
	...over
});

function recipient(listings: Home[], alert_threshold = 0): PendingPlanRecipient {
	return {
		user_id: 'member',
		areas: [],
		preferences: {
			rent_min: 5000,
			rent_max: 10_000,
			over_budget_pct: 10,
			rooms_min: 1,
			rooms_max: 3,
			radius_km: 10,
			weight_price: 5,
			weight_size: 5,
			weight_freshness: 5,
			weight_condition: 5,
			weight_outdoor: 5,
			weight_distance: 5,
			weight_move_in: 5,
			weight_commute: 0,
			alert_threshold
		} as PendingPlanRecipient['preferences'],
		listings
	};
}

function adminWith(pending: PendingPlanRecipient[], urls: string[] = []) {
	const saved: unknown[] = [];
	const admin = {
		rpc: (name: string, args: unknown) => {
			if (name === 'set_plan_ratio') saved.push(args);
			const data = name === 'pending_plan_readings' ? pending : urls;
			return Promise.resolve({ data, error: null });
		},
		from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) })
	} as unknown as SupabaseClient<Database>;
	return { admin, saved };
}

const soon = () => Date.now() + 100_000;
const asked = () =>
	ensure.mock.calls.map((call) => (call as [unknown, { listing: string }])[1].listing);

afterEach(() => ensure.mockReset());

describe('readPlansAhead', () => {
	it('reads saved homes and those at or above the threshold, and no others', async () => {
		ensure.mockResolvedValue({ status: 'done' });
		const { admin } = adminWith([
			recipient([home('new'), home('saved', { saved: true, rent_sek: 90_000 })], 101)
		]);
		const budget = createCallBudget();
		expect(await readPlansAhead(admin, { budget, deadline: soon() })).toMatchObject({
			read: 1,
			calls: 1,
			left: 0
		});
		expect(asked()).toEqual(['saved']);

		ensure.mockClear();
		const dear = home('dear', { rent_sek: 90_000 });
		const matches = adminWith([recipient([home('new'), dear])]).admin;
		await readPlansAhead(matches, { budget, deadline: soon() });
		expect(asked()).toEqual(['new']);
	});

	it("stays within its share and the run's budget, and claims nothing it cannot pay for", async () => {
		ensure.mockResolvedValue({ status: 'done' });
		const homes = ['a', 'b', 'c'].map((id) => home(id, { saved: true }));
		const { admin } = adminWith([recipient(homes)]);
		const run = createCallBudget(10);
		const options = { budget: run, deadline: soon(), maxCalls: 2 };
		expect(await readPlansAhead(admin, options)).toMatchObject({ read: 2, calls: 2, left: 1 });
		expect(run.used).toBe(2);

		ensure.mockClear();
		const spent = createCallBudget(0);
		expect(await readPlansAhead(admin, { budget: spent, deadline: soon() })).toMatchObject({
			read: 0,
			calls: 0,
			left: 3
		});
		expect(ensure).not.toHaveBeenCalled();
		await readPlansAhead(admin, { budget: createCallBudget(), deadline: Date.now() + 5_000 });
		expect(ensure).not.toHaveBeenCalled();
	});

	it('pays once for a plan that two homes share, and nothing for one read before', async () => {
		ensure.mockResolvedValue({ status: 'done' });
		const plans = [{ url: 'https://example.com/same.png', known: false }];
		const known = [{ url: 'https://example.com/known.png', known: true }];
		const { admin } = adminWith([
			recipient([home('a', { saved: true, plans }), home('c', { saved: true, plans: known })]),
			recipient([home('b', { saved: true, plans })])
		]);
		const budget = createCallBudget();
		expect(await readPlansAhead(admin, { budget, deadline: soon() })).toMatchObject({
			read: 1,
			reused: 2,
			calls: 1
		});
	});

	it('does not ask again for the second home when the first reading failed', async () => {
		ensure.mockResolvedValue({ status: 'failed', again: true });
		const plans = [{ url: 'https://example.com/same.png', known: false }];
		const { admin } = adminWith([
			recipient([home('a', { saved: true, plans }), home('b', { saved: true, plans })])
		]);
		const outcome = await readPlansAhead(admin, { budget: createCallBudget(), deadline: soon() });
		expect(outcome).toMatchObject({ failed: 1, calls: 1 });
		expect(outcome.error).toBeTruthy();
		expect(ensure).toHaveBeenCalledTimes(1);
	});
});

describe('fillPlanRatios', () => {
	it('saves the shape of a drawing it can fetch', async () => {
		const picture = new Uint8Array(40);
		picture.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		picture.set([0, 0, 1, 0, 0, 0, 0, 128], 16);
		const fetcher = ((url: string) =>
			Promise.resolve(
				url.endsWith('gone.png') ? new Response(null, { status: 404 }) : new Response(picture)
			)) as typeof fetch;
		const { admin, saved } = adminWith(
			[],
			['https://example.com/gone.png', 'https://example.com/plan.png']
		);
		expect(await fillPlanRatios(admin, soon(), fetcher)).toBe(1);
		expect(saved).toEqual([{ p_plan_url: 'https://example.com/plan.png', p_ratio: 2 }]);
	});
});
