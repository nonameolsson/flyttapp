import { error } from '@sveltejs/kit';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { pictureInfo } from '#lib/plan-reading.ts';
import { MAX_PICTURE_BYTES, planPicture } from '#lib/server/plan-picture.ts';
import type { RequestHandler } from './$types';

/**
 * One of the home's floor plans as a picture, also when it is a PDF (spec 7.2), named by
 * its address in the ad. From here and not from the ad's own site, a page may also read the
 * picture's colours (spec 7.21). The browser keeps it: a plan at an address never changes.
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
			({ url: address }) => address === url.searchParams.get('plan')
		);
	if (!plan) error(404, 'Not found');
	const picture = await planPicture(plan.url);
	// Only what is known to be a picture is passed on, and never more than Vercel allows.
	const info = picture && picture.byteLength <= MAX_PICTURE_BYTES ? pictureInfo(picture) : null;
	if (!picture || !info) error(502, 'The floor plan could not be fetched');
	return new Response(picture as Uint8Array<ArrayBuffer>, {
		headers: {
			'content-type': info.mediaType,
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=2592000, immutable'
		}
	});
};
