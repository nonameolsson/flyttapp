import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from './supabase.ts';

/**
 * `emailFailed`: they are in the household, but the email that should tell
 * them could not be sent, and the message says so.
 */
export type InviteResult =
	| { ok: true; message: string; emailFailed?: true }
	| { ok: false; status: number; message: string };

type EmailResult = 'sent' | 'not_needed' | 'not_configured' | 'failed';

/**
 * Sends Supabase's invitation email, with a link that signs the person in. An
 * account that has never been used gets a fresh one; Supabase refuses an
 * account whose address is confirmed, which needs no invitation.
 */
export async function sendInvitationEmail(email: string, origin: string): Promise<EmailResult> {
	if (!SUPABASE_SECRET_KEY) {
		console.error('Sending invitations needs SUPABASE_SECRET_KEY');
		return 'not_configured';
	}
	const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
		redirectTo: `${origin}/auth/confirm`
	});
	if (!error) return 'sent';
	if (error.code === 'email_exists') return 'not_needed';
	console.error('Sending invitation failed', error.code, error.message);
	return 'failed';
}

/**
 * Tells someone whose existing account was just added to a household. Members
 * who use the app see it there; one who has never signed in gets the
 * invitation email, or they would never know. They stay added if it fails.
 */
export async function emailAddedMember(
	email: string,
	origin: string
): Promise<{ message: string; emailFailed?: true }> {
	const sent = await sendInvitationEmail(email, origin);
	if (sent === 'sent') return { message: m.household_member_joined_emailed({ email }) };
	if (sent === 'not_needed') return { message: m.household_member_joined({ email }) };
	return { message: m.household_member_joined_email_failed({ email }), emailFailed: true };
}

/**
 * Invites someone to the member's household by email (spec 7.1). An address
 * with an account joins at once, and is emailed if it has never been used
 * (emailAddedMember()); a new person gets Supabase's invitation email, and
 * creating their account adds them (see handle_new_user()). Used by
 * Settings > Household and the setup wizard.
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

	if (result === 'joined') return { ok: true, ...(await emailAddedMember(email, origin)) };

	const cancelInvitation = () =>
		locals.supabase
			.from('household_invitation')
			.delete()
			.eq('email', email)
			.is('accepted_at', null);

	const sent = await sendInvitationEmail(email, origin);
	if (sent === 'not_configured') {
		await cancelInvitation();
		return { ok: false, status: 500, message: m.error_invites_not_configured() };
	}
	if (sent !== 'sent') {
		await cancelInvitation();
		return { ok: false, status: 502, message: m.error_invite_email_failed() };
	}

	return { ok: true, message: m.household_invite_sent({ email }) };
}
