import { fail, type RequestEvent } from '@sveltejs/kit';
import { parseAsksForm, parseBringForm, type BringProblem } from '#lib/bring.ts';
import { formText } from '#lib/form.ts';
import {
	parseAnswerForm,
	parseHeavyForm,
	parseJobForm,
	parsePartForm,
	type JobProblem,
	type PartErrors
} from '#lib/invite.ts';
import { getLocale } from '#lib/paraglide/runtime.js';

/**
 * What the members do with the invite to their friends (spec 7.19): its parts, the
 * people and whether it is open. Row-level security and the functions limit each to
 * the household. `about` says which form an answer belongs to.
 */
type Event = RequestEvent<{ id: string }>;
type PersonProblem = 'name' | 'note' | 'parts' | 'stay' | 'many' | 'failed' | BringProblem;

/**
 * What a member writes down that someone brings: only what was changed on the form, as the
 * friend may have answered meanwhile. Gives the things that another one got to first.
 */
async function saveBrings(supabase: App.Locals['supabase'], id: string, form: FormData) {
	const { things, own, food, take, leave } = parseBringForm(form).values;
	const had = form.getAll('had-thing');
	const fields = {
		...(had.length !== things.length || things.some((one) => !had.includes(one))
			? { brings: things }
			: {}),
		...(own !== formText(form, 'had-own') ? { brings_own: own || null } : {}),
		...(food !== formText(form, 'had-food') ? { food: food || null } : {})
	};
	if (Object.keys(fields).length > 0) {
		const { error } = await supabase.from('move_helper').update(fields).eq('id', id);
		if (error) throw error;
	}
	if (leave.length > 0) {
		const { error } = await supabase
			.from('move_item')
			.update({ brought_by: null })
			.in('id', leave)
			.eq('brought_by', id);
		if (error) throw error;
	}
	if (take.length === 0) return [];
	const { data, error } = await supabase
		.from('move_item')
		.update({ brought_by: id })
		.in('id', take)
		.eq('from_friends', true)
		.is('brought_by', null)
		.select('id');
	if (error) throw error;
	const lost = take.filter((one) => !data.some(({ id }) => id === one));
	if (lost.length === 0) return [];
	const { data: names } = await supabase.from('move_item').select('name').in('id', lost);
	return names?.map(({ name }) => name) ?? [];
}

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
		const brings = form.get('brings') === 'yes';
		const wrongBring = brings && parseBringForm(form).error;
		if (wrongBring) return fail(400, { about, personProblem: wrongBring });
		const { data, error } = await locals.supabase.rpc('save_move_helper', {
			p_listing_id: params.id,
			p_id: id,
			p_name: values.name,
			p_parts: values.parts,
			p_declined: values.declined,
			p_note: values.note || null,
			p_stays: values.stays
		});
		if (error?.message === 'too_many_helpers')
			return fail(400, { about, personProblem: 'many' as const });
		if (error) return failed('Saving a person who helps', about, error);
		if (brings) {
			// The person is saved by now: said as such, or someone new would be added once more.
			try {
				const lost = await saveBrings(locals.supabase, data, form);
				if (lost.length > 0) return { about, savedPerson: data, lost };
			} catch (error) {
				failed('Saving what a person brings', about, error as { message: string });
				return { about, savedPerson: data, bringsFailed: true };
			}
		}
		return { about, savedPerson: data };
	},

	removePerson: async ({ request, locals }: Event) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.from('move_helper').delete().eq('id', id);
		if (error) return failed('Removing a person who helps', id, error);
		return { about: id };
	},

	/** What is heavy: only what was changed on the form, so that two members do not undo each other. */
	heavy: async ({ request, locals, params }: Event) => {
		const about = 'heavy';
		const changes = parseHeavyForm(await request.formData());
		if (!changes) return fail(400, { about, heavyProblem: 'wrong' as const });
		const plan = await locals.supabase
			.from('move_plan')
			.select('id')
			.eq('listing_id', params.id)
			.maybeSingle();
		if (plan.error || !plan.data)
			return failed('Saving what is heavy', about, plan.error ?? { message: 'no plan' });
		const plan_id = plan.data.id;
		const gone = (prefix: string) =>
			changes.removed.filter((one) => one.startsWith(prefix)).map((one) => one.slice(2));
		for (const [column, ids] of [
			['furniture_id', gone('f:')],
			['id', gone('w:')]
		] as const) {
			if (ids.length === 0) continue;
			const { error } = await locals.supabase
				.from('move_heavy')
				.delete()
				.eq('plan_id', plan_id)
				.in(column, ids);
			if (error) return failed('Removing what is heavy', about, error);
		}
		// One at a time: what the other member has added meanwhile is no reason to lose the rest.
		for (const one of changes.added) {
			const { error } = await locals.supabase.from('move_heavy').insert({ ...one, plan_id });
			if (error?.message === 'too_many_heavy')
				return fail(400, { about, heavyProblem: 'many' as const });
			if (error && error.code !== '23505') return failed('Adding what is heavy', about, error);
		}
		return { about };
	},

	/** Adds a job to a part (without an id), or changes one and who does it. */
	job: async ({ request, locals }: Event) => {
		const form = await request.formData();
		const [id, part_id] = [formText(form, 'id'), formText(form, 'part')];
		const about = id || `new-job-${part_id}`;
		const { job, error: wrong } = parseJobForm(form);
		const refuse = (jobProblem: JobProblem) => fail(400, { about, jobProblem });
		if (wrong) return refuse(wrong);
		if (!id) {
			const part = await locals.supabase
				.from('move_part')
				.select('plan_id')
				.eq('id', part_id)
				.maybeSingle();
			if (part.error || !part.data)
				return failed('Adding a job', about, part.error ?? { message: 'the part is gone' });
			const { error } = await locals.supabase
				.from('move_job')
				.insert({ ...job, part_id, plan_id: part.data.plan_id });
			if (error?.message === 'too_many_jobs') return refuse('many');
			if (error) return failed('Adding a job', about, error);
			return { about };
		}
		const { data, error } = await locals.supabase
			.from('move_job')
			.update(job)
			.eq('id', id)
			.select('part_id, plan_id')
			.maybeSingle();
		if (error || !data) return failed('Changing a job', about, error ?? { message: 'it is gone' });
		// Only what was changed here: a friend may have taken or left it meanwhile.
		const all = (field: string) => form.getAll(field).filter((one) => typeof one === 'string');
		const [had, who] = [all('had'), all('who')];
		const gone = had.filter((one) => !who.includes(one));
		if (gone.length > 0) {
			const { error } = await locals.supabase
				.from('move_helper_job')
				.delete()
				.eq('job_id', id)
				.in('helper_id', gone);
			if (error) return failed('Taking a job away', about, error);
		}
		for (const helper_id of who.filter((one) => !had.includes(one))) {
			const { error } = await locals.supabase
				.from('move_helper_job')
				.insert({ ...data, job_id: id, helper_id });
			// They don't come to the part any more.
			if (error?.code === '23503') return refuse('left');
			if (error && error.code !== '23505') return failed('Giving a job', about, error);
		}
		return { about };
	},

	removeJob: async ({ request, locals }: Event) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.from('move_job').delete().eq('id', id);
		if (error) return failed('Removing a job', id, error);
		return { about: id };
	},

	/** What friends are asked to bring, and about food. */
	asks: async ({ request, locals, params }: Event) => {
		const about = 'asks';
		const parsed = parseAsksForm(await request.formData());
		if (!parsed.ok) return fail(400, { about, asksProblem: true });
		const { asks, question, again, take, leave } = parsed.values;
		const { error } = await locals.supabase.rpc('set_move_asks', {
			p_listing_id: params.id,
			p_asks: asks,
			p_food_question: question,
			p_again: again
		});
		if (error) return failed('Saving what friends are asked to bring', about, error);
		for (const [ids, from_friends] of [
			[take, true],
			[leave, false]
		] as const) {
			if (ids.length === 0) continue;
			const { error } = await locals.supabase
				.from('move_item')
				.update({ from_friends })
				.in('id', ids);
			if (error) return failed('Saving which things friends can bring', about, error);
		}
		return { about };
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
	heavyProblem?: 'many' | 'wrong';
	jobProblem?: JobProblem;
	asksProblem?: boolean;
	savedPart?: string;
	savedPerson?: string;
	/** What someone else brings already, and that the rest of it could not be saved. */
	lost?: string[];
	bringsFailed?: boolean;
	/** The link that opening the invite made; null when one worked already. */
	madeLink?: string | null;
};
