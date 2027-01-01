import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { loadItems } from '#lib/server/move-lists.ts';
import { planOf } from '#lib/server/moving-boxes.ts';
import type { PageServerLoad } from './$types';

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
	const [items, move] = await Promise.all([
		loadItems(locals.supabase, plan),
		locals.supabase
			.from('move_plan')
			.select('move_in_on, move_task (id, kind, done_at)')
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
		/** For the message with the new address; null when it could not be read. */
		moveIn: move.data?.move_in_on ?? null,
		/** The plan's task to tell Skatteverket, unless the household removed it. */
		registration: move.data?.move_task[0] ?? null,
		members: (members.data ?? []).map(({ id, display_name, email }) => ({
			id,
			name: display_name || email
		})),
		userId: locals.user!.id
	};
};
