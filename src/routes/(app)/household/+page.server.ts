import { fail } from '@sveltejs/kit';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { MAX_AREAS, parseAreaForm, type AreaErrors } from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

const MAX_MEMBERS = 2;

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { household } = await parent();

	// Row-level security limits both queries to this household.
	const [{ data: members }, { data: invitations }, { count: templateCount }] = await Promise.all([
		locals.supabase
			.from('profile')
			.select('id, email, display_name')
			.eq('household_id', household.id)
			.order('created_at'),
		locals.supabase
			.from('household_invitation')
			.select('id, email, created_at')
			.eq('household_id', household.id)
			.is('accepted_at', null)
			.order('created_at'),
		locals.supabase.from('message_template').select('id', { count: 'exact', head: true })
	]);

	const seatsTaken = (members?.length ?? 0) + (invitations?.length ?? 0);

	return {
		members: members ?? [],
		invitations: invitations ?? [],
		canInvite: seatsTaken < MAX_MEMBERS,
		maxMembers: MAX_MEMBERS,
		maxAreas: MAX_AREAS,
		templateCount: templateCount ?? 0
	};
};

/** Form values sent back with errors, so the member does not retype them. */
function areaValues(form: FormData): Record<string, string | string[]> {
	return {
		name: formText(form, 'name'),
		center: formText(form, 'center'),
		qasa: form.has('qasa') ? 'on' : '',
		qasa_area: formText(form, 'qasa_area'),
		landlords: form.getAll('landlords').filter((v): v is string => typeof v === 'string')
	};
}

const noAreaErrors: AreaErrors = {};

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

	/** Adds a search area (spec 7.10). */
	addArea: async ({ request, locals }) => {
		const form = await request.formData();
		const parsed = parseAreaForm(form);
		if (!parsed.ok) {
			return fail(400, { area: 'new', areaErrors: parsed.errors, areaValues: areaValues(form) });
		}
		const { error } = await locals.supabase.from('search_area').insert(parsed.value);
		if (error) {
			return fail(400, {
				area: 'new',
				areaErrors: noAreaErrors,
				areaValues: areaValues(form),
				areaError: databaseErrorMessage(error.message)
			});
		}
		return { area: 'new', areaSaved: true };
	},

	saveArea: async ({ request, locals }) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const parsed = parseAreaForm(form);
		if (!parsed.ok) {
			return fail(400, { area: id, areaErrors: parsed.errors, areaValues: areaValues(form) });
		}
		const { error } = await locals.supabase.from('search_area').update(parsed.value).eq('id', id);
		if (error) {
			return fail(400, {
				area: id,
				areaErrors: noAreaErrors,
				areaValues: areaValues(form),
				areaError: databaseErrorMessage(error.message)
			});
		}
		return { area: id, areaSaved: true };
	},

	removeArea: async ({ request, locals }) => {
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.from('search_area').delete().eq('id', id);
		if (error) return fail(400, { area: id, areaError: m.error_generic() });
		return { areaRemoved: true };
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
