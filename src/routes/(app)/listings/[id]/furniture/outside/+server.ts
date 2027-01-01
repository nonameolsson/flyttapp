import { error, json } from '@sveltejs/kit';
import { isPlaceKnown } from '#lib/outside.ts';
import { loadOutside } from '#lib/server/outside.ts';
import type { RequestHandler } from './$types';

/** Two servers are asked the first time; afterwards it is saved. */
export const config = { maxDuration: 60 };

/** What is outside the home's windows in 3D (spec 7.21). The page asks once it can be shown. */
export const GET: RequestHandler = async ({ locals, params, setHeaders }) => {
	if (!locals.user) error(401, 'Not signed in');
	// Row-level security: only a home of the member's own household is found.
	const { data: home } = await locals.supabase
		.from('listing')
		.select('id, address, lat, lng')
		.eq('id', params.id)
		.maybeSingle();
	if (!home) error(404, 'Not found');
	const { id, lat, lng } = home;
	if (lat === null || lng === null || !isPlaceKnown(home)) return json({ status: 'unplaced' });
	const answer = await loadOutside(locals.supabase, { id, lat, lng });
	setHeaders({ 'cache-control': 'private, no-store' });
	return json(answer);
};
