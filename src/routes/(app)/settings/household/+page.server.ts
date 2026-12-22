import { fail, redirect } from '@sveltejs/kit';
import { parseHouseholdSizeForm } from '#lib/contact.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { waitingInvite } from '#lib/household.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	acceptInvitation,
	declineInvitation,
	leaveHousehold,
	myInvitation
} from '#lib/server/household.ts';
import {
	cancelInvitation,
	inviteMember,
	resendInvitation,
	withdrawInvitation
} from '#lib/server/invite.ts';
import type { Actions, PageServerLoad } from './$types';

const MAX_MEMBERS = 2;

export const load: PageServerLoad = async ({ locals }) => {
	// Row-level security limits these queries to this household. No await parent():
	// it would wait for the layout's queries before these could start.
	const [{ data: members }, { data: invitations }, { data: waiting }, invitation, size] =
		await Promise.all([
			locals.supabase.from('profile').select('id, email, display_name').order('created_at'),
			locals.supabase
				.from('household_invitation')
				.select('id, email, created_at, accepted_at')
				.order('created_at'),
			// Supabase makes the account as it sends the email, so an invited person
			// is a member before they have opened it.
			locals.supabase.rpc('household_waiting_members'),
			myInvitation(locals),
			locals.supabase.from('household').select('adults, children').maybeSingle()
		]);
	if (size.error) console.error('Loading the household size failed', size.error.message);

	const open = (invitations ?? []).filter((invitation) => invitation.accepted_at === null);
	const seatsTaken = (members?.length ?? 0) + open.length;

	return {
		members: (members ?? []).map((member) => {
			const sentAt = waiting?.find((w) => w.user_id === member.id)?.sent_at;
			return {
				...member,
				/** Set for someone who has not signed in yet. */
				waiting: sentAt ? waitingInvite(sentAt, member.email, invitations ?? []) : null
			};
		}),
		invitation,
		/** How many will live in the home; null when it could not be read. */
		size: size.data
			? { adults: size.data.adults ?? members?.length ?? 1, children: size.data.children }
			: null,
		invitations: open,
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

	/** Adults and children who will live in the home, for the landlord summary (spec 7.5). */
	size: async ({ request, locals }) => {
		const form = await request.formData();
		const [{ data: profile }, { count }] = await Promise.all([
			locals.supabase.from('profile').select('household_id').eq('id', locals.user!.id).single(),
			locals.supabase.from('profile').select('id', { count: 'exact', head: true })
		]);
		if (!count) return fail(500, { sizeError: m.error_generic() });
		const parsed = parseHouseholdSizeForm(form, count);
		if (!parsed.ok) {
			return fail(400, { sizeError: m.household_size_invalid(), sizeWrong: parsed.wrong });
		}

		const { error } = await locals.supabase
			.from('household')
			.update(parsed.value)
			.eq('id', profile?.household_id ?? '');
		if (error) {
			console.error('Saving the household size failed', error.code, error.message);
			return fail(500, { sizeError: m.error_generic() });
		}
		return { sizeSaved: true };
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
		const result = await cancelInvitation(locals, id);
		if (!result.ok) return fail(result.status, { cancelId: id, cancelError: result.message });
		return { withdrawn: result.message };
	},

	// The same two for a member who was emailed and has not signed in yet.
	resend: async ({ request, locals, url }) => {
		const id = formText(await request.formData(), 'id');
		const result = await resendInvitation(locals, id, url.origin);
		if (!result.ok) return fail(result.status, { waitingId: id, waitingError: result.message });
		return { waitingId: id, waitingSent: result.message };
	},

	withdraw: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const result = await withdrawInvitation(locals, id);
		if (!result.ok) return fail(result.status, { waitingId: id, waitingError: result.message });
		return { withdrawn: result.message };
	},

	// Answers an invitation to another household (spec 7.1). Joining starts the
	// short setup for the new one.
	acceptInvitation: async ({ request, locals }) => {
		const result = await acceptInvitation(locals, await request.formData());
		if (!result.ok) return fail(400, { invitationError: result.message });
		redirect(303, '/onboarding');
	},

	declineInvitation: async ({ request, locals }) => {
		const result = await declineInvitation(locals, await request.formData());
		if (!result.ok) return fail(400, { invitationError: result.message });
		return { invitationDeclined: true };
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
