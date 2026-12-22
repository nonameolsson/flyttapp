import { m } from '#lib/paraglide/messages.js';
import type { Language, LeftHouseholdReason } from '#lib/supabase/database.types.ts';

/**
 * What people are told when someone is removed from or leaves a household
 * (spec 7.1).
 */

/** Where the member who stays is sent: the Members page. */
export const MEMBERS_URL = '/settings/household';

/** Where a changed town is seen: the search areas. */
export const AREAS_URL = '/search/areas';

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

/** The in-app notification for the inviter when the invited person accepts. */
export function memberJoinedNotice(
	name: string | null,
	language: Language
): { title: string; body: string; url: string } {
	const locale = { locale: language };
	const known = name?.trim();
	return {
		title: known
			? m.member_joined_title({ name: known }, locale)
			: m.member_joined_title_unnamed({}, locale),
		body: m.member_joined_body({}, locale),
		url: MEMBERS_URL
	};
}

/**
 * The in-app notification for someone with a household of their own who is
 * invited to another (spec 7.1). They answer on the Members page.
 */
export function invitedNotice(
	inviterName: string | null,
	household: string,
	language: Language
): { title: string; body: string; url: string } {
	const locale = { locale: language };
	const name = inviterName?.trim();
	return {
		title: name
			? m.invitation_title({ name, household }, locale)
			: m.invitation_title_unnamed({ household }, locale),
		body: m.invitation_notice_body({}, locale),
		url: MEMBERS_URL
	};
}

/** What a replay of the setup steps changed for both members. */
export type HouseholdChange = 'name' | 'town';

/**
 * The in-app notification for the other member when a replay of the setup
 * steps renames the household or changes its town (spec 7.1), in their
 * language, linking to where they can see it.
 */
export function householdChangedNotice(
	changerName: string | null,
	change: HouseholdChange,
	value: string,
	language: Language
): { title: string; body: string; url: string } {
	const locale = { locale: language };
	const name = changerName?.trim();
	const title =
		change === 'name'
			? name
				? m.household_changed_name_title({ name, value }, locale)
				: m.household_changed_title_unnamed_name({ value }, locale)
			: name
				? m.household_changed_town_title({ name, value }, locale)
				: m.household_changed_town_title_unnamed({ value }, locale);
	return {
		title,
		body: m.household_changed_body({}, locale),
		url: change === 'name' ? MEMBERS_URL : AREAS_URL
	};
}
