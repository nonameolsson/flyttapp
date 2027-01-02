import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { daySpan } from '#lib/day-screen.ts';
import { progress } from '#lib/inspection.ts';
import { inviteRow, lastDayOf, sinceYes } from '#lib/invite.ts';
import { goesSoon, photoCounts, photosTakeRow, recapAsks } from '#lib/memories.ts';
import { inShort } from '#lib/move-costs.ts';
import { listCounts } from '#lib/move-lists.ts';
import { todayIn } from '#lib/queues.ts';
import { loadCosts } from '#lib/server/move-costs.ts';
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
	const { move, today, timeZone, searchOver, askedFor } = loaded;
	// The tab is gone: an old link, or the other member took the contract back.
	if (!move) redirect(303, `${resolve('/(app)/ongoing')}?move-gone`);

	const { plan, available_from, id, title, address, type } = move;
	const listing = { id, title, address, type };
	const [
		members,
		tasks,
		boxes,
		inspection,
		sources,
		links,
		things,
		parts,
		people,
		invite,
		photos,
		recap,
		costs
	] = await Promise.all([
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
			: { data: [], error: null },
		plan
			? supabase
					.from('move_part')
					.select('id, kind, name, day, starts_at, ends_at')
					.eq('plan_id', plan.id)
			: { data: [], error: null },
		plan
			? supabase
					.from('move_helper')
					.select(
						'id, name, from_link, told_apart, declined, move_helper_part (part_id, day, starts_at, time_known)'
					)
					.eq('plan_id', plan.id)
			: { data: [], error: null },
		plan
			? supabase.from('move_invite').select('open').eq('plan_id', plan.id).maybeSingle()
			: { data: null, error: null },
		plan
			? supabase
					.from('move_photo')
					.select('saved_at')
					.eq('plan_id', plan.id)
					.not('uploaded_at', 'is', null)
			: { data: [], error: null },
		plan
			? supabase.from('move_recap').select('expires_at').eq('plan_id', plan.id).maybeSingle()
			: { data: null, error: null },
		plan ? loadCosts(supabase, id, plan.id) : null
	]);
	if (members.error || tasks.error) {
		console.error('Loading the plan failed', (members.error ?? tasks.error)?.message);
		error(500, 'The move could not be loaded');
	}
	// Each only takes its own answer with it: the pages behind say what went wrong.
	for (const { error: failed } of [
		boxes,
		inspection,
		sources,
		links,
		things,
		parts,
		people,
		invite,
		photos,
		recap
	])
		if (failed) console.error('Loading a part of Flytten failed', failed.code, failed.message);

	// As the database counts the days of a move and of a link.
	const swedishToday = todayIn('Europe/Stockholm');
	const helpers =
		plan &&
		links.data &&
		parts.data &&
		people.data &&
		inviteRow({
			moveOn: plan.move_in_on,
			today: swedishToday,
			lastDays: links.data.map((link) => todayIn('Europe/Stockholm', new Date(link.expires_at))),
			parts: parts.data,
			people: people.data.map(({ move_helper_part, ...person }) => ({
				...person,
				parts: move_helper_part.map(({ part_id }) => part_id),
				...sinceYes(move_helper_part, parts.data)
			})),
			open: invite.data?.open ?? false
		});
	const counts = photos.data && photoCounts(photos.data);
	return {
		listing,
		today,
		timeZone,
		userId: me,
		moveInOn: plan?.move_in_on ?? null,
		/** Without a plan, the day the ad says the home is free, while that is ahead. */
		freeFrom: !plan && available_from && available_from >= today ? available_from : null,
		plan: plan && { id: plan.id, move_in_on: plan.move_in_on, tasks: tasks.data },
		members: members.data,
		/** What the move costs so far, as one sum. */
		costs:
			plan &&
			costs &&
			inShort({ ...costs, moveIn: plan.move_in_on, tasks: tasks.data, today: swedishToday }),
		/** The days things are carried, when they are more than the move-in day. */
		daySpan: plan ? daySpan(plan.move_in_on, parts.data ?? []) : null,
		parts: parts.data ?? [],
		// Once for each signed home, unless the member has stopped looking already.
		askSearch: !searchOver && askedFor !== id,
		boxes: boxes.data && {
			count: boxes.data.length,
			out: boxes.data.filter((box) => box.out_at).length,
			in: boxes.data.filter((box) => box.in_at).length,
			done: boxes.data.filter((box) => box.done_as).length
		},
		lists: things.data && listCounts(things.data),
		helpers,
		/** In place of the helpers once the move is over. */
		photos:
			plan &&
			counts &&
			photosTakeRow(
				counts,
				lastDayOf(plan.move_in_on, parts.data ?? []),
				swedishToday,
				Boolean(helpers)
			)
				? {
						...counts,
						goes: goesSoon(counts, lastDayOf(plan.move_in_on, parts.data ?? []), swedishToday),
						share: recap.error
							? null
							: recapAsks(
									counts,
									recap.data && todayIn('Europe/Stockholm', new Date(recap.data.expires_at)),
									swedishToday
								)
					}
				: null,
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
