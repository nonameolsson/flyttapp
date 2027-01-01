import { error, fail } from '@sveltejs/kit';
import { databaseErrorCode } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import {
	alreadyNoted,
	isDay,
	nextRenewal,
	parseQueueForm,
	todayIn,
	type QueueErrors,
	type QueueInput
} from '#lib/queues.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Housing queues (spec 7.14): each member's queues, how long they have been
 * in them and when each must be renewed. Row-level security limits every
 * query to the household. The app never computes queue points.
 */

/** Today in the signed-in member's time zone, and the landlords they do not want suggested. */
async function preferences(locals: App.Locals) {
	const { data } = await locals.supabase
		.from('user_preferences')
		.select('time_zone, hidden_queue_suggestions')
		.eq('user_id', locals.user!.id)
		.maybeSingle();
	return {
		day: todayIn(data?.time_zone ?? 'Europe/Stockholm'),
		hidden: data?.hidden_queue_suggestions ?? []
	};
}

const today = async (locals: App.Locals) => (await preferences(locals)).day;

/**
 * The municipalities the household searches in: each area's town's, or the
 * area's name when it was typed by hand. A nicety: without them the page only
 * has no suggestions.
 */
async function municipalities(locals: App.Locals): Promise<string[]> {
	const { data, error: failed } = await locals.supabase
		.from('search_area')
		.select('name, town(municipality)');
	if (failed) {
		console.error('Loading areas for queues failed', failed.message);
		return [];
	}
	const names = data.map((area) => area.town?.municipality ?? area.name);
	return [...new Set(names)];
}

async function context(locals: App.Locals) {
	const [members, landlords] = await Promise.all([
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase
			.from('landlord')
			.select(
				'id, name, website, municipality, municipalities, has_queue, queue_url, queue_renew_months, queue_costs'
			)
			.order('name')
	]);
	if (members.error || landlords.error) error(500, 'Queues could not be loaded');
	return { members: members.data, landlords: landlords.data };
}

export const load: PageServerLoad = async ({ locals }) => {
	const [{ members, landlords }, queues, { day, hidden }, places] = await Promise.all([
		context(locals),
		locals.supabase
			.from('housing_queue')
			.select(
				'id, user_id, landlord_id, name, url, joined_on, renew_every_months, never_renew, last_renewed_on, note'
			)
			.order('created_at'),
		preferences(locals),
		municipalities(locals)
	]);
	if (queues.error) {
		console.error('Loading queues failed', queues.error.message);
		error(500, 'Queues could not be loaded');
	}
	return {
		members,
		landlords,
		queues: queues.data,
		today: day,
		municipalities: places,
		hiddenSuggestions: hidden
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

async function parse(form: FormData, locals: App.Locals) {
	const [{ members, landlords }, day] = await Promise.all([context(locals), today(locals)]);
	return parseQueueForm(
		form,
		day,
		members.map((member) => member.id),
		landlords.map((landlord) => landlord.id)
	);
}

/** Whether the member has the queue already; when that cannot be read, it is saved. */
async function isDouble(locals: App.Locals, queue: QueueInput, except?: string): Promise<boolean> {
	const { data, error: failed } = await locals.supabase
		.from('housing_queue')
		.select('id, user_id, landlord_id, name')
		.eq('user_id', queue.user_id);
	if (failed) console.error('Looking for the same queue failed', failed.message);
	return alreadyNoted(queue, data ?? [], except);
}

function saveFailed(id: string, err: { message: string; code?: string }, form: FormData) {
	const code = databaseErrorCode(err.message);
	if (!code) console.error('Saving a queue failed', err.code, err.message);
	return fail(code ? 400 : 500, { id, saveError: code ?? 'failed', values: typedValues(form) });
}

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const form = await request.formData();
		// "I've joined" has its own form, in the suggestion's row.
		const id = formText(form, 'join') ? 'join' : 'new';
		const parsed = await parse(form, locals);
		if (!parsed.ok) return fail(400, { id, errors: parsed.errors, values: typedValues(form) });
		if (await isDouble(locals, parsed.value)) {
			const errors: QueueErrors = { queue: 'exists' };
			return fail(400, { id, errors, values: typedValues(form) });
		}
		const { data, error: insertError } = await locals.supabase
			.from('housing_queue')
			.insert(parsed.value)
			.select('id')
			.single();
		if (insertError) return saveFailed(id, insertError, form);
		return { added: data.id };
	},

	save: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		if (!id) return fail(400, { actionError: true });
		const parsed = await parse(form, locals);
		if (!parsed.ok) return fail(400, { id, errors: parsed.errors, values: typedValues(form) });
		if (await isDouble(locals, parsed.value, id)) {
			const errors: QueueErrors = { queue: 'exists' };
			return fail(400, { id, errors, values: typedValues(form) });
		}
		const { error: updateError } = await locals.supabase
			.from('housing_queue')
			.update(parsed.value)
			.eq('id', id);
		if (updateError) return saveFailed(id, updateError, form);
		return { saved: id };
	},

	/** "I've renewed / logged in": the last renewal is today, so the warning goes. */
	renew: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const day = await today(locals);
		const { data, error: updateError } = await locals.supabase
			.from('housing_queue')
			.update({ last_renewed_on: day })
			.eq('id', id)
			.select('joined_on, last_renewed_on, renew_every_months')
			.maybeSingle();
		if (updateError || !data) {
			if (updateError) console.error('Renewing a queue failed', updateError.message);
			return fail(updateError ? 500 : 404, { actionError: true });
		}
		return { renewed: id, next: nextRenewal(data) };
	},

	/** Takes a renewal tapped by mistake back: the last renewal is what it was. */
	unrenew: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const before = formText(form, 'last_renewed_on');
		if (!id || (before !== '' && !isDay(before))) return fail(400, { actionError: true });
		const { error: updateError } = await locals.supabase
			.from('housing_queue')
			.update({ last_renewed_on: before || null })
			.eq('id', id);
		if (updateError) {
			console.error('Undoing a renewal failed', updateError.message);
			return fail(500, { actionError: true });
		}
		return { unrenewed: id };
	},

	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		if (!id) return fail(400, { actionError: true });
		const { error: deleteError } = await locals.supabase
			.from('housing_queue')
			.delete()
			.eq('id', id);
		if (deleteError) {
			console.error('Removing a queue failed', deleteError.message);
			return fail(500, { actionError: true });
		}
		return { removed: true };
	},

	/** "Not interested" in a suggested queue, or showing it again; only for the member themselves. */
	suggestion: async ({ request, locals }) => {
		const form = await request.formData();
		const landlord = formText(form, 'landlord');
		if (!landlord) return fail(400, { actionError: true });
		const { error: saveError } = await locals.supabase.rpc('set_queue_suggestion_hidden', {
			p_landlord: landlord,
			p_hidden: formText(form, 'hidden') === 'true'
		});
		if (saveError) {
			console.error('Hiding a suggested queue failed', saveError.message);
			return fail(500, { actionError: true });
		}
		return { suggestion: landlord };
	}
};
