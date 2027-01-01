import type { SupabaseClient } from '@supabase/supabase-js';
import { applicationReadiness, type Readiness } from '#lib/finance/readiness.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The household's "Redo att söka" checklist (spec 7.5), read as the member.
 * The finance profiles stay on the server: give a page only what the checklist
 * makes of them. Null when it cannot be read.
 */
export async function loadReadiness(supabase: SupabaseClient<Database>): Promise<Readiness | null> {
	const [members, finances, checks] = await Promise.all([
		supabase.from('profile').select('id').order('created_at'),
		supabase.from('finance_profile').select('*'),
		supabase.from('application_check').select('*')
	]);
	const error = members.error ?? finances.error ?? checks.error;
	if (error || !members.data || !finances.data || !checks.data) {
		console.error('Loading the checklist failed', error?.code, error?.message);
		return null;
	}
	return applicationReadiness(
		members.data.map((member) => member.id),
		finances.data,
		checks.data,
		// Swedish papers, dated in Sweden.
		new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
	);
}
