import { databaseErrorMessage } from '#lib/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from '#lib/server/supabase.ts';

export type DeleteAccountResult = { ok: true } | { ok: false; message: string };

/**
 * Deletes the signed-in user's account (spec 7.1, 10).
 *
 * First the user leaves their household, with the same rules as leaving it on
 * the Members page: their finance profile, alerts and reminders go, and the
 * last member must have confirmed that the household and everything in it is
 * deleted (`leave_household()`, which refuses with `last_member` otherwise).
 * Then the auth user is deleted, and the profile, language and alert settings,
 * push subscriptions and admin role go with it (on delete cascade). Listings,
 * notes and statuses the user wrote stay with the other member, without a name.
 *
 * If deleting the auth user fails, the user is left without a household and
 * can try again from /onboarding.
 */
export async function deleteAccount(
	locals: App.Locals,
	deleteHousehold: boolean
): Promise<DeleteAccountResult> {
	const userId = locals.user?.id;
	if (!userId) return { ok: false, message: m.error_generic() };

	const { data: profile, error: profileError } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', userId)
		.single();
	if (profileError || !profile) {
		console.error('Reading the profile before deleting the account failed', profileError);
		return { ok: false, message: m.error_generic() };
	}

	if (profile.household_id) {
		const { error } = await locals.supabase.rpc('leave_household', {
			p_delete_household: deleteHousehold
		});
		if (error) return { ok: false, message: databaseErrorMessage(error.message) };
	}

	const { error: deleteError } = await createAdminClient().auth.admin.deleteUser(userId);
	if (deleteError) {
		console.error('Deleting the auth user failed', deleteError.code, deleteError.message);
		return { ok: false, message: m.error_generic() };
	}

	// The session belongs to a user who no longer exists: clear its cookies here.
	await locals.supabase.auth.signOut({ scope: 'local' });
	return { ok: true };
}
