import { fail, redirect } from '@sveltejs/kit';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { leaveHousehold } from '#lib/server/household.ts';
import { inviteMember } from '#lib/server/invite.ts';
import type { Actions, PageServerLoad } from './$types';

const MAX_MEMBERS = 2;

export const load: PageServerLoad = async ({ locals }) => {
	// Row-level security limits these queries to this household. No await parent():
	// it would wait for the layout's queries before these could start.
	const [{ data: members }, { data: invitations }] = await Promise.all([
		locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
		locals.supabase
			.from('household_invitation')
			.select('id, email, created_at')
			.is('accepted_at', null)
			.order('created_at')
	]);

	const seatsTaken = (members?.length ?? 0) + (invitations?.length ?? 0);

	return {
		members: members ?? [],
		invitations: invitations ?? [],
		canInvite: seatsTaken < MAX_MEMBERS,
		maxMembers: MAX_MEMBERS
	};
};

export const actions: Actions = {
	rename: async ({ request, locals }) => {
		const name = formText(await request.formData(), 'name');
		if (name === '' || name.length > 100) {
			return fail(400, { renameError: m.error_name_required() });
		}

		const { data: profile } = await locals.supabase
			.from('profile')
			.select('household_id')
			.eq('id', locals.user!.id)
			.single();

		const { error } = await locals.supabase
			.from('household')
			.update({ name })
			.eq('id', profile?.household_id ?? '');
		if (error) return fail(400, { renameError: m.error_generic() });

		return { renamed: true };
	},

	invite: async ({ request, locals, url }) => {
		const email = formText(await request.formData(), 'email').toLowerCase();
		const result = await inviteMember(locals, email, url.origin);
		if (!result.ok) return fail(result.status, { email, inviteError: result.message });
		if (result.emailFailed) return { inviteWarning: result.message };
		return { inviteSuccess: result.message };
	},

	cancel: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { data: cancelled, error } = await locals.supabase
			.from('household_invitation')
			.delete()
			.eq('id', id)
			.is('accepted_at', null)
			.select('email');
		if (error) return fail(400, { cancelId: id, cancelError: m.error_generic() });
		return { cancelledEmail: cancelled?.[0]?.email ?? null };
	},

	// Takes the other member out of the household; they are asked to create a
	// household of their own the next time they open the app.
	remove: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.rpc('remove_household_member', { p_user_id: id });
		if (error) {
			return fail(400, { removeId: id, removeError: databaseErrorMessage(error.message) });
		}
		return { removed: true };
	},

	// The signed-in user leaves. The last member must also tick that the
	// household is deleted; the database refuses otherwise (last_member).
	// The other member, if any, gets a notification.
	leave: async ({ request, locals }) => {
		const confirmDelete = (await request.formData()).get('delete_household') === 'on';
		const left = await leaveHousehold(locals, confirmDelete);
		if (!left.ok) return fail(400, { leaveError: left.message });
		redirect(303, '/onboarding');
	}
};
