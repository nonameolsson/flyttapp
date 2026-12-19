import { json } from '@sveltejs/kit';
import { townFromRow, townQuery } from '#lib/towns.ts';
import type { RequestHandler } from './$types';

/**
 * The town picker's search (spec 7.10): up to eight Swedish towns matching
 * ?q=, from search_towns(). Behind login like every page outside the public
 * paths; the town list is the same for every household.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const query = townQuery(url.searchParams.get('q') ?? '');
	if (query === '') return json([]);

	const { data, error } = await locals.supabase.rpc('search_towns', { p_query: query });
	if (error) {
		console.error('Searching towns failed', error.message);
		return json({ error: 'search_failed' }, { status: 500 });
	}
	return json(data.map(townFromRow), {
		headers: { 'cache-control': 'private, max-age=3600' }
	});
};
