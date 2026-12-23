import type { SupabaseClient } from '@supabase/supabase-js';
import {
	convertToModelMessages,
	isStepCount,
	streamText,
	tool,
	type LanguageModel,
	type ModelMessage,
	type ToolSet
} from 'ai';
import { areaFromRow } from '#lib/area.ts';
import { isValidTimeZone } from '#lib/alerts.ts';
import { answeredActions } from '#lib/listings/ask-actions.ts';
import {
	chatHistory,
	chatInstructions,
	clipDescription,
	filterListings,
	isListingId,
	listingBrief,
	listingIdInput,
	listingPath,
	localTime,
	MAX_CHAT_STEPS,
	notesInput,
	searchInput,
	type AskListing
} from '#lib/listings/ask.ts';
import { summaryIn } from '#lib/listings/summary.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { scoreListing } from '#lib/scoring.ts';
import { aiModel, describeError } from '#lib/server/ai.ts';
import { actionApproval, actionTools } from '#lib/server/listing-actions.ts';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { textHash } from '#lib/server/listing-summary.ts';
import { loadCommute } from '#lib/server/places.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * "Ask your listings" (issue #23, spec 7.17): one streamed chat answer, with
 * tools that read the household's listings, statuses and notes, and tools that
 * suggest a change the member approves first (issue #157, `listing-actions.ts`).
 * Everything goes through the member's own client (`locals.supabase`), so
 * row-level security keeps the model to the household's data; there is no
 * admin client here. Nothing of the chat is stored.
 */

type Client = SupabaseClient<Database>;

export const FALLBACK_TIME_ZONE = 'Europe/Stockholm';
/** Listings loaded per question, like the feed. */
const LISTING_LIMIT = 500;
/** Notes one search_notes call answers with. */
const NOTE_LIMIT = 30;
/** A chat answer gives up after this long. */
export const CHAT_TIMEOUT_MS = 60_000;
/** The longest chat answer, in tokens. */
export const CHAT_MAX_OUTPUT_TOKENS = 1_500;

export type ChatData = {
	listings: AskListing[];
	/** Member names by id, for status changes and notes; never emails. */
	names: Map<string, string>;
	userId: string;
	memberName: string | null;
	timeZone: string;
	/** The member's language, for the summary's things to ask. */
	locale: string;
};

/**
 * The household's listings as the tools see them, with the member's own score,
 * loaded once per question as the member (RLS).
 */
export async function loadChatData(
	supabase: Client,
	userId: string,
	locale: string
): Promise<ChatData> {
	const [listingsResult, preferencesResult, membersResult, areasResult] = await Promise.all([
		supabase
			.from('listing')
			.select(
				`id, title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek,
				utilities_sek, balcony, garden, build_year, renovation_year, available_from,
				available_to, closes_at, contract_type, furnished, first_seen_at, removed_at,
				listing_source (source, posted_at),
				listing_status (status, viewing_at, answer_by, changed_at),
				listing_hidden (hidden_at),
				listing_summary (text_hash, summary_sv, summary_en, red_flags),
				listing_condition (text_hash, level)`
			)
			.order('first_seen_at', { ascending: false })
			.limit(LISTING_LIMIT),
		supabase.from('user_preferences').select('*').eq('user_id', userId).single(),
		supabase.from('profile').select('id, display_name'),
		supabase.from('search_area').select('id, name, center_lat, center_lng, qasa_area, landlords')
	]);
	if (listingsResult.error)
		throw new Error(`Loading listings failed: ${listingsResult.error.message}`);
	const preferences = preferencesResult.data;
	const areas = (areasResult.data ?? []).map(areaFromRow);

	// The commute factor's minutes; the score is still made without them.
	let commute: Record<string, (number | null | undefined)[]> = {};
	if (preferences) {
		try {
			commute = await loadCommute(supabase, preferences);
		} catch (error) {
			console.error('Loading commute times for the chat failed', error);
		}
	}

	const now = new Date();
	const listings: AskListing[] = listingsResult.data.map((row) => {
		const status = currentStatus(row.listing_status);
		const summary =
			row.listing_summary && row.listing_summary.text_hash === textHash(row.title, row.description)
				? summaryIn(row.listing_summary, locale).text
				: null;
		const score = preferences
			? scoreListing(
					{
						...row,
						sources: row.listing_source,
						condition: conditionFor(row.listing_condition, row.title, row.description),
						commute: commute[row.id] ?? null
					},
					preferences,
					areas,
					now
				).score
			: null;
		return {
			id: row.id,
			title: row.title,
			description: row.description,
			address: row.address,
			area: row.area,
			type: row.type,
			rooms: row.rooms,
			size_m2: row.size_m2,
			rent_sek: row.rent_sek,
			utilities_sek: row.utilities_sek,
			balcony: row.balcony,
			garden: row.garden,
			furnished: row.furnished,
			contract_type: row.contract_type,
			available_from: row.available_from,
			available_to: row.available_to,
			closes_at: row.closes_at,
			first_seen_at: row.first_seen_at,
			removed_at: row.removed_at,
			status: status?.status ?? 'new',
			viewing_at: status?.viewing_at ?? null,
			answer_by: status?.answer_by ?? null,
			hidden: row.listing_hidden !== null,
			score,
			summary,
			sources: [...new Set(row.listing_source.map((s) => s.source))]
		};
	});

	const members = membersResult.data ?? [];
	const names = new Map(members.map((p) => [p.id, p.display_name?.trim() || 'other member']));
	const memberName = members.find((p) => p.id === userId)?.display_name?.trim() || null;
	if (memberName) names.set(userId, `${memberName} (you)`);
	else names.set(userId, 'you');

	const zone = preferences?.time_zone;
	return {
		listings,
		names,
		userId,
		memberName,
		locale,
		timeZone: zone && isValidTimeZone(zone) ? zone : FALLBACK_TIME_ZONE
	};
}

function nameOf(data: ChatData, id: string | null): string {
	return (id && data.names.get(id)) || 'a former member';
}

/** The tools the model looks things up with. Each reads as the member; none writes. */
export function chatTools(supabase: Client, data: ChatData) {
	const known = new Set(data.listings.map((l) => l.id));
	return {
		search_listings: tool({
			description:
				"Find the household's listings by place, size, rent, features, status, viewing day and text. Answers with the matches (best score first by default) and how many matched in all.",
			inputSchema: searchInput,
			execute: (input) => {
				const { total, listings } = filterListings(data.listings, input, data.timeZone);
				return {
					total,
					shown: listings.length,
					listings: listings.map((l) => listingBrief(l, data.timeZone))
				};
			}
		}),
		get_listing: tool({
			description:
				"One listing in full: its text, the AI summary's things to ask the landlord about, the household's status history (who and when) and their notes.",
			inputSchema: listingIdInput,
			execute: async ({ id }) => {
				if (!isListingId(id) || !known.has(id)) return { error: 'No such listing' };
				const listing = data.listings.find((l) => l.id === id)!;
				const [historyResult, notesResult, summaryResult] = await Promise.all([
					supabase
						.from('listing_status')
						.select('status, viewing_at, answer_by, changed_by, changed_at')
						.eq('listing_id', id)
						.order('changed_at'),
					supabase
						.from('listing_note')
						.select('author_id, body, created_at')
						.eq('listing_id', id)
						.order('created_at'),
					supabase
						.from('listing_summary')
						.select('text_hash, summary_sv, summary_en, red_flags')
						.eq('listing_id', id)
						.maybeSingle()
				]);
				const summary =
					summaryResult.data &&
					summaryResult.data.text_hash === textHash(listing.title, listing.description)
						? summaryIn(summaryResult.data, data.locale)
						: null;
				return {
					...listingBrief(listing, data.timeZone),
					description: clipDescription(listing.description),
					available_to: listing.available_to,
					things_to_ask: summary?.flags.map((flag) => flag.text) ?? [],
					status_history: (historyResult.data ?? []).map((change) => ({
						status: change.status,
						viewing: change.viewing_at ? localTime(change.viewing_at, data.timeZone) : null,
						answer_by: change.answer_by,
						by: nameOf(data, change.changed_by),
						at: localTime(change.changed_at, data.timeZone)
					})),
					notes: (notesResult.data ?? []).map((note) => ({
						by: nameOf(data, note.author_id),
						at: localTime(note.created_at, data.timeZone),
						text: note.body
					}))
				};
			}
		}),
		search_notes: tool({
			description:
				"Search the notes the household wrote on its listings. Answers with each matching note, who wrote it, when, and the listing's title and link.",
			inputSchema: notesInput,
			execute: async ({ text }) => {
				const words = text
					.toLocaleLowerCase('sv')
					.split(/\s+/)
					.filter((word) => word.length > 0);
				const { data: notes, error } = await supabase
					.from('listing_note')
					.select('listing_id, author_id, body, created_at')
					.order('created_at', { ascending: false })
					.limit(500);
				if (error) {
					console.error('Searching notes for the chat failed', error.message);
					return { error: 'Notes could not be read' };
				}
				const byId = new Map(data.listings.map((l) => [l.id, l]));
				const matches = notes.filter((note) => {
					const body = note.body.toLocaleLowerCase('sv');
					return words.every((word) => body.includes(word));
				});
				return {
					total: matches.length,
					notes: matches.slice(0, NOTE_LIMIT).map((note) => ({
						listing: byId.get(note.listing_id)?.title ?? null,
						link: listingPath(note.listing_id),
						by: nameOf(data, note.author_id),
						at: localTime(note.created_at, data.timeZone),
						text: note.body
					}))
				};
			}
		})
	} satisfies ToolSet;
}

/**
 * The chat the page sent, for the model: it ends with a question, or with the
 * member's answers to the changes the last answer suggested. Those go along
 * with what came of them, so the model can go on from there. Null when it is
 * neither.
 */
export async function chatMessages(messages: unknown): Promise<ModelMessage[] | null> {
	const answered = answeredActions(messages);
	if (!answered) return chatHistory(messages);
	const history = chatHistory((messages as unknown[]).slice(0, -1));
	if (!history) return null;
	try {
		return [...history, ...(await convertToModelMessages([answered]))];
	} catch (error) {
		console.error('Reading the answered chat actions failed', describeError(error));
		return null;
	}
}

export type ChatRequest = {
	supabase: Client;
	data: ChatData;
	messages: ModelMessage[];
	now?: Date;
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
	abortSignal?: AbortSignal;
};

/**
 * Streams one answer. Null when AI is not set up. The model is the small tier:
 * the tools do the looking up, the model only words the answer.
 */
export function streamListingChat(request: ChatRequest) {
	const model = request.model ?? aiModel('small');
	if (!model) return null;
	const tools = { ...chatTools(request.supabase, request.data), ...actionTools };
	const result = streamText({
		model,
		instructions: chatInstructions({
			locale: request.data.locale,
			now: request.now ?? new Date(),
			timeZone: request.data.timeZone,
			memberName: request.data.memberName,
			listingCount: request.data.listings.filter((l) => !l.removed_at).length
		}),
		messages: request.messages,
		tools,
		toolApproval: actionApproval(request.data),
		stopWhen: isStepCount(MAX_CHAT_STEPS),
		timeout: CHAT_TIMEOUT_MS,
		maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
		maxRetries: 1,
		abortSignal: request.abortSignal,
		onError: ({ error }) => console.error('AI listing-chat failed:', describeError(error))
	});
	return { result, tools };
}
