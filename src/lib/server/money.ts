import type { SupabaseClient } from '@supabase/supabase-js';
import { costSettings, rentLimit, type CostSettings } from '#lib/costs.ts';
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
