import { fail } from '@sveltejs/kit';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from '#lib/server/supabase.ts';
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

		const { data: result, error } = await locals.supabase.rpc('invite_household_member', {
			p_email: email
		});
		if (error) {
			return fail(400, { email, inviteError: databaseErrorMessage(error.message) });
		}

		if (result === 'joined') {
			return { inviteSuccess: m.household_member_joined({ email }) };
		}

		// A new person: Supabase sends the invitation email, and creating their
		// account adds them to the household (see handle_new_user()).
		const cancelInvitation = () =>
			locals.supabase
				.from('household_invitation')
				.delete()
				.eq('email', email)
				.is('accepted_at', null);

		if (!SUPABASE_SECRET_KEY) {
			console.error('Sending invitations needs SUPABASE_SECRET_KEY');
			await cancelInvitation();
			return fail(500, { email, inviteError: m.error_invites_not_configured() });
		}

		const { error: sendError } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
			redirectTo: `${url.origin}/auth/confirm`
		});
		if (sendError) {
			console.error('Sending invitation failed', sendError.message);
			await cancelInvitation();
			return fail(502, { email, inviteError: m.error_invite_email_failed() });
		}

		return { inviteSuccess: m.household_invite_sent({ email }) };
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
	}
};
