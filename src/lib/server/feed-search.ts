import type { SupabaseClient } from '@supabase/supabase-js';
import type { LanguageModel } from 'ai';
import {
	fromModel,
	guessWords,
	listingSearchText,
	MAX_SEARCH_CHARS,
	ruleQuery,
	searchInstructions,
	searchSchema,
	wordsMatch,
	type FeedQuery,
	type SearchReader
} from '#lib/listings/feed-search.ts';
import { FEED_LISTING_LIMIT } from '#lib/listings/feed.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { generateStructured } from './ai.ts';

/**
 * A search answers quickly or falls back to the rules: the member is
 * waiting on the feed, where decisions take seconds.
 */
export const SEARCH_TIMEOUT_MS = 6_000;
/** The answer is a small filter object. */
export const SEARCH_MAX_OUTPUT_TOKENS = 600;

export type InterpretedSearch = {
	query: FeedQuery;
	/** Parts of the text that no filter could hold, to show as not used. */
	unused: string[];
	/** The model; the rules because AI is off (no key, or switched off under Admin > AI); or the rules because the call failed. */
	by: SearchReader;
};

/**
 * Reads a member's search on the feed into filters (issue #155, spec 7.2).
 * Only the text and today's date are sent to the model, never listing data.
 * Without AI, or when the call fails, the rules read the same text, so the
 * search always answers.
 */
export async function interpretSearch(options: {
	text: string;
	/** YYYY-MM-DD in the member's time zone, for "move in by March". */
	today: string;
	/** False when AI is not set up or switched off under Admin > AI. */
	useAi: boolean;
	/** For tests: a mock model instead of the configured one. */
	model?: LanguageModel;
}): Promise<InterpretedSearch> {
	const text = options.text.trim().slice(0, MAX_SEARCH_CHARS);
	if (!options.useAi) return { ...ruleQuery(text), by: 'off' };
	const result = await generateStructured({
		task: 'feed-search',
		schema: searchSchema,
		instructions: searchInstructions(options.today),
		prompt: `The member's search:\n"""\n${text}\n"""`,
		tier: 'small',
		timeoutMs: SEARCH_TIMEOUT_MS,
		maxOutputTokens: SEARCH_MAX_OUTPUT_TOKENS,
		model: options.model
	});
	if (result.ok) return { ...fromModel(result.output), by: 'ai' };
	// No key counts as off; anything else is a failure the member should know about.
	return { ...ruleQuery(text), by: result.reason === 'unavailable' ? 'off' : 'failed' };
}

/**
 * The household's listings whose text has every word, read as the member
 * (RLS), so a search's words filter the feed without loading it again. It
 * reads the same newest listings the feed shows (FEED_LISTING_LIMIT), so a
 * word never matches a listing the feed lacks. A word with one wrong letter is
 * read as the street or place it is close to, and `guessed` says so. `ids` is
 * null when the listings could not be read; the words then filter nothing.
 */
export async function matchWords(
	supabase: SupabaseClient<Database>,
	words: readonly string[]
): Promise<{
	ids: string[] | null;
	words: string[];
	guessed: { from: string; to: string }[];
}> {
	if (words.length === 0) return { ids: [], words: [], guessed: [] };
	const listings = () =>
		supabase
			.from('listing')
			.select(
				`id, title, description, address, area, listing_summary (summary_sv, summary_en),
				listing_status (status)`
			)
			.order('first_seen_at', { ascending: false })
			.limit(FEED_LISTING_LIMIT);
	const [live, removed] = await Promise.all([
		listings().is('removed_at', null),
		// The saved view also has followed homes whose ad is gone.
		listings().not('removed_at', 'is', null).not('listing_status', 'is', null)
	]);
	if (live.error) {
		console.error('Matching search words failed', live.error.message);
		return { ids: null, words: [...words], guessed: [] };
	}
	const data = [...live.data, ...(removed.data ?? [])];
	const texts = data.map(listingSearchText);
	const read = guessWords(
		words,
		texts,
		data.flatMap((row) => [row.address, row.area])
	);
	return {
		ids: data.filter((_, i) => wordsMatch(texts[i], read.words)).map((row) => row.id),
		...read
	};
}
