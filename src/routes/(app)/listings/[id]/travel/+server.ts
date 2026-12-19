import { error, json } from '@sveltejs/kit';
import { loadListingTravel } from '#lib/server/places.ts';
import type { RequestHandler } from './$types';

/**
 * One listing's travel times (spec 7.8), for the map's sheet. RLS limits it
 * to the member's own household; missing times are computed first.
 */
export const GET: RequestHandler = async ({ locals, params }) => {
	const { data: listing, error: loadError } = await locals.supabase
		.from('listing')
		.select('id, lat, lng')
		.eq('id', params.id)
		.maybeSingle();
	if (loadError && loadError.code !== '22P02') {
		console.error('Loading listing for travel times failed', loadError.message);
		error(500, 'Listing could not be loaded');
	}
	if (!listing) error(404, 'Not found');
	return json(await loadListingTravel(locals.supabase, listing), {
		headers: { 'cache-control': 'private, max-age=60' }
	});
};
