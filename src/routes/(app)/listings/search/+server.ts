import { error, json } from '@sveltejs/kit';
import { dayIn } from '#lib/listings/ask.ts';
import { MAX_SEARCH_CHARS } from '#lib/listings/feed-search.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { interpretSearch, matchWords } from '#lib/server/feed-search.ts';
import type { RequestHandler } from './$types';

/**
 * Reads a search on the feed into filters (issue #155, spec 7.2). Answers
 * `{ query, unused, by, wordMatches, guessed }`; the page applies the filters itself.
 * With AI off the rules answer, so the search works either way.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Not signed in');

	const body = (await request.json().catch(() => null)) as { q?: unknown } | null;
	const text = typeof body?.q === 'string' ? body.q.trim() : '';
	if (!text || text.length > MAX_SEARCH_CHARS) error(400, 'search_invalid');

	const [useAi, preferences] = await Promise.all([
		aiEnabled() ? aiSwitchedOn(locals.supabase) : Promise.resolve(false),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user.id)
			.single()
	]);
	const today = dayIn(new Date().toISOString(), preferences.data?.time_zone ?? 'Europe/Stockholm');

	const search = await interpretSearch({ text, today, useAi });
	// The words' matches come with the answer, so the feed needs no reload.
	if (search.query.words.length === 0) return json({ ...search, wordMatches: null, guessed: [] });
	const { ids, words, guessed } = await matchWords(locals.supabase, search.query.words);
	return json({ ...search, query: { ...search.query, words }, wordMatches: ids, guessed });
};
