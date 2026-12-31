import { m } from '#lib/paraglide/messages.js';

/** Error codes raised by the database functions in supabase/migrations. */
const DATABASE_ERRORS = {
	already_in_household: () => m.error_already_in_household(),
	already_member: () => m.error_already_member(),
	in_other_household: () => m.error_in_other_household(),
	already_invited: () => m.error_already_invited(),
	household_full: () => m.error_household_full(),
	cannot_remove_self: () => m.error_cannot_remove_self(),
	last_member: () => m.error_last_member(),
	invalid_email: () => m.error_invalid_email(),
	name_required: () => m.error_name_required(),
	no_household: () => m.error_no_household(),
	not_admin: () => m.error_not_admin(),
	household_has_members: () => m.error_household_has_members(),
	not_found: () => m.error_not_found(),
	too_many_areas: () => m.error_too_many_areas(),
	too_many_places: () => m.error_too_many_places(),
	default_place_locked: () => m.error_default_place_locked(),
	unknown_landlord: () => m.error_unknown_landlord(),
	landlord_exists: () => m.error_landlord_exists(),
	too_many_suggestions: () => m.error_too_many_suggestions(),
	queue_member_not_in_household: () => m.error_queue_member_not_in_household(),
	only_source: () => m.error_only_source(),
	account_not_found: () => m.error_account_not_found(),
	already_admin: () => m.error_already_admin(),
	last_admin: () => m.error_last_admin(),
	entered_by_hand: () => m.error_entered_by_hand()
} as const;

export type DatabaseErrorCode = keyof typeof DATABASE_ERRORS;

/** Finds the known error code in a database error message, if there is one. */
export function databaseErrorCode(message: string | undefined | null): DatabaseErrorCode | null {
	if (!message) return null;
	const code = message.trim();
	return Object.hasOwn(DATABASE_ERRORS, code) ? (code as DatabaseErrorCode) : null;
}

/** A message for the user, in their language, for a database error. */
export function databaseErrorMessage(message: string | undefined | null): string {
	const code = databaseErrorCode(message);
	return code ? DATABASE_ERRORS[code]() : m.error_generic();
}
