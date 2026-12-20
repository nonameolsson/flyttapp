import { m } from '#lib/paraglide/messages.js';
import type { Language, LeftHouseholdReason } from '#lib/supabase/database.types.ts';

/**
 * What people are told when someone is removed from or leaves a household
 * (spec 7.1).
 */

/** Where the member who stays is sent: the Members page. */
export const MEMBERS_URL = '/settings/household';

/**
 * The note on /onboarding for someone who is no longer in a household, or
 * null when there is nothing to say. Who removed them is never shown.
 */
export function leftHouseholdNote(
	reason: LeftHouseholdReason | null,
	name: string | null
): string | null {
	if (!reason) return null;
	const household = name?.trim() || m.household_left_unnamed();
	switch (reason) {
		case 'removed':
			return m.household_left_note_removed({ name: household });
		case 'left':
			return m.household_left_note_left({ name: household });
		case 'deleted':
			return m.household_left_note_deleted({ name: household });
	}
}

/**
 * The in-app notification for the member who stays when the other member
 * leaves, in the stayer's language. Uses the leaver's display name, never
 * their email.
 */
export function memberLeftNotice(
	leaverName: string | null,
	language: Language
): { title: string; body: string; url: string } {
	const locale = { locale: language };
	const name = leaverName?.trim();
	return {
		title: name ? m.member_left_title({ name }, locale) : m.member_left_title_unnamed({}, locale),
		body: m.member_left_body({}, locale),
		url: MEMBERS_URL
	};
}
