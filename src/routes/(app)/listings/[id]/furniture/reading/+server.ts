import { error, json } from '@sveltejs/kit';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { ensurePlanReading } from '#lib/server/plan-reading.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/** Fetching the drawing and one model call. */
export const config = { maxDuration: 90 };

/**
 * Has AI read the scale and rooms off one of the home's plans (spec 7.21),
 * unless that is done. The page asks by itself the first time it is opened.
 */
export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = (await request.json().catch(() => null)) as { plan?: unknown } | null;
	// Row-level security: only a home of the member's own household is found.
	const { data: listing } = await locals.supabase
		.from('listing')
		.select('id, listing_source (floor_plans:raw_payload->floorPlans)')
		.eq('id', params.id)
		.maybeSingle();
	const plan = floorPlansOf(listing?.listing_source ?? []).find(
		({ kind, url }) => kind === 'image' && url === body?.plan
	);
	if (!listing || !plan) error(404, 'Not found');
	if (!aiEnabled() || !(await aiSwitchedOn(locals.supabase))) error(503, 'AI is off');
	return json(await ensurePlanReading(createAdminClient(), { listing: listing.id, url: plan.url }));
};
