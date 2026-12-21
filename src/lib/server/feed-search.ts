import type { LanguageModel } from 'ai';
import {
	fromModel,
	MAX_SEARCH_CHARS,
	ruleQuery,
	searchInstructions,
	searchSchema,
	type FeedQuery
} from '#lib/listings/feed-search.ts';
import { generateStructured } from './ai.ts';

/** A search answers quickly or falls back to the rules; the member is waiting. */
export const SEARCH_TIMEOUT_MS = 15_000;
/** The answer is a small filter object. */
export const SEARCH_MAX_OUTPUT_TOKENS = 600;

export type InterpretedSearch = {
	query: FeedQuery;
	/** Parts of the text that no filter could hold, to show as not used. */
	unused: string[];
	/** Who read the text: the model, or the rules when AI is off or failed. */
	by: 'ai' | 'rules';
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
	if (options.useAi) {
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
	}
	return { ...ruleQuery(text), by: 'rules' };
}
