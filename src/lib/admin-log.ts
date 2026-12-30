import { resolve } from '$app/paths';
import { m } from '#lib/paraglide/messages.js';
import type { AdminAction, AdminActionName } from '#lib/supabase/database.types.ts';

/** The admin log on Admin > Översikt (issue #122): what each row says. */

const actionLabel: Record<Exclude<AdminActionName, 'set_ai_enabled'>, () => string> = {
	create_household: m.admin_log_create_household,
	remove_household: m.admin_log_remove_household,
	cancel_invitation: m.admin_log_cancel_invitation,
	add_search_area: m.admin_log_add_search_area,
	update_search_area: m.admin_log_update_search_area,
	remove_search_area: m.admin_log_remove_search_area,
	add_landlord: m.admin_log_add_landlord,
	update_landlord: m.admin_log_update_landlord,
	remove_landlord: m.admin_log_remove_landlord,
	add_suggested_landlord: m.admin_log_add_suggested_landlord,
	decline_landlord_suggestion: m.admin_log_decline_landlord_suggestion,
	remove_listing: m.admin_log_remove_listing,
	restore_listing: m.admin_log_restore_listing,
	split_listing: m.admin_log_split_listing,
	correct_listing: m.admin_log_correct_listing,
	undo_listing_correction: m.admin_log_undo_listing_correction,
	add_admin: m.admin_log_add_admin,
	remove_admin: m.admin_log_remove_admin,
	pause_source: m.admin_log_pause_source,
	resume_source: m.admin_log_resume_source
};

/** What the admin did, e.g. "Removed a landlord". */
export function adminActionLabel({ action, details }: AdminAction): string {
	if (action === 'set_ai_enabled') {
		return details.enabled ? m.admin_log_ai_on() : m.admin_log_ai_off();
	}
	// A newer database can log actions this version does not know.
	return actionLabel[action]?.() ?? action;
}

/** A landlord's id as a name, for one that is gone: "tallbo_bostader" reads "Tallbo bostader". */
function nameFromId(id: string): string {
	const words = id.replaceAll('_', ' ').trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What it was done to, or null when there is nothing to name. A removed
 * landlord is still named, from its id; `sourceName` names the paused sources.
 */
export function adminActionTarget(
	{ action, target_id, target_name, household_name }: AdminAction,
	sourceName: (source: string) => string
): string | null {
	if (!target_id) return null;
	if (action === 'pause_source' || action === 'resume_source') return sourceName(target_id);
	const fromId = action.endsWith('_landlord') ? nameFromId(target_id) : null;
	// "Removed ..." already says that it is gone.
	const gone = action.startsWith('remove_') ? null : `(${m.admin_log_gone()})`;
	const name = target_name ?? fromId ?? gone;
	const household = household_name && m.admin_log_in_household({ household: household_name });
	return [name, household].filter(Boolean).join(' ') || null;
}

/** Where to look at what the action was about, or null when it is gone. */
export function adminActionHref({
	action,
	target_id,
	target_name,
	household_name,
	details
}: AdminAction): string | null {
	if (action === 'set_ai_enabled') return resolve('/(app)/admin/ai');
	if (action === 'pause_source' || action === 'resume_source') {
		return `${resolve('/(app)/admin/fetch')}#admin-pause`;
	}
	if (action.endsWith('_search_area')) {
		return household_name
			? `${resolve('/(app)/admin/households')}#household-${details.household_id}`
			: null;
	}
	if (!target_id || !target_name) return null;
	switch (action) {
		case 'create_household':
		case 'cancel_invitation':
			return `${resolve('/(app)/admin/households')}#household-${target_id}`;
		case 'add_landlord':
		case 'update_landlord':
		case 'add_suggested_landlord':
			return `${resolve('/(app)/admin/landlords')}#landlord-${target_id}`;
		case 'remove_listing':
		case 'restore_listing':
		case 'split_listing':
		case 'correct_listing':
		case 'undo_listing_correction':
			return `${resolve('/(app)/admin/listings')}?q=${encodeURIComponent(target_id)}`;
		case 'add_admin':
		case 'remove_admin':
			return resolve('/(app)/admin/admins');
		default:
			return null;
	}
}

/** Rows per page of the whole log (/admin/log). */
export const LOG_PAGE_SIZE = 50;

/** The page asked for in the address, from 1; anything odd is the first page. */
export function logPage(value: string | null): number {
	return value && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

/** Actions under the day they were made, in Swedish time, keeping their order. */
export function actionsByDay(actions: AdminAction[]): { day: string; actions: AdminAction[] }[] {
	const days: { day: string; actions: AdminAction[] }[] = [];
	for (const action of actions) {
		// sv-SE writes dates as yyyy-mm-dd.
		const day = new Date(action.created_at).toLocaleDateString('sv-SE', {
			timeZone: 'Europe/Stockholm'
		});
		const last = days.at(-1);
		if (last?.day === day) last.actions.push(action);
		else days.push({ day, actions: [action] });
	}
	return days;
}
