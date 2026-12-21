import { fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Who is an admin (issue #115): the list, adding an existing account by its
 * email and removing an admin. The database refuses to remove the last one.
 */
export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const { data, error } = await locals.supabase.rpc('admin_admins');
	if (error) console.error('Admin: loading the admins failed', error.message);
	return { admins: data ?? [] };
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		await requireAdmin(locals);
		const email = formText(await request.formData(), 'email')
			.trim()
			.toLowerCase();
		const { error } = await locals.supabase.rpc('admin_add_admin', { p_email: email });
		if (error) return fail(400, { email, addError: databaseErrorMessage(error.message) });
		return { added: email };
	},

	remove: async ({ request, locals }) => {
		await requireAdmin(locals);
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.rpc('admin_remove_admin', { p_user: id });
		if (error) return fail(400, { removeError: databaseErrorMessage(error.message) });
		// An admin who removed themselves can no longer see this page.
		if (id === locals.user?.id) redirect(303, resolve('/(app)'));
		return { removed: true };
	}
};
