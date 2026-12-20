import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from './supabase.ts';

export type InviteResult =
	{ ok: true; message: string } | { ok: false; status: number; message: string };

/**
 * Invites someone to the member's household by email (spec 7.1). An address
 * with an account joins at once; a new person gets Supabase's invitation
 * email, and creating their account adds them (see handle_new_user()). Used
 * by Settings > Household and the setup wizard.
 */
export async function inviteMember(
	locals: App.Locals,
	email: string,
	origin: string
): Promise<InviteResult> {
	const { data: result, error } = await locals.supabase.rpc('invite_household_member', {
		p_email: email
	});
	if (error) return { ok: false, status: 400, message: databaseErrorMessage(error.message) };

	if (result === 'joined') return { ok: true, message: m.household_member_joined({ email }) };

	const cancelInvitation = () =>
		locals.supabase
			.from('household_invitation')
			.delete()
			.eq('email', email)
			.is('accepted_at', null);

	if (!SUPABASE_SECRET_KEY) {
		console.error('Sending invitations needs SUPABASE_SECRET_KEY');
		await cancelInvitation();
		return { ok: false, status: 500, message: m.error_invites_not_configured() };
	}

	const { error: sendError } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
		redirectTo: `${origin}/auth/confirm`
	});
	if (sendError) {
		console.error('Sending invitation failed', sendError.message);
		await cancelInvitation();
		return { ok: false, status: 502, message: m.error_invite_email_failed() };
	}

	return { ok: true, message: m.household_invite_sent({ email }) };
}
