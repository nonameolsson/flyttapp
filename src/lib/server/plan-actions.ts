import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { formText } from '#lib/form.ts';
import {
	callNoteLine,
	CALL_RESULTS,
	isFollowUpDay,
	MAX_CALL_NOTE,
	parseMoveContactForm
} from '#lib/move-calls.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { currentStatus } from '#lib/listings/status.ts';
import {
	initialTasks,
	parseMoveInForm,
	parsePlanForm,
	changedFields,
	parseTaskForm,
	rescheduledDates
} from '#lib/move-plan.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { tellOfGivenTask } from '#lib/server/status-notices.ts';
import { loadFurnishingState } from '#lib/server/plan-print.ts';

/**
 * The form actions of the household's moving plan (spec 7.19), for Flytten and
 * for the page of another signed home. Each form says which home it is about:
 * Flytten may have moved on to another one since its page was opened.
 */

export const TASK_COLUMNS =
	'id, kind, title, due_on, at_time, due_changed, assignee_id, home_of, notice_months, note, done_at, done_by, contact_id, call_result, called_at, called_by, follow_up_on, contact:move_contact (id, name, phone, email, role)';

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

/** A note from a call as it goes into the task's own: who wrote it, when and what. */
async function signedNote(locals: App.Locals, text: string): Promise<string> {
	const { data: me } = await locals.supabase
		.from('profile')
		.select('display_name, email')
		.eq('id', locals.user!.id)
		.single();
	const name = (me?.display_name || me?.email || '').split('@')[0];
	const date = new Intl.DateTimeFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(new Date(`${await today(locals)}T12:00:00Z`));
	return callNoteLine(name, date, text);
}

function setContact(
	locals: App.Locals,
	args: Database['public']['Functions']['set_move_contact']['Args']
) {
	return locals.supabase.rpc('set_move_contact', args);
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

	/** Hands a task back: it is both members' again. */
	share: async ({ request, locals }: RequestEvent) => {
		const { data, error: saveError } = await locals.supabase
			.from('move_task')
			.update({ assignee_id: null })
			.eq('id', formText(await request.formData(), 'id'))
			// Given to the other member meanwhile, it stays theirs.
			.eq('assignee_id', locals.user!.id)
			.select('id');
		if (saveError) return failed('Handing back a moving task', saveError);
		if (data.length === 0) return fail(409, { actionError: true });
		return { shared: true };
	},

	/** Who a task is about: another task's contact, a new or changed one, or none. */
	contact: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const pick = formText(form, 'pick');
		let args: Omit<Parameters<typeof setContact>[1], 'p_task'> = { p_contact: pick || null };
		if (pick === 'none') args = { p_contact: null };
		else if (pick === '') {
			const parsed = parseMoveContactForm(form);
			if (!parsed.ok)
				return fail(400, {
					contactOf: id,
					contactErrors: parsed.errors,
					contactValues: typedValues(form)
				});
			const { name, phone, email, role } = parsed.value;
			args = {
				p_contact: formText(form, 'contact_id') || null,
				p_name: name,
				p_phone: phone,
				p_email: email,
				p_role: role
			};
		}
		let { error: saveError } = await setContact(locals, { p_task: id, ...args });
		// The other member has taken it off meanwhile: what is typed becomes a new one.
		if (saveError?.message === 'move_contact_not_found' && args.p_name) {
			({ error: saveError } = await setContact(locals, { p_task: id, ...args, p_contact: null }));
		}
		if (saveError) {
			console.error('Saving who to call failed', saveError.code, saveError.message);
			return fail(500, { contactOf: id, contactErrors: {}, contactValues: typedValues(form) });
		}
		return { contactSaved: id };
	},

	/** What came of a call; an empty result ends the wait. */
	call: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const given = formText(form, 'result');
		const result = CALL_RESULTS.find((name) => name === given) ?? null;
		const day = formText(form, 'follow_up_on');
		if (given !== '' && !result) return fail(400, { actionError: true });
		if (result === 'waiting' && !isFollowUpDay(day, await today(locals)))
			return fail(400, { actionError: true });
		// Written during the call, and sent with what came of it.
		const text = formText(form, 'call_note');
		const note =
			text && text.length <= MAX_CALL_NOTE && !hasPersonnummer(text)
				? await signedNote(locals, text)
				: null;
		const { error: saveError } = await locals.supabase.rpc('log_move_call', {
			p_task: formText(form, 'id'),
			p_result: result,
			p_follow_up_on: result === 'waiting' ? day : null,
			p_same_call: form.get('same') === 'yes',
			p_note: note
		});
		if (saveError) return failed('Saving a call', saveError);
		return { called: true };
	},

	/** Takes back what came of a call: the task as it was before. */
	undoCall: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const given = formText(form, 'call_result');
		const { error: saveError } = await locals.supabase.rpc('restore_move_call', {
			p_task: formText(form, 'id'),
			p_result: given === 'waiting' || given === 'no_answer' ? given : null,
			p_follow_up_on: formText(form, 'follow_up_on') || null,
			p_called_at: formText(form, 'called_at') || null,
			p_called_by: formText(form, 'called_by') || null
		});
		if (saveError) return failed('Taking back a call', saveError);
		return { ticked: true };
	},

	/** A note from a call, last in the task's own note, with who wrote it and when. */
	callNote: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const text = formText(form, 'call_note');
		const back = (code: number, noteError: 'personnummer' | 'too_long' | 'failed') =>
			fail(code, { noteOf: id, noteError, noteValue: text });
		if (text === '') return { noteSaved: id };
		if (text.length > MAX_CALL_NOTE) return back(400, 'too_long');
		if (hasPersonnummer(text)) return back(400, 'personnummer');
		const { error: saveError } = await locals.supabase.rpc('add_move_task_note', {
			p_task: id,
			p_text: await signedNote(locals, text)
		});
		if (saveError) {
			console.error('Saving a note from a call failed', saveError.code, saveError.message);
			// 23514: the note is as long as it can be.
			return back(
				saveError.code === '23514' ? 400 : 500,
				saveError.code === '23514' ? 'too_long' : 'failed'
			);
		}
		return { noteSaved: id };
	},

	/** A title is enough; the page may have read a date out of it. */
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
		return { added: { id: added.id, title: parsed.value.title, due_on: parsed.value.due_on } };
	},

	save: async ({ request, locals, url }: RequestEvent) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const { data: current } = await locals.supabase
			.from('move_task')
			.select('kind, due_on, due_changed, assignee_id, plan_id')
			.eq('id', id)
			.maybeSingle();
		if (!current) return fail(404, { actionError: true });
		const parsed = parseTaskForm(form, await memberIds(locals), current);
		if (!parsed.ok) {
			return fail(400, { id, taskErrors: parsed.errors, taskValues: typedValues(form) });
		}
		const changes = changedFields(form, parsed.value);
		const { error: saveError } =
			Object.keys(changes).length === 0
				? { error: null }
				: await locals.supabase.from('move_task').update(changes).eq('id', id);
		if (saveError) {
			console.error('Saving a moving task failed', saveError.code, saveError.message);
			return fail(500, { id, taskErrors: {}, taskValues: typedValues(form) });
		}
		const { assignee_id } = changes;
		if (assignee_id && assignee_id !== current.assignee_id && assignee_id !== locals.user!.id)
			tellOfGivenTask(url.origin, current.plan_id);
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
