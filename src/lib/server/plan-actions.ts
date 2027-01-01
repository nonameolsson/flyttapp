import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import { currentStatus } from '#lib/listings/status.ts';
import {
	initialTasks,
	parseMoveInForm,
	parsePlanForm,
	parseTaskForm,
	rescheduledDates
} from '#lib/move-plan.ts';
import { todayIn } from '#lib/queues.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';

/**
 * The form actions of the household's moving plan (spec 7.19), for Flytten and
 * for the page of another signed home. Each form says which home it is about:
 * Flytten may have moved on to another one since its page was opened.
 */

export const TASK_COLUMNS =
	'id, kind, title, due_on, due_changed, assignee_id, home_of, notice_months, note, done_at';

/** Today in the signed-in member's time zone. */
async function today(locals: App.Locals): Promise<string> {
	const { data } = await locals.supabase
		.from('user_preferences')
		.select('time_zone')
		.eq('user_id', locals.user!.id)
		.maybeSingle();
	return todayIn(data?.time_zone ?? 'Europe/Stockholm');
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

function failed(what: string, err: { message: string; code?: string }) {
	console.error(`${what} failed`, err.code, err.message);
	return fail(500, { actionError: true });
}

/** The typed values, so a rejected form keeps what the member wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

/** Ticking and changing the plan, for both pages that show it; row-level security limits each to the household. */
export const planActions = {
	/** Ticks a task, or takes the tick back. */
	done: async ({ request, locals }: RequestEvent) => {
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

	/** Makes the plan with its first tasks; only for a signed home. */
	create: async ({ request, locals, route }: RequestEvent) => {
		const form = await request.formData();
		const home = formText(form, 'listing');
		const [day, members, history, listing] = await Promise.all([
			today(locals),
			memberIds(locals),
			locals.supabase
				.from('listing_status')
				.select('status, viewing_at, changed_at')
				.eq('listing_id', home),
			// Without it the plan is made all the same, only without that task.
			locals.supabase
				.from('listing')
				.select('listing_source (floor_plans:raw_payload->floorPlans)')
				.eq('id', home)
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
			home,
			listing.data?.listing_source ?? []
		);
		const { error: createError } = await locals.supabase.rpc('create_move_plan', {
			p_listing: home,
			p_move_in_on: parsed.value.moveIn,
			p_tasks: initialTasks(parsed.value, day, { furnishing: furnishing.state !== 'none' })
		});
		// 23505: the other member made it a moment ago; theirs is the plan.
		if (createError && createError.code !== '23505') {
			return failed('Creating a moving plan', createError);
		}
		redirect(
			303,
			route.id === '/(app)/move'
				? resolve('/(app)/move')
				: resolve('/(app)/listings/[id]/move', { id: home })
		);
	},

	/** A new move-in date; open tasks follow unless their date was changed by hand. */
	reschedule: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const home = formText(form, 'listing');
		const day = await today(locals);
		const parsed = parseMoveInForm(form, day);
		if (!parsed.ok) {
			return fail(400, { moveInError: parsed.error, moveInValue: formText(form, 'move_in_on') });
		}
		const { data: plan, error: loadError } = await locals.supabase
			.from('move_plan')
			.select(`id, move_task (${TASK_COLUMNS})`)
			.eq('listing_id', home)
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

	/** "I'll take it", for a task that is both members'. */
	take: async ({ request, locals }: RequestEvent) => {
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

	add: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const home = formText(form, 'listing');
		const parsed = parseTaskForm(form, await memberIds(locals), null);
		if (!parsed.ok) {
			return fail(400, { id: 'new', taskErrors: parsed.errors, taskValues: typedValues(form) });
		}
		const { data: plan } = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', home)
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

	save: async ({ request, locals }: RequestEvent) => {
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

	remove: async ({ request, locals }: RequestEvent) => {
		const { error: deleteError } = await locals.supabase
			.from('move_task')
			.delete()
			.eq('id', formText(await request.formData(), 'id'));
		if (deleteError) return failed('Removing a moving task', deleteError);
		return { removed: true };
	},

	removePlan: async ({ request, locals, route }: RequestEvent) => {
		const home = formText(await request.formData(), 'listing');
		const { error: deleteError } = await locals.supabase
			.from('move_plan')
			.delete()
			.eq('listing_id', home);
		if (deleteError) return failed('Removing a moving plan', deleteError);
		// Flytten is still there, with the offer to make a new one.
		redirect(
			303,
			route.id === '/(app)/move'
				? resolve('/(app)/move')
				: resolve('/(app)/listings/[id]', { id: home })
		);
	}
};
