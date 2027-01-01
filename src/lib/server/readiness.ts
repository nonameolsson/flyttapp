import type { SupabaseClient } from '@supabase/supabase-js';
import { applicationReadiness, type Readiness } from '#lib/finance/readiness.ts';
import type { Database, FinanceProfileRow } from '#lib/supabase/database.types.ts';

/** An answer from the database, or one on its way. */
export type Rows<Row> = PromiseLike<{
	data: Row[] | null;
	error: { code: string; message: string } | null;
}>;

/**
 * The household's "Redo att söka" checklist (spec 7.5), read as the member.
 * The finance profiles stay on the server: give a page only what the checklist
 * makes of them. Null when it cannot be read. A page that has asked for the
 * members (oldest first) or the finance profiles already passes them on.
 */
export async function loadReadiness(
	supabase: SupabaseClient<Database>,
	memberRows: Rows<{ id: string }> = supabase.from('profile').select('id').order('created_at'),
	financeRows: Rows<FinanceProfileRow> = supabase.from('finance_profile').select('*')
): Promise<Readiness | null> {
	const [members, finances, checks] = await Promise.all([
		memberRows,
		financeRows,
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
