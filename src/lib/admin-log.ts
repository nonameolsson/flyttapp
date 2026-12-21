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

/**
 * What it was done to, or null when there is nothing to name. A removed
 * landlord is still named by its id, which is readable; `sourceName` names
 * the paused sources.
 */
export function adminActionTarget(
	{ action, target_id, target_name, household_name }: AdminAction,
	sourceName: (source: string) => string
): string | null {
	if (!target_id) return null;
	if (action === 'pause_source' || action === 'resume_source') return sourceName(target_id);
	const readableId = action.endsWith('_landlord') ? target_id : null;
	// "Removed ..." already says that it is gone.
	const gone = action.startsWith('remove_') ? null : `(${m.admin_log_gone()})`;
	const name = target_name ?? readableId ?? gone;
	return [name, household_name].filter(Boolean).join(' · ') || null;
}
