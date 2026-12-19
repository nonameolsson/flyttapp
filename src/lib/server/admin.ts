import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * Whether the signed-in user is an admin (a row in `app_admin`). False when
 * the check fails, for example before the admin migration is applied, so the
 * rest of the app keeps working.
 */
export async function isAdmin(supabase: SupabaseClient<Database>): Promise<boolean> {
	const { data, error: rpcError } = await supabase.rpc('is_admin');
	return !rpcError && data === true;
}

/**
 * Stops the request unless the user is an admin. Answers 404, so the admin
 * page looks like it does not exist to everyone else. Call it in every load
 * and action: some admin actions use the secret key, which bypasses RLS.
 */
export async function requireAdmin(locals: App.Locals): Promise<void> {
	if (!locals.user || !(await isAdmin(locals.supabase))) error(404, 'Not Found');
}
