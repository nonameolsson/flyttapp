import { json } from '@sveltejs/kit';
import { searchTownsForVisitor } from '#lib/server/visitor-towns.ts';
import { townQuery } from '#lib/towns.ts';
import type { RequestHandler } from './$types';

/** The public page's town search (spec 7.22): up to eight towns, and who the app reads there. */
export const GET: RequestHandler = async ({ url }) => {
	const query = townQuery(url.searchParams.get('q') ?? '');
	if (query.length < 2) return json([]);
	try {
		return json(await searchTownsForVisitor(query), {
			// The same for everyone, so Vercel answers most of them itself.
			headers: { 'cache-control': 'public, max-age=3600, s-maxage=86400' }
		});
	} catch (error) {
		console.error('Searching towns for a visitor failed', error);
		return json({ error: 'search_failed' }, { status: 500 });
	}
};
