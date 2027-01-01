import { fail, type RequestEvent } from '@sveltejs/kit';
import { formText } from '#lib/form.ts';
import { parseStatusForm } from '#lib/listings/status.ts';
import { keepWaiting, saveStatus } from '#lib/server/listing-changes.ts';
import { tellOtherMember } from '#lib/server/status-notices.ts';

/**
 * The form actions behind a status changed from a list (spec 7.3), shared by
 * Hitta and På gång: the change, and the slip's undo of exactly that change.
 */
export const statusActions = {
	// A viewing can carry its time here too, as on the listing page.
	status: async ({ request, locals, url }: RequestEvent) => {
		const form = await request.formData();
		const id = formText(form, 'id');
		const { data: preferences } = await locals.supabase
			.from('user_preferences')
			.select('time_zone')
			.eq('user_id', locals.user!.id)
			.single();
		const change = parseStatusForm(form, preferences?.time_zone ?? 'Europe/Stockholm');
		if (!id || !change) return fail(400, { actionError: true });
		const saved = await saveStatus(locals.supabase, id, change);
		if (!saved) return fail(500, { actionError: true });
		tellOtherMember(url.origin, id);
		// The slip offers to undo exactly this change.
		return { statusSaved: id, undo: { id: saved } };
	},

	/** They keep waiting for the landlord's answer (spec 7.7). */
	wait: async ({ request, locals }: RequestEvent) => {
		const form = await request.formData();
		return (await keepWaiting(locals.supabase, formText(form, 'id'), form))
			? { waitSaved: true }
			: fail(500, { actionError: true });
	},

	/** Takes back the member's own latest status change (spec 7.3). */
	undoStatus: async ({ request, locals }: RequestEvent) => {
		const { error: undoError } = await locals.supabase.rpc('undo_listing_status', {
			p_id: formText(await request.formData(), 'id')
		});
		if (undoError) {
			console.error('Undoing a status change failed', undoError.code, undoError.message);
			return fail(409, { undoError: true });
		}
		return { statusUndone: true };
	}
};
