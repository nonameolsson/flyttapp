import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { currentStatus } from '#lib/listings/status.ts';
import { inShort } from '#lib/move-costs.ts';
import { furnishingOf } from '#lib/plan-print.ts';
import { loadCosts } from '#lib/server/move-costs.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import { planActions, TASK_COLUMNS } from '#lib/server/plan-actions.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The moving plan of a signed home that Flytten is not about (spec 7.19): one
 * of two signed homes, or a move that is well over. The plan of the move under
 * way stands on Flytten itself. Row-level security limits every query to the
 * household.
 */
export const load: PageServerLoad = async ({ locals, params, url }) => {
	const current = await loadCurrentMove(locals.supabase, locals.user!.id);
	// Notices and old links lead here; a tapped offer goes on to the form.
	if (current?.move?.id === params.id) {
		const task = url.searchParams.get('task');
		const query = task
			? `?task=${encodeURIComponent(task)}`
			: url.searchParams.has('new')
				? '?new'
				: '';
		redirect(303, `${resolve('/(app)/move')}${query}`);
	}

	const [listing, plan, members, inspection, boxes] = await Promise.all([
		locals.supabase
			.from('listing')
			.select(
				'id, title, address, type, available_from, listing_status (status, viewing_at, changed_at), listing_source (floor_plans:raw_payload->floorPlans)'
			)
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select(`id, move_in_on, move_task (${TASK_COLUMNS})`)
			.eq('listing_id', params.id)
			.maybeSingle(),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		// A failed read only leaves out the link for a home no longer signed.
		locals.supabase
			.from('move_in_inspection')
			.select('inspected_on')
			.eq('listing_id', params.id)
			.maybeSingle(),
		// Only their number: without it the link to the boxes has none.
		locals.supabase
			.from('moving_box')
			.select('id, move_plan!inner (listing_id)', { count: 'exact', head: true })
			.eq('move_plan.listing_id', params.id)
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (!current || listing.error || plan.error || members.error) {
		console.error('Loading a moving plan failed', (listing.error ?? plan.error)?.message);
		error(500, 'The moving plan could not be loaded');
	}
	if (!listing.data) error(404, 'Not found');

	const { listing_status, listing_source, ...home } = listing.data;
	const costs = plan.data && (await loadCosts(locals.supabase, home.id, plan.data.id));
	return {
		listing: home,
		inspected: Boolean(inspection.data),
		boxCount: boxes.count ?? 0,
		/** Whether the furniture stands on a floor plan that can be printed. */
		furnishing: plan.data
			? await loadFurnishingState(locals.supabase, home.id, listing_source)
			: furnishingOf([], []),
		userId: locals.user!.id,
		signed: currentStatus(listing_status)?.status === 'signed',
		plan: plan.data && {
			id: plan.data.id,
			move_in_on: plan.data.move_in_on,
			tasks: plan.data.move_task
		},
		members: members.data,
		/** What the move costs so far, as one sum. */
		costs:
			plan.data &&
			costs &&
			inShort({
				...costs,
				moveIn: plan.data.move_in_on,
				tasks: plan.data.move_task,
				today: current.today
			}),
		today: current.today,
		timeZone: current.timeZone
	};
};

export const actions: Actions = planActions;
