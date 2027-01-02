import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import { knownFriend, parseCostForm, type CostProblem } from '#lib/move-costs.ts';
import { todayIn } from '#lib/queues.ts';
import { loadCosts } from '#lib/server/move-costs.ts';
import type { Actions, PageServerLoad } from './$types';

/** What the move costs, who paid and who owes whom (issue #425, spec 7.19). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, plan, members] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase
			.from('move_plan')
			.select(
				'id, move_in_on, move_task (kind, notice_months, home_of, due_on, due_changed, done_at)'
			)
			.eq('listing_id', params.id)
			.maybeSingle(),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at')
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan.error || members.error) error(500, 'The costs could not be loaded');
	if (!listing.data) error(404, 'Not found');
	// The costs belong to the plan, which is made first.
	if (!plan.data) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	const [costs, friends] = await Promise.all([
		loadCosts(locals.supabase, params.id, plan.data.id),
		locals.supabase.from('move_helper').select('id, name').eq('plan_id', plan.data.id).order('name')
	]);
	if (!costs) error(500, 'The costs could not be loaded');
	if (friends.error) console.error('Loading friends for the costs failed', friends.error.message);
	const me = locals.user!.id;
	return {
		listing: listing.data,
		...costs,
		moveIn: plan.data.move_in_on,
		tasks: plan.data.move_task,
		friends: friends.data ?? [],
		/** The signed-in member first. */
		members: members.data
			.map(({ id, display_name, email }) => ({ id, name: display_name || email }))
			.sort((a, b) => Number(b.id === me) - Number(a.id === me)),
		userId: me,
		today: todayIn('Europe/Stockholm')
	};
};

function problemOf(failure: { code?: string; message: string }): CostProblem {
	if (failure.message === 'cost_changed') return 'changed';
	if (failure.message === 'too_many_costs') return 'full';
	console.error('Changing what a move costs failed', failure.code, failure.message);
	return 'failed';
}

const ids = (form: FormData) => formText(form, 'ids').split(',').filter(Boolean);

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const form = await request.formData();
		const line = formText(form, 'line');
		const parsed = parseCostForm(form);
		if (!parsed.ok) return fail(400, { line, problem: parsed.problem });
		let value = parsed.value;
		if (value.p_payer_name) {
			const { data: friends } = await locals.supabase
				.from('move_helper')
				.select('id, name, move_plan!inner (listing_id)')
				.eq('move_plan.listing_id', params.id);
			value = knownFriend(value, friends ?? []);
		}
		const { error: failure } = await locals.supabase.rpc('save_move_cost', {
			p_listing_id: params.id,
			...value
		});
		if (failure) return fail(400, { line, problem: problemOf(failure) });
		return { line };
	},

	remove: async ({ request, locals, params }) => {
		const form = await request.formData();
		const line = formText(form, 'line');
		const { error: failure } = await locals.supabase.rpc('remove_move_cost', {
			p_listing_id: params.id,
			p_id: formText(form, 'id'),
			p_seen: formText(form, 'seen')
		});
		return failure ? fail(400, { line, problem: problemOf(failure) }) : { line };
	},

	settle: async ({ request, locals, params }) => {
		const form = await request.formData();
		const { error: failure } = await locals.supabase.rpc('settle_move_costs', {
			p_listing_id: params.id,
			p_ids: ids(form),
			p_sum: Number(formText(form, 'sum')),
			p_repaid_by: formText(form, 'by') || null
		});
		return failure ? fail(400, { line: 'owe', problem: problemOf(failure) }) : { line: 'owe' };
	},

	unsettle: async ({ request, locals, params }) => {
		const form = await request.formData();
		const line = formText(form, 'line') || 'owe';
		const { error: failure } = await locals.supabase.rpc('unsettle_move_costs', {
			p_listing_id: params.id,
			p_ids: ids(form),
			p_whole: formText(form, 'whole') === 'yes'
		});
		return failure ? fail(400, { line, problem: problemOf(failure) }) : { line };
	}
};
