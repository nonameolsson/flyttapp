import type { SupabaseClient } from '@supabase/supabase-js';
import { costSettings, detectDeposit, moveInCost } from '#lib/costs.ts';
import type { CostInput } from '#lib/move-costs.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * What a move costs (issue #425, spec 7.19), with the member's own client: RLS
 * keeps it to the household. The ad's text is read here, so that it does not
 * have to follow the page.
 */

const COLUMNS =
	'id, kind, home_of, name, amount, old_rent, paid_amount, payer, payer_id, payer_helper, payer_name, repaid_at, repaid_by, settled_at, created_at, updated_at, helper:move_helper (name)';

/** What the sums are made of, without the plan's own tasks; null when it could not be read. */
export async function loadCosts(
	supabase: SupabaseClient<Database>,
	listingId: string,
	planId: string
): Promise<Pick<CostInput, 'rows' | 'moveInCost' | 'items'> | null> {
	const [rows, items, listing, household] = await Promise.all([
		supabase.from('move_cost').select(COLUMNS).eq('plan_id', planId).order('created_at'),
		supabase
			.from('move_item')
			.select('list, price, done_at, how, sold_for, from_friends, bringer:move_helper (name)')
			.eq('plan_id', planId)
			.in('list', ['buy', 'part']),
		supabase
			.from('listing')
			.select('title, description, rent_sek, utilities_sek, contract_type, listing_source (source)')
			.eq('id', listingId)
			.maybeSingle(),
		supabase.from('household').select('move_in_deposit_months').maybeSingle()
	]);
	const failed = rows.error ?? items.error ?? listing.error ?? household.error;
	if (failed || !rows.data || !items.data || !listing.data) {
		console.error('Loading what a move costs failed', failed?.code, failed?.message);
		return null;
	}
	const { title, description, listing_source, ...home } = listing.data;
	return {
		rows: rows.data,
		items: items.data,
		moveInCost: moveInCost(
			{
				...home,
				sources: listing_source,
				deposit: detectDeposit(`${title ?? ''}\n${description ?? ''}`)
			},
			costSettings(household.data ?? {})
		)
	};
}
