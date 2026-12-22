import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { addedNotice, invitedNotice } from '#lib/household.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from './supabase.ts';

/**
 * `email`: the address it was about. `emailFailed`: they are in the household, but the email that should tell
 * them could not be sent, and the message says so.
 */
export type InviteResult =
	| { ok: true; message: string; email: string; emailFailed?: true }
	| { ok: false; status: number; message: string };

/** `limited`: the email service's hourly limit is reached. */
type EmailResult = 'sent' | 'not_needed' | 'not_configured' | 'limited' | 'failed';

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
	if (error.code === 'over_email_send_rate_limit' || error.status === 429) return 'limited';
	return 'failed';
}

/** Why an invitation that did not go out failed. */
export function inviteEmailError(sent: Exclude<EmailResult, 'sent'>): string {
	if (sent === 'not_configured') return m.error_invites_not_configured();
	return sent === 'limited' ? m.error_invite_email_limit() : m.error_invite_email_failed();
}

/** Who invited someone, and to which household, for the notification. */
type Inviter = { name: string | null; household: string };

/**
 * Tells someone whose existing account was just added to a household. One who
 * has never signed in gets the invitation email, or they would never know, and
 * stays added if it fails; one who uses the app gets a notification there.
 */
export async function emailAddedMember(
	email: string,
	origin: string,
	inviter: () => Promise<Inviter>
): Promise<{ message: string; emailFailed?: true }> {
	const sent = await sendInvitationEmail(email, origin);
	if (sent === 'sent') return { message: m.household_member_joined_emailed({ email }) };
	if (sent === 'not_needed') {
		await tellInApp(email, inviter, addedNotice);
		return { message: m.household_member_joined({ email }) };
	}
	return {
		message:
			sent === 'limited'
				? m.household_member_joined_email_limit({ email })
				: m.household_member_joined_email_failed({ email }),
		emailFailed: true
	};
}

/** The signed-in member and their household. */
async function memberInviting(locals: App.Locals): Promise<Inviter> {
	const [{ data: me }, { data: household }] = await Promise.all([
		locals.supabase.from('profile').select('display_name').eq('id', locals.user!.id).single(),
		locals.supabase.from('household').select('name').single()
	]);
	return { name: me?.display_name ?? null, household: household?.name ?? '' };
}

/**
 * Puts a notice about an invitation in the in-app list of someone with an
 * account. The app shows how things stand either way, so a failure is only
 * logged.
 */
async function tellInApp(
	email: string,
	inviter: () => Promise<Inviter>,
	notice: typeof invitedNotice
): Promise<void> {
	try {
		const admin = createAdminClient();
		const [{ name, household }, { data: person, error }] = await Promise.all([
			inviter(),
			admin.from('profile').select('id, language').eq('email', email).single()
		]);
		if (error) throw error;
		const { error: insertError } = await admin.from('notification').insert({
			user_id: person.id,
			kind: 'household_changed',
			listing_id: null,
			...notice(name, household, person.language)
		});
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
	if (sent === 'sent') return { ok: true, email, message: m.household_invite_sent({ email }) };
	if (sent === 'not_needed') return { ok: false, status: 404, message: m.household_not_waiting() };
	return { ok: false, status: 502, message: inviteEmailError(sent) };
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
	return { ok: true, email, message: m.household_invitation_cancelled({ email }) };
}

/** Withdraws an invitation that someone with a household of their own has not answered. */
export async function cancelInvitation(locals: App.Locals, id: string): Promise<InviteResult> {
	const { data: cancelled, error } = await locals.supabase
		.from('household_invitation')
		.delete()
		.eq('id', id)
		.is('accepted_at', null)
		.select('email');
	if (error) return { ok: false, status: 400, message: m.error_generic() };
	const email = cancelled?.[0]?.email;
	if (!email) return { ok: false, status: 404, message: m.household_not_waiting() };
	return { ok: true, email, message: m.household_invitation_cancelled({ email }) };
}

/**
 * Invites someone to the member's household by email (spec 7.1). An address
 * with an account and a household of their own is asked in the app; one
 * with an account only joins at once, and is told (emailAddedMember()); a new person gets Supabase's invitation email, and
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

	const inviter = () => memberInviting(locals);
	if (result === 'joined') {
		return { ok: true, email, ...(await emailAddedMember(email, origin, inviter)) };
	}

	if (result === 'asked') {
		await tellInApp(email, inviter, invitedNotice);
		return { ok: true, email, message: m.household_invite_asked({ email }) };
	}

	const sent = await sendInvitationEmail(email, origin);
	if (sent !== 'sent') {
		await locals.supabase
			.from('household_invitation')
			.delete()
			.eq('email', email)
			.is('accepted_at', null);
		return {
			ok: false,
			status: sent === 'not_configured' ? 500 : 502,
			message: inviteEmailError(sent)
		};
	}

	return { ok: true, email, message: m.household_invite_sent({ email }) };
}
