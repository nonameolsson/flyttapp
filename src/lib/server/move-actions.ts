import { fail, type RequestEvent } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';

/**
 * The form actions that Flytten and the moving plan share (spec 7.19): ticking a
 * task, and the question after the move. Row-level security limits them to the
 * household.
 */

export function failed(what: string, err: { message: string; code?: string }) {
	console.error(`${what} failed`, err.code, err.message);
	return fail(500, { actionError: true });
}

export const moveActions = {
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

	/** Whether the search is over: turns off the member's own alerts only on a yes. */
	search: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		const over = formText(form, 'over');
		if (over !== 'yes' && over !== 'no') return fail(400, { actionError: true });
		const { data: plan } = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('id', formText(form, 'plan'))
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
