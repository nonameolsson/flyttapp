import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { loadCompare, summarizeCompare } from './compare.ts';

const listing = (id: string, over = {}) => ({
	id,
	title: null,
	description: null,
	address: `Gatan ${id}`,
	area: null,
	lat: null,
	lng: null,
	type: 'apartment',
	rooms: 2,
	size_m2: 50,
	rent_sek: 8000,
	utilities_sek: null,
	balcony: null,
	garden: null,
	build_year: null,
	renovation_year: null,
	available_from: null,
	available_to: null,
	contract_type: 'unknown',
	closes_at: null,
	first_seen_at: '2026-12-17T08:00:00Z',
	listing_source: [],
	listing_image: [],
	listing_status: [],
	listing_condition: null,
	listing_summary: null,
	scam_flag: [],
	listing_note: [
		{ author_id: 'u2', body: 'Hemlig anteckning', created_at: '2026-12-18T08:00:00Z' }
	],
	...over
});

const prefs = (user_id: string) => ({
	user_id,
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 5,
	commute_mode: 'cycling',
	commute_target_min: 15,
	commute_max_min: 45,
	commute_place_ids: [],
	rent_min: 7000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12,
	time_zone: 'Europe/Stockholm'
});

/** A stand-in for the member's client: every query answers its table's rows. */
function fakeSupabase(options: { listings?: unknown[]; other?: unknown } = {}) {
	const tables: Record<string, unknown> = {
		listing: options.listings ?? [listing('b'), listing('a')],
		user_preferences: prefs('u1'),
		profile: [
			{ id: 'u1', display_name: 'Alex', email: 'alex@example.com' },
			{ id: 'u2', display_name: null, email: 'sam@example.com' }
		],
		search_area: [],
		household: null,
		finance_profile: [{ monthly_income: 43210 }],
		place: [
			{ id: 'p1', name: 'Jobbet', is_default: false },
			{ id: 'p2', name: 'Affären', is_default: true }
		],
		commute_time: [
			{ listing_id: 'a', place_id: 'p1', mode: 'cycling', minutes: 12 },
			{ listing_id: 'a', place_id: 'p2', mode: 'cycling', minutes: 3 }
		]
	};
	const query = (table: string) => {
		const chain: Record<string, unknown> = {
			then: (resolve: (value: unknown) => unknown) =>
				Promise.resolve({ data: tables[table], error: null }).then(resolve)
		};
		for (const step of ['select', 'eq', 'in', 'order', 'single', 'maybeSingle']) {
			chain[step] = () => chain;
		}
		return chain;
	};
	const rpc = (name: string) =>
		Promise.resolve(
			name === 'compare_preferences'
				? (options.other ?? { data: [prefs('u2')], error: null })
				: { data: [], error: null }
		);
	return { from: query, rpc } as never;
}

function mockModel(claims: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify({ claims }) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 400, noCache: 400, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 60, text: 60, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

afterEach(() => vi.restoreAllMocks());

describe('loadCompare', () => {
	it('keeps the picked order and shows travel times to own places only', async () => {
		const compared = await loadCompare(fakeSupabase(), 'u1', ['a', 'b']);
		expect(compared?.columns.map((c) => c.id)).toEqual(['a', 'b']);
		expect(compared?.rows.filter((r) => r.key.startsWith('travel'))).toMatchObject([
			{ key: 'travel_1', label: 'Till Jobbet (Cykel)', values: ['12 min', null] }
		]);
	});

	it("works for the reader alone when the other member's preferences fail", async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const supabase = fakeSupabase({ other: { data: null, error: { message: 'missing' } } });
		const compared = await loadCompare(supabase, 'u1', ['a', 'b']);
		expect(compared?.members).toHaveLength(1);
		expect(compared?.rows.map((r) => r.key)).not.toContain('score_other');
	});
});

describe('summarizeCompare', () => {
	it('is off without a key', async () => {
		expect(await summarizeCompare(fakeSupabase(), 'u1', ['a', 'b'], 'sv')).toEqual({
			ok: false,
			reason: 'off'
		});
	});

	it('answers claims with their rows, and sends no email, note or income', async () => {
		const { model, prompts } = mockModel([{ text: 'Hyran är lika.', row: 'rent' }]);
		const result = await summarizeCompare(fakeSupabase(), 'u1', ['a', 'b'], 'sv', { model });
		expect(result).toEqual({ ok: true, claims: [{ text: 'Hyran är lika.', row: 'rent' }] });
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain('Gatan a');
		expect(prompts[0]).not.toMatch(/example\.com|Hemlig|43210/);
	});

	it('needs two homes the member can see', async () => {
		const { model, prompts } = mockModel([]);
		const supabase = fakeSupabase({ listings: [listing('a')] });
		expect(await summarizeCompare(supabase, 'u1', ['a', 'b'], 'sv', { model })).toEqual({
			ok: false,
			reason: 'not_found'
		});
		expect(prompts).toHaveLength(0);
	});

	it('fails when no claim points to a row', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model } = mockModel([{ text: 'Köket är finast.', row: 'kitchen' }]);
		expect(await summarizeCompare(fakeSupabase(), 'u1', ['a', 'b'], 'sv', { model })).toEqual({
			ok: false,
			reason: 'failed'
		});
	});
});
