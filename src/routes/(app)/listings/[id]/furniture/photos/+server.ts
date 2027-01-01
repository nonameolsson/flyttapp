import { error, json } from '@sveltejs/kit';
import { parseRooms } from '#lib/furniture.ts';
import { floorPlansOf } from '#lib/listings/floor-plans.ts';
import { ownOpenings } from '#lib/plan-openings.ts';
import {
	MAX_OWN_PHOTOS,
	parseDeclined,
	type ComparedAnswer,
	type ComparedState
} from '#lib/plan-photos.ts';
import { savedReading } from '#lib/plan-reading.ts';
import { aiEnabled, aiSwitchedOn } from '#lib/server/ai.ts';
import { materialPhotos } from '#lib/server/plan-materials.ts';
import { comparePhotos, ensureCompared, ownPhotos } from '#lib/server/plan-photos.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { RequestHandler } from './$types';

/** Fetching the drawing and the photos, and one model call. */
export const config = { maxDuration: 120 };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const bodyOf = async (request: Request) =>
	(await request.json().catch(() => null)) as Record<string, unknown> | null;

/**
 * Has AI compare photos with the floor plan (issue #403, spec 7.21): the ad's, or those of the
 * household's own that the member has picked now. It is only asked when a member presses the button.
 */
export const POST: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = await bodyOf(request);
	const picked = body?.own === undefined ? null : body.own;
	if (
		picked !== null &&
		!(
			Array.isArray(picked) &&
			picked.length > 0 &&
			picked.length <= MAX_OWN_PHOTOS &&
			picked.every((id) => typeof id === 'string' && UUID.test(id))
		)
	)
		error(400, 'Pick the photos to compare');
	const own = picked && [...new Set(picked as string[])];
	// Row-level security: only a home of the member's own household is found.
	const [{ data: listing }, { data: readings }, { data: rooms }, corrections, declined] =
		await Promise.all([
			locals.supabase
				.from('listing')
				.select(
					'id, listing_source (floor_plans:raw_payload->floorPlans), listing_image (url, position)'
				)
				.eq('id', params.id)
				.maybeSingle(),
			locals.supabase.from('plan_reading').select('plan_url, reading').eq('listing_id', params.id),
			locals.supabase.from('plan_rooms').select('plan_url, rooms').eq('listing_id', params.id),
			locals.supabase
				.from('plan_correction')
				.select('plan_url, windows, doors, mirrored')
				.eq('listing_id', params.id),
			locals.supabase
				.from('plan_photo_no')
				.select('plan_url, kind, x, y')
				.eq('listing_id', params.id)
		]);
	const plan = floorPlansOf(params.id, listing?.listing_source ?? []).find(
		({ url }) => url === body?.plan
	);
	if (!listing || !plan) error(404, 'Not found');
	// Without them the wrong side would be compared, or what was said no to would come back.
	if (corrections.error || declined.error) {
		console.error(
			'Loading a floor plan to compare failed',
			(corrections.error ?? declined.error)?.message
		);
		error(500, 'The floor plan could not be loaded');
	}
	const of = <T extends { plan_url: string }>(rows: T[] | null) =>
		rows?.find((row) => row.plan_url === plan.url) ?? null;
	const reading = savedReading(of(readings)?.reading);
	const correction = of(corrections.data);
	const openings = ownOpenings(correction);
	const home = {
		url: plan.url,
		mirrored: correction?.mirrored ?? false,
		rooms: parseRooms(of(rooms)?.rooms) ?? reading?.rooms ?? [],
		windows: openings.windows ?? reading?.windows ?? [],
		doors: openings.doors ?? reading?.doors ?? []
	};
	const photos = listing.listing_image
		.toSorted((a, b) => a.position - b.position)
		.map(({ url }) => url);
	if (home.rooms.length === 0 || (!own && materialPhotos(photos).length === 0))
		error(422, 'Nothing to compare');
	if (!aiEnabled() || !(await aiSwitchedOn(locals.supabase))) error(503, 'AI is off');

	let state: ComparedState;
	if (own) {
		const sent = await ownPhotos(locals.supabase, listing.id, own);
		const made = sent && (await comparePhotos(home, sent));
		state = made ? { status: 'done', compared: made.compared } : { status: 'failed', again: true };
	} else {
		state = await ensureCompared(createAdminClient(), { ...home, listing: listing.id, photos });
	}
	const answer: ComparedAnswer = {
		state,
		declined: declined.data
			.filter((row) => row.plan_url === plan.url)
			.flatMap((row) => parseDeclined(row) ?? [])
	};
	return json(answer);
};

/** A no to a suggestion, which is then not suggested to anyone in the household again. */
export const PUT: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = await bodyOf(request);
	const no = parseDeclined(body?.no);
	if (!no || typeof body?.plan !== 'string' || !body.plan) error(400, 'Not a suggestion');
	const { error: saveError } = await locals.supabase
		.from('plan_photo_no')
		.upsert({ listing_id: params.id, plan_url: body.plan, ...no });
	if (saveError) {
		console.error('Saving a no failed', saveError.code, saveError.message);
		error(500, 'Not saved');
	}
	return new Response(null, { status: 204 });
};

/** The no is taken back. */
export const DELETE: RequestHandler = async ({ request, locals, params }) => {
	if (!locals.user) error(401, 'Not signed in');
	const body = await bodyOf(request);
	const no = parseDeclined(body?.no);
	if (!no || typeof body?.plan !== 'string' || !body.plan) error(400, 'Not a suggestion');
	const { error: saveError } = await locals.supabase
		.from('plan_photo_no')
		.delete()
		.match({ listing_id: params.id, plan_url: body.plan, ...no });
	if (saveError) {
		console.error('Taking a no back failed', saveError.code, saveError.message);
		error(500, 'Not saved');
	}
	return new Response(null, { status: 204 });
};
