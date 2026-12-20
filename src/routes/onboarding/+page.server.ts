import { error, fail, redirect } from '@sveltejs/kit';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { leftHouseholdNote } from '#lib/household.ts';
import { m } from '#lib/paraglide/messages.js';
import { deleteAccount } from '#lib/server/account.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('household_id, left_household_name, left_household_reason')
		.eq('id', locals.user.id)
		.single();
	if (!profile) error(500);
	if (profile.household_id) redirect(303, '/');

	return {
		leftNote: leftHouseholdNote(profile.left_household_reason, profile.left_household_name)
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const name = formText(await request.formData(), 'name');

		const { error: rpcError } = await locals.supabase.rpc('create_household', { p_name: name });
		if (rpcError) {
			return fail(400, { name, error: databaseErrorMessage(rpcError.message) });
		}

		redirect(303, '/');
	},

	/** Deletes the account of someone without a household (spec 7.1, 10). */
	deleteAccount: async ({ request, locals }) => {
		if ((await request.formData()).get('confirm') !== 'on') {
			return fail(400, { deleteError: m.account_delete_unconfirmed() });
		}
		const result = await deleteAccount(locals, false);
		if (!result.ok) return fail(400, { deleteError: result.message });
		redirect(303, '/login?account_deleted');
	}
};
