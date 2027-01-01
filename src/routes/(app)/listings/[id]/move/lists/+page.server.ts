import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { MAX_ADDRESS } from '#lib/address-message.ts';
import { todayIn } from '#lib/queues.ts';
import { loadItems, loadUndecided } from '#lib/server/move-lists.ts';
import { planOf } from '#lib/server/moving-boxes.ts';
import { textProblem } from '#lib/viewing.ts';
import type { Actions, PageServerLoad } from './$types';

/** What to buy, what to get rid of and who to tell (issues #394, #395, spec 7.19). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, plan, members] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type')
			.eq('id', params.id)
			.maybeSingle(),
		planOf(locals.supabase, params.id),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at')
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || plan === undefined) {
		if (listing.error) console.error('Loading a listing for its lists failed', listing.error);
		error(500, 'The lists could not be loaded');
	}
	if (!listing.data) error(404, 'Not found');
	// The lists belong to the plan, which is made first.
	if (!plan) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	const [items, undecided, move] = await Promise.all([
		loadItems(locals.supabase, plan),
		loadUndecided(locals.supabase),
		locals.supabase
			.from('move_plan')
			.select('move_in_on, new_address, move_task (id, kind, done_at)')
			.eq('id', plan)
			.eq('move_task.kind', 'registration')
			.maybeSingle()
	]);
	if (move.error) console.error('Loading the move of its lists failed', move.error.message);
	// An empty list here would look as if everything was gone.
	if (!items) error(500, 'The lists could not be loaded');
	return {
		listing: listing.data,
		items,
		/** How many pieces of furniture nobody has decided about. */
		undecided: undecided ?? 0,
		/** For the message with the new address; null when it could not be read. */
		moveIn: move.data?.move_in_on ?? null,
		/** The home is theirs already: the message says it in the past. */
		moved: (move.data?.move_in_on ?? '9999') <= todayIn('Europe/Stockholm'),
		/** In full, once a member has written it. */
		newAddress: move.data?.new_address ?? null,
		/** The plan's task to tell Skatteverket, unless the household removed it. */
		registration: move.data?.move_task[0] ?? null,
		members: (members.data ?? []).map(({ id, display_name, email }) => ({
			id,
			name: display_name || email
		})),
		userId: locals.user!.id
	};
};

export const actions: Actions = {
	/** The new address in full, the same for both members. */
	address: async ({ request, locals, params }) => {
		const raw = (await request.formData()).get('address');
		const address = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
		const problem = textProblem(address, MAX_ADDRESS);
		if (problem) return fail(400, { addressProblem: problem });
		const plan = await planOf(locals.supabase, params.id);
		if (!plan) return fail(plan === null ? 404 : 500, { addressProblem: 'failed' as const });
		const { error: failure } = await locals.supabase
			.from('move_plan')
			.update({ new_address: address || null })
			.eq('id', plan);
		if (failure) {
			console.error('Saving the new address failed', failure.code, failure.message);
			return fail(500, { addressProblem: 'failed' as const });
		}
		return { address };
	}
};
