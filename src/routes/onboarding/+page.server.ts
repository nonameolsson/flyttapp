import { error, fail, redirect } from '@sveltejs/kit';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');

	const { data: profile } = await locals.supabase
		.from('profile')
		.select('household_id')
		.eq('id', locals.user.id)
		.single();
	if (!profile) error(500);
	if (profile.household_id) redirect(303, '/');

	return {};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const name = formText(await request.formData(), 'name');

		const { error: rpcError } = await locals.supabase.rpc('create_household', { p_name: name });
		if (rpcError) {
			return fail(400, { name, error: databaseErrorMessage(rpcError.message) });
		}

		redirect(303, '/');
	}
};
