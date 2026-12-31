import { error, json } from '@sveltejs/kit';
import { parseRooms } from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { savedReading } from '#lib/plan-reading.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { ensureMaterials, materialPhotos } from '#lib/server/plan-materials.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/** Fetching the drawing, looking for the photos and one model call. */
export const config = { maxDuration: 90 };

/**
 * Has AI read what the home's floors, walls and kitchen look like off the ad's photos
 * (spec 7.21), unless that is done. The page asks by itself when 3D is first opened.
 */
export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = (await request.json().catch(() => null)) as { plan?: unknown } | null;
	// Row-level security: only a home of the member's own household is found.
	const [{ data: listing }, { data: readings }, { data: corrected }] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				'id, listing_source (floor_plans:raw_payload->floorPlans), listing_image (url, position)'
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', params.id),
		locals.supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', params.id)
	]);
	const plan = floorPlansOf(params.id, listing?.listing_source ?? []).find(
		({ url }) => url === body?.plan
	);
	if (!listing || !plan) error(404, 'Not found');
	const rooms =
		parseRooms(corrected?.find((row) => row.plan_url === plan.url)?.rooms) ??
		savedReading(readings?.find((row) => row.plan_url === plan.url)?.reading)?.rooms ??
		[];
	const photos = listing.listing_image
		.toSorted((a, b) => a.position - b.position)
		.map(({ url }) => url);
	if (rooms.length === 0 || materialPhotos(photos).length === 0) error(422, 'Nothing to read');
	if (!aiEnabled() || !(await aiSwitchedOn(locals.supabase))) error(503, 'AI is off');
	return json(
		await ensureMaterials(createAdminClient(), {
			listing: listing.id,
			url: plan.url,
			rooms,
			photos
		})
	);
};
