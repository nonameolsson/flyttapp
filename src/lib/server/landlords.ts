import type { SupabaseClient } from '@supabase/supabase-js';
import type { Landlord } from '#lib/landlords.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The landlord catalog (spec 7.10), readable by every member. Empty when it
 * cannot be read, for example before the landlord migration is applied, so
 * the pages that show it keep working.
 */
export async function loadLandlords(supabase: SupabaseClient<Database>): Promise<Landlord[]> {
	const { data, error } = await supabase
		.from('landlord')
		.select('id, name, municipality, municipalities, website, vacancy_url, boio_slug')
		.order('municipality')
		.order('name');
	if (error) {
		console.error('Loading landlords failed', error.message);
		return [];
	}
	return data;
}
