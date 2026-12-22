import type { SupabaseClient } from '@supabase/supabase-js';
import { fail } from '@sveltejs/kit';
import { costSettings, parseCostForm, rentLimit, type CostSettings } from '#lib/costs.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The household's cost estimates and the highest rent its combined income
 * meets under the landlord's rule (spec 7.2, 7.5). Row-level security keeps
 * both to the signed-in user's household. The incomes stay on the server:
 * only the limit goes to the page.
 */
export async function loadMoney(
	supabase: SupabaseClient<Database>
): Promise<{ costs: CostSettings; rentLimit: number | null }> {
	const [household, finances] = await Promise.all([
		// '*' so the page keeps working (with default estimates) before the
		// migration that adds the cost columns is applied.
		supabase.from('household').select('*').maybeSingle(),
		supabase.from('finance_profile').select('monthly_income')
	]);
	if (household.error) console.error('Loading cost settings failed', household.error.message);
	if (finances.error) console.error('Loading incomes failed', finances.error.message);

	const costs = costSettings(household.data ?? {});
	return {
		costs,
		rentLimit: rentLimit(
			(finances.data ?? []).map((row) => row.monthly_income),
			costs.incomeMultiple
		)
	};
}

/** The typed values, so a rejected form keeps what the user wrote. */
function typedValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) {
		if (typeof value === 'string') values[key] = value;
	}
	return values;
}

/**
 * A form action's answer to saving the cost estimates or the income multiple:
 * only the fields the form sent are changed.
 */
export async function saveCosts(
	supabase: SupabaseClient<Database>,
	userId: string,
	form: FormData
) {
	const parsed = parseCostForm(form);
	if (!parsed.ok) return fail(400, { errors: parsed.errors, values: typedValues(form) });
	if (Object.keys(parsed.value).length === 0) return { costsSaved: true };

	const { data: profile } = await supabase
		.from('profile')
		.select('household_id')
		.eq('id', userId)
		.single();
	const { error: saveError } = await supabase
		.from('household')
		.update(parsed.value)
		.eq('id', profile?.household_id ?? '');
	if (saveError) {
		console.error('Saving cost settings failed', saveError.code, saveError.message);
		return fail(500, { saveFailed: true, values: typedValues(form) });
	}
	return { costsSaved: true };
}
