import { databaseErrorMessage } from '#lib/errors.ts';
import { householdChangedNotice, memberLeftNotice, type HouseholdChange } from '#lib/household.ts';
import { createAdminClient } from '#lib/server/supabase.ts';

export type LeaveHouseholdResult =
	{ ok: true; result: 'left' | 'deleted' } | { ok: false; message: string };

/**
 * The signed-in user leaves their household (`leave_household()`, spec 7.1).
 * When another member stays, they get an in-app notification saying so, in
 * their own language. A failure to notify is logged and never stops leaving.
 */
export async function leaveHousehold(
	locals: App.Locals,
	deleteHousehold: boolean
): Promise<LeaveHouseholdResult> {
	const userId = locals.user?.id;

	// Row-level security limits this to the user and the other member. Read it
	// before leaving: afterwards the user no longer sees the other member.
	const { data: members, error: membersError } = await locals.supabase
		.from('profile')
		.select('id, display_name, language, household_id');
	if (membersError) console.error('Reading members before leaving failed', membersError);
	const me = members?.find((member) => member.id === userId);
	const stayer = members?.find(
		(member) => member.id !== userId && member.household_id === me?.household_id
	);

	const { data: result, error } = await locals.supabase.rpc('leave_household', {
		p_delete_household: deleteHousehold
	});
	if (error) return { ok: false, message: databaseErrorMessage(error.message) };

	if (result === 'left' && stayer) {
		const notice = memberLeftNotice(me?.display_name ?? null, stayer.language);
		try {
			const { error: insertError } = await createAdminClient()
				.from('notification')
				.insert({ user_id: stayer.id, kind: 'member_left', listing_id: null, ...notice });
			if (insertError) console.error('Telling the other member failed', insertError);
		} catch (err) {
			console.error('Telling the other member failed', err);
		}
	}

	return { ok: true, result };
}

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
