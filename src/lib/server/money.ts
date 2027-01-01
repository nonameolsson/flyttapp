import type { SupabaseClient } from '@supabase/supabase-js';
import { fail } from '@sveltejs/kit';
import { combinedIncome, costSettings, parseCostForm, type CostSettings } from '#lib/costs.ts';
import { mentionsPets } from '#lib/listings/questions.ts';
import type { Rows } from '#lib/server/readiness.ts';
import type { Database, FinanceProfileRow } from '#lib/supabase/database.types.ts';

/**
 * The household's cost estimates and its combined income (spec 7.2, 7.5).
 * Row-level security keeps both to the signed-in user's household. The income
 * stays on the server: give a page only `incomeRatio()` for each home.
 */
export async function loadMoney(
	supabase: SupabaseClient<Database>,
	/** For a page that has asked for them already. */
	financeRows: Rows<Pick<FinanceProfileRow, 'user_id' | 'monthly_income' | 'pets'>> = supabase
		.from('finance_profile')
		.select('user_id, monthly_income, pets')
): Promise<{
	costs: CostSettings;
	income: number | null;
	/** The members who have filled in an income; null when it could not be read. */
	filledIn: string[] | null;
	/** Whether a member has said that they have pets. */
	hasPets: boolean;
}> {
	const [household, finances] = await Promise.all([
		// '*' so the page keeps working (with default estimates) before the
		// migration that adds the cost columns is applied.
		supabase.from('household').select('*').maybeSingle(),
		financeRows
	]);
	if (household.error) console.error('Loading cost settings failed', household.error.message);
	if (finances.error) console.error('Loading incomes failed', finances.error.message);

	return {
		costs: costSettings(household.data ?? {}),
		income: combinedIncome((finances.data ?? []).map((row) => row.monthly_income)),
		filledIn:
			finances.data?.filter((row) => row.monthly_income !== null).map((row) => row.user_id) ?? null,
		hasPets: (finances.data ?? []).some((row) => mentionsPets(row.pets))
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
 * A form action's answer to saving the cost estimates:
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
