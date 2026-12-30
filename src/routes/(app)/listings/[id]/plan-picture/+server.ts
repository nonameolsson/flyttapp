import { error } from '@sveltejs/kit';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { planPicture } from '#lib/server/plan-picture.ts';
import type { RequestHandler } from './$types';

/**
 * One of the home's PDF floor plans as a picture (spec 7.2), named by its
 * address in the ad. The browser keeps it: a plan at an address never changes.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Not signed in');
	// Row-level security: only a home of the member's own household is found.
	const { data: listing } = await locals.supabase
		.from('listing')
		.select('id, listing_source (floor_plans:raw_payload->floorPlans)')
		.eq('id', params.id)
		.maybeSingle();
	const plan =
		listing &&
		floorPlansOf(listing.id, listing.listing_source).find(
			({ kind, url: address }) => kind === 'pdf' && address === url.searchParams.get('plan')
		);
	if (!plan) error(404, 'Not found');
	const picture = await planPicture(plan.url);
	if (!picture) error(502, 'The floor plan could not be fetched');
	return new Response(picture as Uint8Array<ArrayBuffer>, {
		headers: {
			'content-type': 'image/png',
			'cache-control': 'private, max-age=2592000, immutable'
		}
	});
};
