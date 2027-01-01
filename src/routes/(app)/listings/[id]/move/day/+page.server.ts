import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { INVITE_DEFAULTS } from '#lib/invite.ts';
import { parseTaskForm } from '#lib/move-plan.ts';
import { loadDay } from '#lib/server/day-screen.ts';
import { inviteActions } from '#lib/server/invite-actions.ts';
import { planActions } from '#lib/server/plan-actions.ts';
import type { Actions, PageServerLoad } from './$types';

/** Moving day on one screen (spec 7.19, issue #360). */
export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, day, members, preferences, invite] = await Promise.all([
		locals.supabase
			.from('listing')
			.select('id, title, address, type, area')
			.eq('id', params.id)
			.maybeSingle(),
		loadDay(locals.supabase, params.id),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.maybeSingle(),
		// Only says when friends see an address that is written here.
		locals.supabase
			.from('move_invite')
			.select(
				'show_times, show_addresses, addresses_to, show_names, keep_days, move_plan!inner (listing_id)'
			)
			.eq('move_plan.listing_id', params.id)
			.maybeSingle()
	]);
	// An invalid id is not a server error.
	if (listing.error?.code === '22P02') error(404, 'Not found');
	if (listing.error || members.error || day === undefined)
		error(500, 'Moving day could not be loaded');
	if (!listing.data) error(404, 'Not found');
	// The day belongs to the plan, which is made first.
	if (!day) redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	const { area, ...home } = listing.data;
	return {
		listing: home,
		town: area,
		day,
		timeZone: preferences.data?.time_zone ?? 'Europe/Stockholm',
		members: Object.fromEntries(members.data.map((p) => [p.id, p.display_name || p.email])),
		userId: locals.user!.id,
		invite: invite.data ?? INVITE_DEFAULTS
	};
};

/** A time on the day that is not in the plan yet: when they get the keys, or something else. */
async function time({ request, locals, params }: RequestEvent<{ id: string }>) {
	const form = await request.formData();
	const handover = form.get('kind') === 'handover';
	const about = handover ? 'handover' : 'new-time';
	// The app names the handover itself, in each member's language.
	const parsed = parseTaskForm(
		form,
		[],
		handover ? { kind: 'handover', due_on: null, due_changed: false } : null
	);
	// A time is what this form is for, so what is wrong is said at once.
	const noTime = form.get('at_time') ? {} : { at_time: 'invalid' as const };
	if (!parsed.ok) return fail(400, { about, timeErrors: { ...noTime, ...parsed.errors } });
	const { title, due_on, at_time, note } = parsed.value;
	if (!due_on || !at_time) return fail(400, { about, timeErrors: { at_time: 'invalid' as const } });
	const plan = await locals.supabase
		.from('move_plan')
		.select('id, move_in_on')
		.eq('listing_id', params.id)
		.maybeSingle();
	if (!plan.data) return fail(plan.error ? 500 : 404, { about, timeFailed: true });
	// On the move-in day it follows when that is moved.
	const fields = { due_on, due_changed: due_on !== plan.data.move_in_on, at_time, note };
	const { data, error: saveError } = await locals.supabase
		.from('move_task')
		.insert({ plan_id: plan.data.id, kind: handover ? 'handover' : 'custom', title, ...fields })
		.select('id')
		.single();
	if (!saveError) return { about, savedTime: data.id };
	// The other member wrote it a moment ago: the last one counts.
	if (handover && saveError.code === '23505') {
		const again = await locals.supabase
			.from('move_task')
			.update(fields)
			.eq('plan_id', plan.data.id)
			.eq('kind', 'handover')
			.select('id');
		if (again.data?.[0]) return { about, savedTime: again.data[0].id };
	}
	console.error('Adding a time on moving day failed', saveError.code, saveError.message);
	return fail(500, { about, timeFailed: true });
}

/** What is changed here is what Flytten and Helpers show: the same tasks and parts of the move. */
export const actions: Actions = {
	time,
	save: planActions.save,
	contact: planActions.contact,
	part: inviteActions.part
};
