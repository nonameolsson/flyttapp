import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { invitedNotice } from '#lib/household.ts';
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
 * Tells someone who has a household of their own that they are invited to this
 * one, in their in-app list. The invitation waits on their Members page either
 * way, so a failure is only logged.
 */
async function tellInvited(locals: App.Locals, email: string): Promise<void> {
	try {
		const admin = createAdminClient();
		const [{ data: me }, { data: household }, { data: invited, error }] = await Promise.all([
			locals.supabase.from('profile').select('display_name').eq('id', locals.user!.id).single(),
			locals.supabase.from('household').select('name').single(),
			admin.from('profile').select('id, language').eq('email', email).single()
		]);
		if (error) throw error;
		const notice = invitedNotice(me?.display_name ?? null, household?.name ?? '', invited.language);
		const { error: insertError } = await admin
			.from('notification')
			.insert({ user_id: invited.id, kind: 'household_changed', listing_id: null, ...notice });
		if (insertError) throw insertError;
	} catch (err) {
		console.error('Telling the invited person failed', err);
	}
}

/** The household's member who was invited and has never signed in, by id. */
async function waitingMember(locals: App.Locals, id: string): Promise<string | null> {
	const { data: waiting, error } = await locals.supabase.rpc('household_waiting_members');
	if (error) console.error('Reading waiting members failed', error);
	if (!waiting?.some((member) => member.user_id === id)) return null;
	const { data } = await locals.supabase.from('profile').select('email').eq('id', id).single();
	return data?.email ?? null;
}

/** Sends the invitation email again to a member who has not signed in yet. */
export async function resendInvitation(
	locals: App.Locals,
	id: string,
	origin: string
): Promise<InviteResult> {
	const email = await waitingMember(locals, id);
	if (!email) return { ok: false, status: 404, message: m.household_not_waiting() };
	const sent = await sendInvitationEmail(email, origin);
	if (sent === 'sent') return { ok: true, message: m.household_invite_sent({ email }) };
	if (sent === 'not_needed') return { ok: false, status: 404, message: m.household_not_waiting() };
	return {
		ok: false,
		status: 502,
		message:
			sent === 'not_configured' ? m.error_invites_not_configured() : m.error_invite_email_failed()
	};
}

/**
 * Withdraws the invitation of a member who has not signed in yet: they leave
 * the household, and the unused account the invitation made is deleted, so
 * nothing about them is kept. If deleting fails they are still out.
 */
export async function withdrawInvitation(locals: App.Locals, id: string): Promise<InviteResult> {
	const email = await waitingMember(locals, id);
	if (!email) return { ok: false, status: 404, message: m.household_not_waiting() };
	const { error } = await locals.supabase.rpc('remove_household_member', { p_user_id: id });
	if (error) return { ok: false, status: 400, message: databaseErrorMessage(error.message) };
	try {
		const { error: deleteError } = await createAdminClient().auth.admin.deleteUser(id);
		if (deleteError) throw deleteError;
	} catch (err) {
		console.error('Deleting an unused account failed', err);
	}
	return { ok: true, message: m.household_invitation_cancelled({ email }) };
}

/**
 * Invites someone to the member's household by email (spec 7.1). An address
 * with an account and a household of their own is asked in the app; one
 * with an account only joins at once, and is emailed if it has never been used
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

	if (result === 'asked') {
		await tellInvited(locals, email);
		return { ok: true, message: m.household_invite_asked({ email }) };
	}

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
