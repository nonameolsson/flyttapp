import { databaseErrorMessage } from '#lib/errors.ts';
import { memberLeftNotice } from '#lib/household.ts';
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
