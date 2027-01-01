import { fail, type RequestEvent } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseAnswerForm, parsePartForm, type PartErrors } from '#lib/invite.ts';
import { getLocale } from '#lib/paraglide/runtime.js';

/**
 * What the members do with the invite to their friends (spec 7.19): its parts, the
 * people and whether it is open. Row-level security and the functions limit each to
 * the household. `about` says which form an answer belongs to.
 */
type Event = RequestEvent<{ id: string }>;
type PersonProblem = 'name' | 'note' | 'parts' | 'many' | 'failed';

function failed(
	what: string,
	about: string,
	{ code, message }: { code?: string; message: string }
) {
	console.error(`${what} failed`, code, message);
	return fail(500, { about, inviteFailed: true });
}

export const inviteActions = {
	/** Adds a part (without an id), or changes one. */
	part: async ({ request, locals, params }: Event) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const about = id || 'new-part';
		const parsed = parsePartForm(form);
		if (!parsed.ok) return fail(400, { about, partErrors: parsed.errors satisfies PartErrors });
		if (id) {
			const { data, error } = await locals.supabase
				.from('move_part')
				.update(parsed.part)
				.eq('id', id)
				.select('id');
			if (error) return failed('Changing a part of a move', about, error);
			return data.length > 0
				? { about, savedPart: id }
				: failed('Changing a part of a move', about, { message: 'it is gone' });
		}
		const plan = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', params.id)
			.maybeSingle();
		if (plan.error || !plan.data)
			return failed('Adding a part of a move', about, plan.error ?? { message: 'no plan' });
		const { data, error } = await locals.supabase
			.from('move_part')
			.insert({ ...parsed.part, plan_id: plan.data.id })
			.select('id')
			.single();
		if (error?.message === 'too_many_parts') return fail(400, { about, tooMany: true });
		if (error) return failed('Adding a part of a move', about, error);
		return { about, savedPart: data.id };
	},

	removePart: async ({ request, locals }: Event) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.from('move_part').delete().eq('id', id);
		if (error) return failed('Removing a part of a move', id, error);
		return { about: id };
	},

	/** Adds someone (without an id), or changes them and their answer. */
	person: async ({ request, locals, params }: Event) => {
		const form = await request.formData();
		const id = formText(form, 'id') || null;
		const about = id ?? 'new-person';
		const { values, error: wrong } = parseAnswerForm(form);
		if (wrong) return fail(400, { about, personProblem: wrong });
		const { data, error } = await locals.supabase.rpc('save_move_helper', {
			p_listing_id: params.id,
			p_id: id,
			p_name: values.name,
			p_parts: values.parts,
			p_declined: values.declined,
			p_note: values.note || null
		});
		if (error?.message === 'too_many_helpers')
			return fail(400, { about, personProblem: 'many' as const });
		if (error) return failed('Saving a person who helps', about, error);
		return { about, savedPerson: data };
	},

	removePerson: async ({ request, locals }: Event) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.from('move_helper').delete().eq('id', id);
		if (error) return failed('Removing a person who helps', id, error);
		return { about: id };
	},

	/** Whether who answered on the link is the one on the list with the same name. */
	same: async ({ request, locals }: Event) => {
		const form = await request.formData();
		const answer = formText(form, 'answer');
		const { error } =
			formText(form, 'same') === 'yes'
				? await locals.supabase.rpc('merge_move_helpers', {
						p_answer: answer,
						p_added: formText(form, 'added')
					})
				: await locals.supabase.from('move_helper').update({ told_apart: true }).eq('id', answer);
		if (error) return failed('Telling two people apart', answer, error);
		return { about: answer };
	},

	open: async ({ locals, params }: Event) => {
		const { data, error } = await locals.supabase.rpc('open_move_invite', {
			p_listing_id: params.id,
			p_language: getLocale()
		});
		if (error) return failed('Opening an invite', 'invite', error);
		return { about: 'invite', madeLink: data };
	},

	close: async ({ locals, params }: Event) => {
		const { error } = await locals.supabase.rpc('close_move_invite', { p_listing_id: params.id });
		if (error) return failed('Closing an invite', 'invite', error);
		return { about: 'invite' };
	}
};

/** What these actions answer, as the components read it. */
export type InviteForm = {
	about?: string;
	inviteFailed?: boolean;
	partErrors?: PartErrors;
	tooMany?: boolean;
	personProblem?: PersonProblem;
	savedPart?: string;
	savedPerson?: string;
	/** The link that opening the invite made; null when one worked already. */
	madeLink?: string | null;
};
