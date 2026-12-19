import { fail } from '@sveltejs/kit';
import { parseCostForm } from '#lib/costs.ts';
import { loadMoney } from '#lib/server/money.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// The rent the income meets is shown, never the incomes.
	return await loadMoney(locals.supabase);
};

/** The typed values, so a rejected form keeps what the user wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

export const actions: Actions = {
	/** The household's cost estimates and income multiple (spec 7.2, 7.5). */
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseCostForm(form);
		if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });

		const { data: profile } = await locals.supabase
			.from('profile')
			.select('household_id')
			.eq('id', locals.user!.id)
			.single();
		const { error: saveError } = await locals.supabase
			.from('household')
			.update(parsed.value)
			.eq('id', profile?.household_id ?? '');
		if (saveError) {
			console.error('Saving cost settings failed', saveError.code, saveError.message);
			return fail(500, { saveFailed: true, values: typedValues(form) });
		}
		return { saved: true };
	}
};
