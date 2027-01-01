import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { helperRow } from '#lib/helper-link.ts';
import { planState } from '#lib/move-plan.ts';
import { namesOf } from '#lib/move-next.ts';
import { progress } from '#lib/inspection.ts';
import { todayIn } from '#lib/queues.ts';
import { moveActions } from '#lib/server/move-actions.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Flytten (spec 7.19): the move to the home the household has signed for,
 * with what is next and the way to its plan, boxes, furniture and inspection.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { supabase } = locals;
	const me = locals.user!.id;
	const loaded = await loadCurrentMove(supabase, me);
	if (!loaded) error(500, 'The move could not be loaded');
	const { move, today } = loaded;
	// The tab is gone: an old link, or the other member took the contract back.
	if (!move) redirect(303, `${resolve('/(app)/ongoing')}?move-gone`);

	const { plan, available_from, id, title, address, type } = move;
	const listing = { id, title, address, type };
	const [members, preferences, newest, boxes, inspection, sources, links] = await Promise.all([
		supabase.from('profile').select('id, display_name, email'),
		supabase.from('user_preferences').select('search_asked_plan_id').eq('user_id', me).single(),
		supabase
			.from('move_plan')
			.select('id')
			.order('created_at', { ascending: false })
			.limit(1)
			.maybeSingle(),
		plan
			? supabase.from('moving_box').select('out_at, in_at, done_as').eq('plan_id', plan.id)
			: { data: [], error: null },
		supabase
			.from('move_in_inspection')
			.select('inspected_on, inspection_room (condition)')
			.eq('listing_id', id)
			.maybeSingle(),
		supabase
			.from('listing_source')
			.select('floor_plans:raw_payload->floorPlans')
			.eq('listing_id', id),
		plan
			? supabase
					.from('helper_link')
					.select('expires_at')
					.eq('plan_id', plan.id)
					.is('revoked_at', null)
			: { data: [], error: null }
	]);
	// Each only takes its own answer with it: the pages behind say what went wrong.
	for (const { error: failed } of [members, preferences, newest, boxes, inspection, sources, links])
		if (failed) console.error('Loading a part of Flytten failed', failed.code, failed.message);

	return {
		listing,
		today,
		userId: me,
		moveInOn: plan?.move_in_on ?? null,
		/** Without a plan, the day the ad says the home is free, while that is ahead. */
		freeFrom: !plan && available_from && available_from >= today ? available_from : null,
		plan: plan && { id: plan.id, move_in_on: plan.move_in_on, tasks: plan.tasks },
		names: namesOf(members.data ?? []),
		// Asked once, and only after the household's latest move.
		askSearch:
			plan !== null &&
			preferences.data !== null &&
			plan.id === newest.data?.id &&
			preferences.data.search_asked_plan_id !== plan.id &&
			planState(plan.tasks, plan.move_in_on, today).over,
		boxes: boxes.data && {
			count: boxes.data.length,
			out: boxes.data.filter((box) => box.out_at).length,
			in: boxes.data.filter((box) => box.in_at).length,
			done: boxes.data.filter((box) => box.done_as).length
		},
		helpers:
			links.data &&
			helperRow(
				links.data.map((link) => todayIn('Europe/Stockholm', new Date(link.expires_at))),
				{
					moveOn: plan?.move_in_on ?? null,
					toCarry: boxes.data?.filter((box) => !box.in_at && !box.done_as).length ?? 0,
					// As the database counts the days of a link.
					today: todayIn('Europe/Stockholm')
				}
			),
		/** Started is not done: how many of its rooms have been looked at. */
		inspection: inspection.data && {
			on: inspection.data.inspected_on,
			...progress(inspection.data.inspection_room)
		},
		furnishing: await loadFurnishingState(supabase, id, sources.data ?? [])
	};
};

/** The next task is ticked, and the question after the move answered, on the card. */
export const actions: Actions = { ...moveActions };
