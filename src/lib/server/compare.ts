import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import { areaFromRow } from '#lib/area.ts';
import { detectDeposit, detectIncluded } from '#lib/costs.ts';
import { offerRulesFor } from '#lib/landlord-notes.ts';
import { checkedForSigns } from '#lib/listings/ai-signs.ts';
import { listingName } from '#lib/listings/labels.ts';
import { signsLooked } from '#lib/listings/signing.ts';
import {
	compareRows,
	compareScores,
	type CompareMember,
	type CompareTravel
} from '#lib/listings/compare-rows.ts';
import {
	compareInstructions,
	comparePrompt,
	compareSchema,
	normalizeClaims,
	summaryRows,
	type CompareClaim
} from '#lib/listings/compare-summary.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { listingSigns, openSigns } from '#lib/listings/warning-signs.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { splitRatings } from '#lib/ratings.ts';
import { aiEnabled, aiSwitchedOn, generateStructured } from '#lib/server/ai.ts';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { textHash } from '#lib/server/listing-summary.ts';
import { loadMoney } from '#lib/server/money.ts';
import { loadCommute } from '#lib/server/places.ts';
import type { Database, Language, TravelMode } from '#lib/supabase/database.types.ts';

/**
 * Two or three listings side by side (spec 7.3), and the AI summary of what
 * sets them apart (issue #161). Everything is read as the member (RLS); the
 * other member's scoring preferences come from `compare_preferences()`, and
 * their ratings only once this member has rated too, or was not there (`listing_ratings()`).
 */

type Client = SupabaseClient<Database>;

/** The most travel rows in the table: places times modes add up. */
const MAX_TRAVEL_ROWS = 6;

type CommutePrefs = { commute_mode: TravelMode; commute_place_ids: string[] };

/**
 * Travel times to the places the members' commute factor counts (spec 6): the
 * ones they chose, or all of the household's own, by each member's mode.
 */
async function loadTravel(
	supabase: Client,
	ids: string[],
	members: CommutePrefs[]
): Promise<CompareTravel[]> {
	const [places, times] = await Promise.all([
		supabase.from('place').select('id, name, is_default').eq('hidden', false).order('created_at'),
		supabase
			.from('commute_time')
			.select('listing_id, place_id, mode, minutes')
			.in('listing_id', ids)
	]);
	if (places.error || times.error) {
		console.error(
			'Loading travel times to compare failed',
			places.error?.message ?? times.error?.message
		);
		return [];
	}

	const travel: CompareTravel[] = [];
	const seen = new Set<string>();
	for (const { commute_mode: mode, commute_place_ids: chosen } of members) {
		for (const place of places.data) {
			const counts = chosen.length > 0 ? chosen.includes(place.id) : !place.is_default;
			const key = `${place.id} ${mode}`;
			if (!counts || seen.has(key)) continue;
			seen.add(key);
			const minutes = ids.map((id) => {
				const time = times.data.find(
					(t) => t.listing_id === id && t.place_id === place.id && t.mode === mode
				);
				return time ? (time.minutes === null ? null : Number(time.minutes)) : undefined;
			});
			// Nothing computed yet: a row without a single value helps no one.
			if (minutes.some((value) => value !== undefined)) {
				travel.push({ place: place.name, mode, minutes });
			}
		}
	}
	return travel.slice(0, MAX_TRAVEL_ROWS);
}

/** The compare page's homes and rows, or null when they could not be loaded. */
export async function loadCompare(
	supabase: Client,
	userId: string,
	ids: string[],
	now = new Date()
) {
	const [
		listingsResult,
		preferencesResult,
		otherResult,
		membersResult,
		areasResult,
		money,
		ratings
	] = await Promise.all([
		// RLS keeps this to the household's own listings.
		supabase
			.from('listing')
			.select(
				`id, title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek,
				utilities_sek, balcony, garden, build_year, renovation_year, available_from,
				available_to, contract_type, closes_at, first_seen_at,
				listing_source (source, posted_at), listing_image (url, position),
				listing_status (status, viewing_at, answer_by, changed_at),
				listing_note (author_id, body, created_at),
				listing_condition (text_hash, level),
				listing_summary (text_hash, warning_signs),
				scam_flag (sign)`
			)
			.in('id', ids),
		supabase.from('user_preferences').select('*').eq('user_id', userId).single(),
		supabase.rpc('compare_preferences'),
		supabase.from('profile').select('id, display_name, email'),
		supabase
			.from('search_area')
			.select('id, name, center_lat, center_lng, qasa_area, landlords')
			.order('created_at'),
		loadMoney(supabase),
		// Ratings after a viewing (spec 7.15); the other member's values only
		// once this member has rated.
		supabase.rpc('listing_ratings', { p_listings: ids })
	]);

	if (listingsResult.error || areasResult.error || !preferencesResult.data) {
		console.error(
			'Loading listings to compare failed',
			listingsResult.error ?? areasResult.error ?? preferencesResult.error
		);
		return null;
	}
	// Without these the table still works for the reader alone.
	if (ratings.error) console.error('Loading ratings failed', ratings.error.message);
	if (otherResult.error) {
		console.error("Loading the other member's preferences failed", otherResult.error.message);
	}

	const mine = preferencesResult.data;
	const profiles = new Map((membersResult.data ?? []).map((p) => [p.id, p]));
	const others = otherResult.data ?? [];

	const byId = new Map(listingsResult.data.map((row) => [row.id, row]));
	const found = ids.flatMap((id) => byId.get(id) ?? []);
	const foundIds = found.map((row) => row.id);

	const [travel, ...commutes] = await Promise.all([
		loadTravel(supabase, foundIds, [mine, ...others]),
		...[mine, ...others].map((prefs) => loadCommute(supabase, prefs, foundIds))
	]);
	const members: CompareMember[] = [
		{ name: null, prefs: mine, commute: commutes[0] },
		...others.map((prefs, i) => ({
			// Never the email address: the name is also sent to the AI provider.
			name: profiles.get(prefs.user_id)?.display_name || m.compare_other_member(),
			prefs,
			commute: commutes[i + 1]
		}))
	];

	const listings = found.map((row) => {
		const text = `${row.title ?? ''}\n${row.description ?? ''}`;
		const status = currentStatus(row.listing_status);
		// Warning signs (spec 7.9), as the feed reads them: the rent is not compared here.
		const sources = row.listing_source.map((source) => source.source);
		const summary = row.listing_summary;
		const signs = listingSigns({
			title: row.title,
			description: row.description,
			sources,
			ai: summary?.text_hash === textHash(row.title, row.description) ? summary.warning_signs : null
		});
		return {
			...row,
			warnings: {
				signs: openSigns(signs, row.scam_flag).map((sign) => sign.kind),
				flagged: row.scam_flag.some((flag) => flag.sign === null),
				looked: signsLooked(checkedForSigns(sources), row.description)
			},
			sources: row.listing_source,
			condition: conditionFor(row.listing_condition, row.title, row.description),
			included: detectIncluded(text),
			deposit: detectDeposit(text),
			status: status?.status ?? ('new' as const),
			viewingAt: status?.viewing_at ?? null,
			...(status?.status === 'offered' && {
				answerBy: status.answer_by,
				refusal:
					offerRulesFor(
						row.listing_source.map((source) => source.source),
						getLocale()
					).refusal?.text ?? m.compare_refusal_ask()
			}),
			ratings: splitRatings((ratings.data ?? []).filter((r) => r.listing_id === row.id))
		};
	});

	const input = {
		listings,
		members,
		travel,
		areas: areasResult.data.map(areaFromRow),
		costs: money.costs,
		timeZone: mine.time_zone,
		now
	};
	const scores = compareScores(input);
	return {
		columns: found.map((row) => ({
			id: row.id,
			name: listingName(row),
			area: row.area,
			image: [...row.listing_image].sort((a, b) => a.position - b.position)[0]?.url ?? null,
			// Newest first; the page shows the latest two.
			notes: [...row.listing_note]
				.sort((a, b) => b.created_at.localeCompare(a.created_at))
				.map((note) => {
					const author = note.author_id ? profiles.get(note.author_id) : undefined;
					return { body: note.body, author: author ? author.display_name || author.email : null };
				})
		})),
		rows: listings.length > 0 ? compareRows(input, scores) : [],
		members,
		scores
	};
}

/** Whether to offer the summary at all: AI is set up and switched on. */
export async function compareSummaryAvailable(supabase: Client): Promise<boolean> {
	return aiEnabled() && (await aiSwitchedOn(supabase));
}

export type CompareSummaryResult =
	| { ok: true; claims: CompareClaim[] }
	| {
			ok: false;
			/** off: no key or switched off; not_found: fewer than two homes; failed: the call or its answer failed. */
			reason: 'off' | 'not_found' | 'failed';
	  };

/**
 * Asks the large model for the differences that matter, once per tap; nothing
 * is stored. What goes to the AI provider (spec 10): the table's rows without
 * status and viewing, each member's weights, rent limit, rooms, move-in date
 * and travel limits, and the other member's display name. Never notes, rating
 * comments, emails or finances.
 */
export async function summarizeCompare(
	supabase: Client,
	userId: string,
	ids: string[],
	language: Language,
	options: { model?: LanguageModel } = {}
): Promise<CompareSummaryResult> {
	if (!options.model && !(await compareSummaryAvailable(supabase)))
		return { ok: false, reason: 'off' };

	const compared = await loadCompare(supabase, userId, ids);
	if (!compared) return { ok: false, reason: 'failed' };
	if (compared.columns.length < 2) return { ok: false, reason: 'not_found' };

	const rows = summaryRows(compared.rows);
	const result = await generateStructured({
		task: 'compare-summary',
		schema: compareSchema(rows),
		instructions: compareInstructions(language),
		prompt: comparePrompt({
			homes: compared.columns.map((column) => column.name),
			rows,
			members: compared.members,
			scores: compared.scores
		}),
		tier: 'large',
		maxOutputTokens: 1_500,
		model: options.model
	});
	if (!result.ok) return { ok: false, reason: result.reason === 'unavailable' ? 'off' : 'failed' };
	const claims = normalizeClaims(result.output.claims, rows);
	return claims.length > 0 ? { ok: true, claims } : { ok: false, reason: 'failed' };
}
