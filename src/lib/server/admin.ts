import { error } from '@sveltejs/kit';
import { FIRST_ADMIN_EMAIL } from '$app/env/private';
import { isFirstAdminEmail } from '#lib/admin.ts';
import { createAdminClient } from '#lib/server/supabase.ts';

/**
 * Whether the signed-in user is an admin (a row in `app_admin`). False when
 * the check fails, for example before the admin migration is applied, so the
 * rest of the app keeps working.
 *
 * When the user is not an admin but signed in with FIRST_ADMIN_EMAIL, and the
 * project has no admin yet, they become the first one here.
 */
export async function isAdmin(locals: App.Locals): Promise<boolean> {
	if (!locals.user) return false;
	const { data, error: rpcError } = await locals.supabase.rpc('is_admin');
	if (!rpcError && data === true) return true;
	if (rpcError || !isFirstAdminEmail(FIRST_ADMIN_EMAIL, locals.user.email)) return false;
	return claimFirstAdmin(locals.user.id);
}

/** Makes the user the first admin if there is none yet; false otherwise or on failure. */
async function claimFirstAdmin(userId: string): Promise<boolean> {
	try {
		const { data, error: rpcError } = await createAdminClient().rpc('claim_first_admin', {
			p_user: userId
		});
		if (rpcError) throw new Error(rpcError.message);
		if (data === true) console.info('Admin: the first admin was granted from FIRST_ADMIN_EMAIL');
		return data === true;
	} catch (claimError) {
		console.error('Admin: claiming the first admin failed', claimError);
		return false;
	}
}

/**
 * Stops the request unless the user is an admin. Answers 404, so the admin
 * page looks like it does not exist to everyone else. Call it in every load
 * and action: some admin actions use the secret key, which bypasses RLS.
 */
export async function requireAdmin(locals: App.Locals): Promise<void> {
	if (!(await isAdmin(locals))) error(404, 'Not Found');
}
