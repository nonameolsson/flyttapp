import { error, fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import { currentStatus } from '#lib/listings/status.ts';
import {
	initialTasks,
	parseMoveInForm,
	parsePlanForm,
	parseTaskForm,
	planState,
	rescheduledDates
} from '#lib/move-plan.ts';
import { todayIn } from '#lib/queues.ts';
import { furnishingOf } from '#lib/plan-print.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The moving plan of a signed home (spec 7.19): the form that makes it, then
 * the household's shared checklist. Row-level security limits every query to
 * the household.
 */

const TASK_COLUMNS =
	'id, kind, title, due_on, due_changed, assignee_id, home_of, notice_months, note, done_at';

async function preferencesOf(locals: App.Locals) {
	const { data } = await locals.supabase
		.from('user_preferences')
		.select('*')
		.eq('user_id', locals.user!.id)
		.single();
	return data;
}

/** Today in the signed-in member's time zone. */
async function today(locals: App.Locals): Promise<string> {
	return todayIn((await preferencesOf(locals))?.time_zone ?? 'Europe/Stockholm');
}

/** The household's members, in a fixed order. */
async function memberIds(locals: App.Locals): Promise<string[]> {
	const { data, error: membersError } = await locals.supabase
		.from('profile')
		.select('id')
		.order('created_at');
	if (membersError) error(500, 'Members could not be loaded');
	return data.map((member) => member.id);
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const [listing, plan, newest, members, preferences, inspection, boxes] = await Promise.all([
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
		locals.supabase
			.from('move_plan')
			.select('id')
			.order('created_at', { ascending: false })
			.limit(1)
			.maybeSingle(),
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		preferencesOf(locals),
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
	if (listing.error || plan.error || members.error || !preferences) {
		console.error('Loading a moving plan failed', (listing.error ?? plan.error)?.message);
		error(500, 'The moving plan could not be loaded');
	}
	if (!listing.data) error(404, 'Not found');

	const day = todayIn(preferences.time_zone);
	const { listing_status, listing_source, ...home } = listing.data;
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
		today: day,
		// Asked once, and only after the household's latest move.
		askSearch:
			plan.data !== null &&
			plan.data.id === newest.data?.id &&
			preferences.search_asked_plan_id !== plan.data.id &&
			planState(plan.data.move_task, plan.data.move_in_on, day).over
	};
};

/** The typed values, so a rejected form keeps what the member wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

function failed(what: string, err: { message: string; code?: string }) {
	console.error(`${what} failed`, err.code, err.message);
	return fail(500, { actionError: true });
}

export const actions: Actions = {
	/** Makes the plan with its first tasks; only for a signed home. */
	create: async ({ request, locals, params }) => {
		const form = await request.formData();
		const [day, members, history, listing] = await Promise.all([
			today(locals),
			memberIds(locals),
			locals.supabase
				.from('listing_status')
				.select('status, viewing_at, changed_at')
				.eq('listing_id', params.id),
			// Without it the plan is made all the same, only without that task.
			locals.supabase
				.from('listing')
				.select('listing_source (floor_plans:raw_payload->floorPlans)')
				.eq('id', params.id)
				.maybeSingle()
		]);
		if (currentStatus(history.data ?? [])?.status !== 'signed') {
			return fail(409, { actionError: true });
		}
		// The signed-in member answers for a shared home, and comes first on the form.
		const me = locals.user!.id;
		const parsed = parsePlanForm(form, day, [me, ...members.filter((id) => id !== me)]);
		if (!parsed.ok) return fail(400, { planErrors: parsed.errors, planValues: typedValues(form) });

		const furnishing = await loadFurnishingState(
			locals.supabase,
			params.id,
			listing.data?.listing_source ?? []
		);
		const { error: createError } = await locals.supabase.rpc('create_move_plan', {
			p_listing: params.id,
			p_move_in_on: parsed.value.moveIn,
			p_tasks: initialTasks(parsed.value, day, { furnishing: furnishing.state !== 'none' })
		});
		// 23505: the other member made it a moment ago; theirs is the plan.
		if (createError && createError.code !== '23505') {
			return failed('Creating a moving plan', createError);
		}
		redirect(303, resolve('/(app)/listings/[id]/move', { id: params.id }));
	},

	/** A new move-in date; open tasks follow unless their date was changed by hand. */
	reschedule: async ({ request, locals, params }) => {
		const form = await request.formData();
		const day = await today(locals);
		const parsed = parseMoveInForm(form, day);
		if (!parsed.ok) {
			return fail(400, { moveInError: parsed.error, moveInValue: formText(form, 'move_in_on') });
		}
		const { data: plan, error: loadError } = await locals.supabase
			.from('move_plan')
			.select(`id, move_task (${TASK_COLUMNS})`)
			.eq('listing_id', params.id)
			.maybeSingle();
		if (loadError) return failed('Loading a moving plan', loadError);
		if (!plan) return fail(404, { actionError: true });
		const dates = rescheduledDates(plan.move_task, parsed.day, day);
		const { error: saveError } = await locals.supabase.rpc('reschedule_move_plan', {
			p_plan: plan.id,
			p_move_in_on: parsed.day,
			p_dates: dates
		});
		if (saveError) return failed('Changing the move-in date', saveError);
		const dated = plan.move_task.filter((task) => task.due_on && !task.done_at).length;
		return { rescheduled: { moved: dates.length, kept: dated - dates.length } };
	},

	/** Ticks a task, or takes the tick back. */
	done: async ({ request, locals }) => {
		const form = await request.formData();
		const { data, error: saveError } = await locals.supabase
			.from('move_task')
			.update({ done_at: form.get('done') === 'yes' ? new Date().toISOString() : null })
			.eq('id', formText(form, 'id'))
			.select('id');
		if (saveError) return failed('Ticking a moving task', saveError);
		if (data.length === 0) return fail(404, { actionError: true });
		return { ticked: true };
	},

	/** "I'll take it", for a task that is both members'. */
	take: async ({ request, locals }) => {
		const { data, error: saveError } = await locals.supabase
			.from('move_task')
			.update({ assignee_id: locals.user!.id })
			.eq('id', formText(await request.formData(), 'id'))
			// The other member may have taken it a moment ago.
			.is('assignee_id', null)
			.select('id');
		if (saveError) return failed('Taking a moving task', saveError);
		if (data.length === 0) return fail(409, { actionError: true });
		return { taken: true };
	},

	add: async ({ request, locals, params }) => {
		const form = await request.formData();
		const parsed = parseTaskForm(form, await memberIds(locals), null);
		if (!parsed.ok) {
			return fail(400, { id: 'new', taskErrors: parsed.errors, taskValues: typedValues(form) });
		}
		const { data: plan } = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', params.id)
			.maybeSingle();
		if (!plan) return fail(404, { actionError: true });
		const { data: added, error: insertError } = await locals.supabase
			.from('move_task')
			.insert({ plan_id: plan.id, ...parsed.value })
			.select('id')
			.single();
		if (insertError) {
			console.error('Adding a moving task failed', insertError.code, insertError.message);
			return fail(500, { id: 'new', taskErrors: {}, taskValues: typedValues(form) });
		}
		return { added: { id: added.id, title: parsed.value.title } };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const { data: current } = await locals.supabase
			.from('move_task')
			.select('kind, due_on, due_changed')
			.eq('id', id)
			.maybeSingle();
		if (!current) return fail(404, { actionError: true });
		const parsed = parseTaskForm(form, await memberIds(locals), current);
		if (!parsed.ok) {
			return fail(400, { id, taskErrors: parsed.errors, taskValues: typedValues(form) });
		}
		const { error: saveError } = await locals.supabase
			.from('move_task')
			.update(parsed.value)
			.eq('id', id);
		if (saveError) {
			console.error('Saving a moving task failed', saveError.code, saveError.message);
			return fail(500, { id, taskErrors: {}, taskValues: typedValues(form) });
		}
		return { saved: id };
	},

	remove: async ({ request, locals }) => {
		const { error: deleteError } = await locals.supabase
			.from('move_task')
			.delete()
			.eq('id', formText(await request.formData(), 'id'));
		if (deleteError) return failed('Removing a moving task', deleteError);
		return { removed: true };
	},

	removePlan: async ({ locals, params }) => {
		const { error: deleteError } = await locals.supabase
			.from('move_plan')
			.delete()
			.eq('listing_id', params.id);
		if (deleteError) return failed('Removing a moving plan', deleteError);
		redirect(303, resolve('/(app)/listings/[id]', { id: params.id }));
	},

	/** Whether the search is over: turns off the member's own alerts only on a yes. */
	search: async ({ request, locals, params }) => {
		const over = formText(await request.formData(), 'over');
		if (over !== 'yes' && over !== 'no') return fail(400, { actionError: true });
		const { data: plan } = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', params.id)
			.maybeSingle();
		if (!plan) return fail(404, { actionError: true });
		const { error: saveError } = await locals.supabase
			.from('user_preferences')
			.update({
				search_asked_plan_id: plan.id,
				...(over === 'yes' ? { alerts_paused: true } : {})
			})
			.eq('user_id', locals.user!.id);
		if (saveError) return failed('Saving whether the search is over', saveError);
		return { searchOver: over === 'yes' };
	}
};
