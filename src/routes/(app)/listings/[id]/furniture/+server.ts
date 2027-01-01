import { error } from '@sveltejs/kit';
import { parsePlaceChange } from '#lib/furniture.ts';
import { mirrorPlace, turnIf } from '#lib/plan-mirror.ts';
import type { RequestHandler } from './$types';

/**
 * Where one piece of furniture stands now, or that it was taken off the plan
 * (spec 7.21). Not a form action: the page sends each move by itself and tries
 * again when the connection is back.
 */
export const PUT: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const change = parsePlaceChange(await request.json().catch(() => null));
	if (!change) error(422, 'Not a move');
	const { plan, furniture, mirrored } = change;
	// From a page that shows the plan mirrored: it is saved as on the landlord's drawing.
	const place = turnIf(mirrored)(change.place, mirrorPlace);
	const { error: saveError } = place
		? await locals.supabase
				.from('furniture_place')
				.upsert({ listing_id: params.id, plan_url: plan, furniture_id: furniture, ...place })
		: await locals.supabase
				.from('furniture_place')
				.delete()
				.eq('listing_id', params.id)
				.eq('plan_url', plan)
				.eq('furniture_id', furniture);
	if (saveError) {
		// The other member removed the piece, or the home is gone.
		if (/_not_in_household$/.test(saveError.message)) error(409, 'Gone');
		console.error('Placing furniture failed', saveError.code, saveError.message);
		error(500, 'failed');
	}
	return new Response(null, { status: 204 });
};
