import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { helperRow } from '#lib/helper-link.ts';
import { progress } from '#lib/inspection.ts';
import { listCounts } from '#lib/move-lists.ts';
import { todayIn } from '#lib/queues.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import { planActions, TASK_COLUMNS } from '#lib/server/plan-actions.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';
import { answerSearch } from '#lib/server/search-over.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Flytten (spec 7.19): the move to the home the household has signed for,
 * with its plan and the way to its boxes, furniture and inspection.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { supabase } = locals;
	const me = locals.user!.id;
	const loaded = await loadCurrentMove(supabase, me);
	if (!loaded) error(500, 'The move could not be loaded');
	const { move, today, searchOver, askedFor } = loaded;
	// The tab is gone: an old link, or the other member took the contract back.
	if (!move) redirect(303, `${resolve('/(app)/ongoing')}?move-gone`);

	const { plan, available_from, id, title, address, type } = move;
	const listing = { id, title, address, type };
	const [members, tasks, boxes, inspection, sources, links, things] = await Promise.all([
		supabase.from('profile').select('id, display_name, email').order('created_at'),
		plan
			? supabase.from('move_task').select(TASK_COLUMNS).eq('plan_id', plan.id)
			: { data: [], error: null },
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
			: { data: [], error: null },
		plan
			? supabase.from('move_item').select('list, done_at').eq('plan_id', plan.id)
			: { data: [], error: null }
	]);
	if (members.error || tasks.error) {
		console.error('Loading the plan failed', (members.error ?? tasks.error)?.message);
		error(500, 'The move could not be loaded');
	}
	// Each only takes its own answer with it: the pages behind say what went wrong.
	for (const { error: failed } of [boxes, inspection, sources, links, things])
		if (failed) console.error('Loading a part of Flytten failed', failed.code, failed.message);

	return {
		listing,
		today,
		userId: me,
		moveInOn: plan?.move_in_on ?? null,
		/** Without a plan, the day the ad says the home is free, while that is ahead. */
		freeFrom: !plan && available_from && available_from >= today ? available_from : null,
		plan: plan && { id: plan.id, move_in_on: plan.move_in_on, tasks: tasks.data },
		members: members.data,
		// Once for each signed home, unless the member has stopped looking already.
		askSearch: !searchOver && askedFor !== id,
		boxes: boxes.data && {
			count: boxes.data.length,
			out: boxes.data.filter((box) => box.out_at).length,
			in: boxes.data.filter((box) => box.in_at).length,
			done: boxes.data.filter((box) => box.done_as).length
		},
		lists: things.data && listCounts(things.data),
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

/** The plan is ticked and changed here, and the question about the search answered. */
export const actions: Actions = { ...planActions, search: answerSearch };
