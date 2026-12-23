import type { SupabaseClient } from '@supabase/supabase-js';
import { simulateReadableStream } from 'ai';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import type { Database, UserPreferences } from '#lib/supabase/database.types.ts';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { chatTools, loadChatData, streamListingChat, type ChatData } from './listing-chat.ts';
import { textHash } from './listing-summary.ts';

const USER = '00000000-0000-4000-8000-00000000000a';
const OTHER = '00000000-0000-4000-8000-00000000000b';
const LISTING = '00000000-0000-4000-8000-000000000001';

const preferences = {
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0,
	rent_min: 6000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12,
	commute_mode: 'driving',
	commute_place_ids: [],
	time_zone: 'Europe/Stockholm'
} as unknown as UserPreferences;

const description = 'Ljus trea med balkong mot havet. Diskmaskin finns.';

/** Rows per table, as RLS would let the member read them. */
const tables: Record<string, unknown[]> = {
	listing: [
		{
			id: LISTING,
			title: 'Trea vid hamnen',
			description,
			address: 'Hamngatan 1',
			area: 'Simrishamn',
			lat: null,
			lng: null,
			type: 'apartment',
			rooms: 3,
			size_m2: 70,
			rent_sek: 8500,
			utilities_sek: null,
			balcony: true,
			garden: null,
			build_year: null,
			renovation_year: null,
			available_from: '2027-02-01',
			available_to: null,
			closes_at: null,
			contract_type: 'first_hand',
			furnished: false,
			first_seen_at: '2026-12-20T08:00:00Z',
			removed_at: null,
			listing_source: [{ source: 'qasa', posted_at: null }],
			listing_status: [
				{ status: 'saved', viewing_at: null, answer_by: null, changed_at: '2026-12-20T09:00:00Z' },
				{
					status: 'viewing_booked',
					viewing_at: '2026-12-23T14:00:00Z',
					answer_by: null,
					changed_at: '2026-12-20T10:00:00Z'
				}
			],
			listing_hidden: null,
			listing_summary: {
				text_hash: textHash('Trea vid hamnen', description),
				summary_sv: 'Ljus trea vid hamnen med balkong.',
				summary_en: 'Bright three-room flat by the harbour with a balcony.',
				red_flags: [{ sv: 'Hyran inkluderar?', en: 'What does the rent include?', quote: null }]
			}
		}
	],
	user_preferences: [preferences],
	profile: [
		{ id: USER, display_name: 'Alex' },
		{ id: OTHER, display_name: 'Sam' }
	],
	search_area: [],
	listing_status: [
		{
			status: 'saved',
			viewing_at: null,
			answer_by: null,
			changed_by: OTHER,
			changed_at: '2026-12-20T09:00:00Z'
		}
	],
	listing_note: [
		{
			listing_id: LISTING,
			author_id: OTHER,
			body: 'Ingen parkering ingår.',
			created_at: '2026-12-20T11:00:00Z'
		}
	]
};

/** A stand-in for the member's Supabase client: every query answers its table's rows. */
function fakeClient(): SupabaseClient<Database> {
	const from = (table: string) => {
		const rows = tables[table] ?? [];
		const result = { data: rows, error: null };
		const builder: Record<string, unknown> = {
			select: () => builder,
			eq: () => builder,
			order: () => builder,
			limit: () => builder,
			single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
			maybeSingle: () =>
				Promise.resolve({
					data: table === 'listing_summary' ? null : (rows[0] ?? null),
					error: null
				}),
			then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve)
		};
		return builder;
	};
	return {
		from,
		rpc: () => Promise.resolve({ data: [], error: null })
	} as unknown as SupabaseClient<Database>;
}

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 5, text: 5, reasoning: undefined }
};

describe('loadChatData', () => {
	it('scores listings, reads the current status and names members without emails', async () => {
		const data = await loadChatData(fakeClient(), USER, 'en');
		expect(data.listings).toHaveLength(1);
		const [listing] = data.listings;
		expect(listing.status).toBe('viewing_booked');
		expect(listing.viewing_at).toBe('2026-12-23T14:00:00Z');
		expect(listing.summary).toBe('Bright three-room flat by the harbour with a balcony.');
		expect(listing.score).toEqual(expect.any(Number));
		expect(data.names.get(USER)).toBe('Alex (you)');
		expect(data.names.get(OTHER)).toBe('Sam');
		expect(data.timeZone).toBe('Europe/Stockholm');
	});
});

describe('chatTools', () => {
	async function tools() {
		const supabase = fakeClient();
		const data: ChatData = await loadChatData(supabase, USER, 'sv');
		return chatTools(supabase, data);
	}
	const options = { toolCallId: 't', messages: [] } as never;

	it('searches with filters and links each listing', async () => {
		const { search_listings } = await tools();
		const found = await search_listings.execute(
			{ rooms_min: 3, balcony: true, viewing_from: '2026-12-21', viewing_to: '2026-12-27' },
			options
		);
		expect(found).toMatchObject({
			total: 1,
			listings: [{ id: LISTING, link: `/listings/${LISTING}`, viewing: '2026-12-23 15:00' }]
		});
		const none = await search_listings.execute({ garden: true }, options);
		expect(none).toMatchObject({ total: 0, listings: [] });
	});

	it('reads one listing with its history and notes, by name', async () => {
		const { get_listing } = await tools();
		const listing = await get_listing.execute({ id: LISTING }, options);
		expect(listing).toMatchObject({
			description,
			status_history: [{ status: 'saved', by: 'Sam' }],
			notes: [{ by: 'Sam', text: 'Ingen parkering ingår.' }]
		});
	});

	it('refuses an id that is not one of the household listings', async () => {
		const { get_listing } = await tools();
		expect(
			await get_listing.execute({ id: '00000000-0000-4000-8000-000000000999' }, options)
		).toEqual({ error: 'No such listing' });
		expect(await get_listing.execute({ id: "x' or 1=1" }, options)).toEqual({
			error: 'No such listing'
		});
	});

	it('searches notes', async () => {
		const { search_notes } = await tools();
		expect(await search_notes.execute({ text: 'parkering' }, options)).toMatchObject({
			total: 1,
			notes: [{ listing: 'Trea vid hamnen', link: `/listings/${LISTING}`, by: 'Sam' }]
		});
		expect(await search_notes.execute({ text: 'balkong' }, options)).toMatchObject({ total: 0 });
	});
});

describe('streamListingChat', () => {
	it('is off without a key', async () => {
		const supabase = fakeClient();
		const data = await loadChatData(supabase, USER, 'sv');
		expect(
			streamListingChat({ supabase, data, messages: [{ role: 'user', content: 'Hej' }] })
		).toBeNull();
	});

	it('calls a tool, then streams an answer from what it found', async () => {
		const supabase = fakeClient();
		const data = await loadChatData(supabase, USER, 'sv');
		let call = 0;
		const model = new MockLanguageModelV4({
			doStream: () => {
				call += 1;
				const chunks: LanguageModelV4StreamPart[] =
					call === 1
						? [
								{
									type: 'tool-call' as const,
									toolCallId: 'call-1',
									toolName: 'search_listings',
									input: JSON.stringify({ balcony: true })
								},
								{
									type: 'finish' as const,
									finishReason: { unified: 'tool-calls' as const, raw: undefined },
									usage
								}
							]
						: [
								{ type: 'text-start' as const, id: 'text-1' },
								{
									type: 'text-delta' as const,
									id: 'text-1',
									delta: `[Trea vid hamnen](/listings/${LISTING}) har balkong.`
								},
								{ type: 'text-end' as const, id: 'text-1' },
								{
									type: 'finish' as const,
									finishReason: { unified: 'stop' as const, raw: undefined },
									usage
								}
							];
				return Promise.resolve({ stream: simulateReadableStream({ chunks }) });
			}
		});

		const chat = streamListingChat({
			supabase,
			data,
			messages: [{ role: 'user', content: 'Vilka har balkong?' }],
			model,
			now: new Date('2026-12-21T12:00:00Z')
		})!;
		expect(await chat.result.text).toBe(`[Trea vid hamnen](/listings/${LISTING}) har balkong.`);
		const steps = await chat.result.steps;
		expect(steps[0].toolResults[0]).toMatchObject({
			toolName: 'search_listings',
			output: { total: 1, listings: [{ id: LISTING }] }
		});
		// The instructions ask for Swedish and give the household's time.
		const firstCall = model.doStreamCalls[0];
		expect(JSON.stringify(firstCall.prompt)).toContain('Answer in Swedish');
		expect(JSON.stringify(firstCall.prompt)).toContain('2026-12-21 13:00');
	});
});
