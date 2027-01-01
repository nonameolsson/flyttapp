import { error, fail } from '@sveltejs/kit';
import { parseHouseholdSizeForm } from '#lib/contact.ts';
import { parseFinanceForm } from '#lib/finance/finance.ts';
import { parseCheckForm } from '#lib/finance/readiness.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// Row-level security limits every query to this household. No await parent():
	// it would wait for the layout's queries before these could start.
	const [members, finances, checks, links] = await Promise.all([
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase.from('finance_profile').select('*'),
		locals.supabase.from('application_check').select('*'),
		// The links in use, for who sees the guarantor.
		locals.supabase
			.from('share_link')
			.select('fields')
			.is('revoked_at', null)
			.gt('expires_at', new Date().toISOString())
	]);
	if (members.error || finances.error) error(500, 'Finances could not be loaded');
	// The checklist is a help: without it the card shows every item as missing.
	if (checks.error) console.error('Loading the checklist failed', checks.error.message);

	if (links.error) console.error('Loading the links failed', links.error.message);
	const showing = links.data?.filter(({ fields }) => fields.includes('guarantor')).length ?? 0;

	return {
		members: members.data,
		finances: finances.data,
		checks: checks.data ?? [],
		guarantorLinks: { showing, without: (links.data?.length ?? 0) - showing }
	};
};

/** The typed values, so a rejected form keeps what the user wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

async function householdId(locals: App.Locals): Promise<string | null> {
	const { data } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', locals.user!.id)
		.single();
	return data?.household_id ?? null;
}

export const actions: Actions = {
	/** One item on the "ready to apply" checklist (spec 7.5): ready, date and note. */
	check: async ({ request, locals }) => {
		const parsed = parseCheckForm(await request.formData());
		if (!parsed.ok) return fail(400, { checkProblem: parsed.problem });
		const { user_id, item, ...fields } = parsed.value;

		// Update first; insert when the member has no row for the item yet.
		const { data: updated, error: updateError } = await locals.supabase
			.from('application_check')
			.update(fields)
			.eq('user_id', user_id)
			.eq('item', item)
			.select('item');
		let saveError = updateError;
		if (!saveError && (updated ?? []).length === 0) {
			({ error: saveError } = await locals.supabase
				.from('application_check')
				.insert({ user_id, item, ...fields }));
		}
		if (saveError) {
			console.error('Saving the checklist failed', saveError.code, saveError.message);
			return fail(500, { checkProblem: 'failed' as const });
		}
		return { checkSaved: item };
	},

	/** One member's employment, income, savings and optional facts (spec 7.5). */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const member = formText(form, 'member');
		const parsed = parseFinanceForm(form);
		if (!parsed.ok) {
			return fail(400, { member, errors: parsed.errors, values: typedValues(form) });
		}

		// Update first; insert when the member has no profile yet. (An upsert
		// would also try to update user_id, which members may not change.)
		const { data: updated, error: updateError } = await locals.supabase
			.from('finance_profile')
			.update(parsed.value)
			.eq('user_id', member)
			.select('user_id');
		let saveError = updateError;
		if (!saveError && (updated ?? []).length === 0) {
			({ error: saveError } = await locals.supabase
				.from('finance_profile')
				.insert({ user_id: member, ...parsed.value }));
		}
		if (saveError) {
			console.error('Saving finances failed', saveError.code, saveError.message);
			return fail(500, { member, saveFailed: true, values: typedValues(form) });
		}
		return { member, saved: true };
	},

	/** Whether someone guarantees the rent, a yes or no: never who it is (spec 7.5, 10). */
	guarantor: async ({ request, locals }) => {
		const has_guarantor = (await request.formData()).get('has_guarantor') === 'on';
		const { error: saveError } = await locals.supabase
			.from('household')
			.update({ has_guarantor })
			.eq('id', (await householdId(locals)) ?? '');
		if (saveError) {
			console.error('Saving the guarantor failed', saveError.code, saveError.message);
			return fail(500, { guarantorFailed: true });
		}
		return { guarantorSaved: true };
	},

	/** Adults and children who will live in the home, for the landlord summary (spec 7.5). */
	size: async ({ request, locals }) => {
		const form = await request.formData();
		const [household, { count }] = await Promise.all([
			householdId(locals),
			locals.supabase.from('profile').select('id', { count: 'exact', head: true })
		]);
		if (!count) return fail(500, { sizeError: m.error_generic() });
		const parsed = parseHouseholdSizeForm(form, count);
		if (!parsed.ok) {
			return fail(400, { sizeError: m.household_size_invalid(), sizeWrong: parsed.wrong });
		}

		const { error: saveError } = await locals.supabase
			.from('household')
			.update(parsed.value)
			.eq('id', household ?? '');
		if (saveError) {
			console.error('Saving the household size failed', saveError.code, saveError.message);
			return fail(500, { sizeError: m.error_generic() });
		}
		return { sizeSaved: true };
	}
};
