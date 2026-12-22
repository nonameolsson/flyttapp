import { fail } from '@sveltejs/kit';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { parseAreaForm } from '#lib/area.ts';
import { databaseErrorMessage } from '#lib/errors.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireAdmin } from '#lib/server/admin.ts';
import { emailAddedMember } from '#lib/server/invite.ts';
import { loadLandlords } from '#lib/server/landlords.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import type { Actions, PageServerLoad } from './$types';

/** Households: every household with its members and search areas, and starting a new one. */

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const [overview, accounts, invitations, landlords] = await Promise.all([
		locals.supabase.rpc('admin_overview'),
		locals.supabase.rpc('admin_accounts'),
		locals.supabase.rpc('admin_invitations'),
		loadLandlords(locals.supabase)
	]);
	if (overview.error) console.error('Admin: loading households failed', overview.error.message);
	if (accounts.error) console.error('Admin: loading accounts failed', accounts.error.message);
	if (invitations.error)
		console.error('Admin: loading invitations failed', invitations.error.message);
	return {
		households: overview.data ?? [],
		accounts: accounts.data ?? [],
		invitations: invitations.data ?? [],
		landlords
	};
};

export const actions: Actions = {
	/** Starts a household for someone new and invites them (or adds them, if they have an account). */
	createHousehold: async ({ request, locals, url }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const name = formText(form, 'name');
		const email = formText(form, 'email').toLowerCase();
		const values = { name, email };

		const { data, error } = await locals.supabase.rpc('admin_create_household', {
			p_name: name,
			p_email: email
		});
		if (error || !data) {
			return fail(400, { values, createError: databaseErrorMessage(error?.message) });
		}
		if (data.result === 'joined') {
			const { message, emailFailed } = await emailAddedMember(email, url.origin);
			return emailFailed ? { createWarning: message } : { created: message };
		}

		// A new person: Supabase sends the invitation email, and creating their
		// account adds them to the new household (see handle_new_user()).
		const undo = () =>
			locals.supabase.rpc('admin_remove_household', { p_household: data.household_id });
		if (!SUPABASE_SECRET_KEY) {
			await undo();
			return fail(500, { values, createError: m.error_invites_not_configured() });
		}
		const { error: sendError } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
			redirectTo: `${url.origin}/auth/confirm`
		});
		if (sendError) {
			console.error('Sending invitation failed', sendError.message);
			await undo();
			return fail(502, { values, createError: m.error_invite_email_failed() });
		}
		return { created: m.household_invite_sent({ email }) };
	},

	/**
	 * Sends a waiting invitation's email again (issue #116). For a member who
	 * has never signed in, Supabase sends a fresh invitation link; for an open
	 * invitation row, it creates the account and the row is accepted.
	 */
	resendInvitation: async ({ request, locals, url }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const email = formText(form, 'email').toLowerCase();
		const household = formText(form, 'household');

		const { data: waiting, error } = await locals.supabase.rpc('admin_invitations');
		if (error) return fail(400, { household, invitationError: m.error_generic() });
		// Someone who is asked in the app has an account in use: no email to send.
		if (!waiting?.some((i) => i.email === email && i.kind !== 'asked')) {
			return fail(404, { household, invitationError: m.error_not_found() });
		}
		if (!SUPABASE_SECRET_KEY) {
			return fail(500, { household, invitationError: m.error_invites_not_configured() });
		}
		const { error: sendError } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
			redirectTo: `${url.origin}/auth/confirm`
		});
		if (sendError) {
			console.error('Resending invitation failed', sendError.message);
			return fail(502, { household, invitationError: m.error_invite_email_failed() });
		}
		return { household, invitationResent: m.admin_invitation_resent({ email }) };
	},

	/**
	 * Cancels a waiting invitation (issue #116): an open row is deleted in the
	 * database; an account that was created by the invitation and never used
	 * is deleted through Supabase's admin API, its profile with it.
	 */
	cancelInvitation: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const email = formText(form, 'email').toLowerCase();
		const household = formText(form, 'household');

		const { data, error } = await locals.supabase.rpc('admin_cancel_invitation', {
			p_email: email
		});
		if (error || !data) {
			return fail(400, { household, invitationError: databaseErrorMessage(error?.message) });
		}
		if (data.result === 'account') {
			// Nothing has changed yet: the database only named the account.
			if (!SUPABASE_SECRET_KEY) {
				return fail(500, { household, invitationError: m.error_invites_not_configured() });
			}
			const { error: deleteError } = await createAdminClient().auth.admin.deleteUser(data.user_id);
			if (deleteError) {
				console.error('Deleting the unused account failed', deleteError.code, deleteError.message);
				return fail(502, { household, invitationError: m.error_generic() });
			}
		}
		return { household, invitationCancelled: m.admin_invitation_cancelled({ email }) };
	},

	removeHousehold: async ({ request, locals }) => {
		await requireAdmin(locals);
		const id = formText(await request.formData(), 'id');
		const { error } = await locals.supabase.rpc('admin_remove_household', { p_household: id });
		if (error)
			return fail(400, { household: id, householdError: databaseErrorMessage(error.message) });
		return { householdRemoved: true };
	},

	addArea: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const household = formText(form, 'household');
		const parsed = parseAreaForm(
			form,
			(await loadLandlords(locals.supabase)).map((landlord) => landlord.id)
		);
		if (!parsed.ok) {
			return fail(400, { household, areaError: m.admin_area_invalid() });
		}
		const area = parsed.value;
		const { error } = await locals.supabase.rpc('admin_add_search_area', {
			p_household: household,
			p_name: area.name,
			p_center_lat: area.center_lat,
			p_center_lng: area.center_lng,
			p_qasa_area: area.qasa_area,
			p_landlords: area.landlords
		});
		if (error) return fail(400, { household, areaError: databaseErrorMessage(error.message) });
		return { household, areaSaved: true };
	},

	/** Edits an area in place, so it keeps its id and the household's areas count as changed. */
	updateArea: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const household = formText(form, 'household');
		const id = formText(form, 'id');
		const parsed = parseAreaForm(
			form,
			(await loadLandlords(locals.supabase)).map((landlord) => landlord.id)
		);
		if (!parsed.ok) {
			return fail(400, { household, areaError: m.admin_area_invalid() });
		}
		const area = parsed.value;
		const { error } = await locals.supabase.rpc('admin_update_search_area', {
			p_area: id,
			p_name: area.name,
			p_center_lat: area.center_lat,
			p_center_lng: area.center_lng,
			p_qasa_area: area.qasa_area,
			p_landlords: area.landlords
		});
		if (error) return fail(400, { household, areaError: databaseErrorMessage(error.message) });
		return { household, areaSaved: true };
	},

	removeArea: async ({ request, locals }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const household = formText(form, 'household');
		const { error } = await locals.supabase.rpc('admin_remove_search_area', {
			p_area: formText(form, 'id')
		});
		if (error) return fail(400, { household, areaError: m.error_generic() });
		return { household, areaRemoved: true };
	}
};
