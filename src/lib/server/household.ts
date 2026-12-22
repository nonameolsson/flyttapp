import { databaseErrorCode, databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import {
	householdChangedNotice,
	memberJoinedNotice,
	memberLeftNotice,
	type HouseholdChange
} from '#lib/household.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { HouseholdInvitationToMe, Language } from '#lib/supabase/database.types.ts';

export type LeaveHouseholdResult =
	{ ok: true; result: 'left' | 'deleted' } | { ok: false; message: string };

/** Tells the member who stays that the other one left. A failure is logged. */
async function tellStayer(
	stayer: { id: string; language: Language } | undefined,
	leaverName: string | null
): Promise<void> {
	if (!stayer) return;
	const notice = memberLeftNotice(leaverName, stayer.language);
	try {
		const { error: insertError } = await createAdminClient()
			.from('notification')
			.insert({ user_id: stayer.id, kind: 'member_left', listing_id: null, ...notice });
		if (insertError) console.error('Telling the other member failed', insertError);
	} catch (err) {
		console.error('Telling the other member failed', err);
	}
}

/**
 * The signed-in user and the other member of their household, if any.
 * Row-level security limits this to the two of them.
 */
async function readMembers(locals: App.Locals) {
	const { data: members, error } = await locals.supabase
		.from('profile')
		.select('id, display_name, language, household_id');
	if (error) console.error('Reading the household members failed', error);
	const me = members?.find((member) => member.id === locals.user?.id);
	const other = members?.find(
		(member) => member.id !== me?.id && member.household_id === me?.household_id
	);
	return { me, other };
}

/**
 * The signed-in user leaves their household (`leave_household()`, spec 7.1).
 * When another member stays, they get an in-app notification saying so, in
 * their own language. A failure to notify is logged and never stops leaving.
 */
export async function leaveHousehold(
	locals: App.Locals,
	deleteHousehold: boolean
): Promise<LeaveHouseholdResult> {
	// Read before leaving: afterwards the user no longer sees the other member.
	const { me, other } = await readMembers(locals);

	const { data: result, error } = await locals.supabase.rpc('leave_household', {
		p_delete_household: deleteHousehold
	});
	if (error) return { ok: false, message: databaseErrorMessage(error.message) };

	if (result === 'left') await tellStayer(other, me?.display_name ?? null);
	return { ok: true, result };
}

/** The open invitation to the signed-in user, or null (spec 7.1). */
export async function myInvitation(locals: App.Locals): Promise<HouseholdInvitationToMe | null> {
	const { data, error } = await locals.supabase.rpc('my_household_invitation');
	if (error) console.error('Reading my invitation failed', error);
	return data?.[0] ?? null;
}

/**
 * Accepts an invitation (spec 7.1): the user leaves the household they have,
 * if any, with the rules of leaving it, and joins the one that invited them.
 * Whoever stays in the old one, and the member of the new one, are told.
 */
export async function acceptInvitation(
	locals: App.Locals,
	form: FormData
): Promise<{ ok: true } | { ok: false; message: string }> {
	const before = await readMembers(locals);
	const { error } = await locals.supabase.rpc('accept_household_invitation', {
		p_id: formText(form, 'id'),
		p_delete_household: form.get('delete_household') === 'on'
	});
	if (error) return { ok: false, message: invitationError(error.message) };

	const name = before.me?.display_name ?? null;
	if (before.me?.household_id) await tellStayer(before.other, name);

	const { other } = await readMembers(locals);
	if (other) {
		const notice = memberJoinedNotice(name, other.language);
		try {
			const { error: insertError } = await createAdminClient()
				.from('notification')
				.insert({ user_id: other.id, kind: 'household_changed', listing_id: null, ...notice });
			if (insertError) console.error('Telling the inviter failed', insertError);
		} catch (err) {
			console.error('Telling the inviter failed', err);
		}
	}
	return { ok: true };
}

/** Declines an invitation; the seat is free again for the household. */
export async function declineInvitation(
	locals: App.Locals,
	form: FormData
): Promise<{ ok: true } | { ok: false; message: string }> {
	const { error } = await locals.supabase.rpc('decline_household_invitation', {
		p_id: formText(form, 'id')
	});
	return error ? { ok: false, message: invitationError(error.message) } : { ok: true };
}

/** An invitation that was withdrawn or answered elsewhere says so. */
const invitationError = (message: string) =>
	databaseErrorCode(message) === 'not_found' ? m.invitation_gone() : databaseErrorMessage(message);

/**
 * Tells the other member, in the in-app list, that a replay of the setup
 * steps renamed the household or changed its town (spec 7.1). Nobody to
 * tell in a household of one. A failure is logged and never stops the step.
 */
export async function notifyHouseholdChange(
	locals: App.Locals,
	change: HouseholdChange,
	value: string
): Promise<void> {
	const userId = locals.user?.id;
	// Row-level security limits this to the user and the other member.
	const { data: members, error } = await locals.supabase
		.from('profile')
		.select('id, display_name, language');
	if (error) {
		console.error('Reading members before telling them failed', error);
		return;
	}
	const me = members?.find((member) => member.id === userId);
	const other = members?.find((member) => member.id !== userId);
	if (!other) return;

	const notice = householdChangedNotice(me?.display_name ?? null, change, value, other.language);
	try {
		const { error: insertError } = await createAdminClient()
			.from('notification')
			.insert({ user_id: other.id, kind: 'household_changed', listing_id: null, ...notice });
		if (insertError) console.error('Telling the other member failed', insertError);
	} catch (err) {
		console.error('Telling the other member failed', err);
	}
}
