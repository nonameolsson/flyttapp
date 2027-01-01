import type { SupabaseClient } from '@supabase/supabase-js';
import type { Landlord } from '#lib/landlords.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/** The landlord catalog (spec 7.10), readable by every member. Null when it cannot be read. */
export async function readLandlords(
	supabase: SupabaseClient<Database>
): Promise<Landlord[] | null> {
	const { data, error } = await supabase
		.from('landlord')
		.select(
			'id, name, municipality, municipalities, website, vacancy_url, boio_slug, has_queue, queue_url, queue_renew_months, queue_costs'
		)
		.order('municipality')
		.order('name');
	if (error) {
		console.error('Loading landlords failed', error.message);
		return null;
	}
	return data;
}

/**
 * The catalog, empty when it cannot be read, for example before the landlord
 * migration is applied, so the pages that show it keep working.
 */
export async function loadLandlords(supabase: SupabaseClient<Database>): Promise<Landlord[]> {
	return (await readLandlords(supabase)) ?? [];
}
