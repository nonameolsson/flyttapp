import { parsePhone } from '#lib/contact.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
import { daysBetween, isDay } from '#lib/queues.ts';
import type { MoveContactRow, MoveTaskKind, MoveTaskRow } from '#lib/supabase/database.types.ts';

/**
 * Who to call about the move, and what came of it (spec 7.19, issue #396).
 * Pure, so that the page shows a call at the tap and it can be tested.
 */

export type Contact = Pick<MoveContactRow, 'id' | 'name' | 'phone' | 'email' | 'role'>;

/** The chips after a call, in the order they stand. */
export const CALL_RESULTS = ['done', 'waiting', 'no_answer'] as const;
export type CallResult = (typeof CALL_RESULTS)[number];

/** How long after a call to get in touch again, unless a member picks another day. */
export const FOLLOW_UP_DAYS = 3;
const MAX_FOLLOW_UP_DAYS = 365;
/** The numbers are deleted this long after the move-in date, as the privacy notice says. */
export const CONTACT_DAYS = 90;
export const MAX_CONTACT_NAME = 80;
export const MAX_CONTACT_ROLE = 60;
export const MAX_CONTACT_EMAIL = 254;
export const MAX_CALL_NOTE = 300;

/** Tasks that are done by hand, or online: no one is called about them. */
const NO_CALLS: readonly MoveTaskKind[] = [
	'sorting',
	'packing',
	'mail',
	'furnishing',
	'prepare',
	'photos',
	'registration',
	'boxes'
];

/** Whether a task offers to add who to call, while the numbers are kept. */
export function asksWhoToCall(kind: MoveTaskKind, moveIn: string, today: string): boolean {
	return !NO_CALLS.includes(kind) && daysBetween(moveIn, today) <= CONTACT_DAYS;
}

export type Called = Partial<Pick<MoveTaskRow, 'call_result' | 'follow_up_on'>>;

/** Waits for someone else's answer: it is not next until its day. */
export function isResting(task: Called, today: string): boolean {
	return task.call_result === 'waiting' && !!task.follow_up_on && task.follow_up_on > today;
}

/** The day to get in touch again has come. */
export function isFollowUp(task: Called, today: string): boolean {
	return task.call_result === 'waiting' && !!task.follow_up_on && task.follow_up_on <= today;
}

/** A day that a call can be followed up on: from tomorrow, a year ahead at most. */
export function isFollowUpDay(day: string, today: string): boolean {
	if (!isDay(day)) return false;
	const ahead = daysBetween(today, day);
	return ahead >= 1 && ahead <= MAX_FOLLOW_UP_DAYS;
}

type Dated = Called & Pick<MoveTaskRow, 'due_on' | 'done_at'> & { contact_id: string | null };

/** The open tasks with someone to call: to follow up, then not settled, then waiting. */
export function toCall<T extends Dated>(tasks: readonly T[], today: string): T[] {
	const rank = (task: T) => (isFollowUp(task, today) ? 0 : isResting(task, today) ? 2 : 1);
	const day = (task: T) => (rank(task) === 1 ? task.due_on : task.follow_up_on) ?? '9999';
	return tasks
		.filter((task) => task.contact_id && !task.done_at)
		.sort((a, b) => rank(a) - rank(b) || day(a).localeCompare(day(b)));
}

/** Each contact of the plan once, by name: one can be on several tasks. */
export function contactsOf(tasks: readonly { contact: Contact | null }[]): Contact[] {
	const byId = new Map(tasks.flatMap(({ contact }) => (contact ? [[contact.id, contact]] : [])));
	return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'sv'));
}

export type ContactErrors = {
	name?: 'required' | 'too_long' | 'personnummer';
	/** `missing`: there is neither a number nor an address. */
	phone?: 'invalid' | 'personnummer' | 'missing';
	email?: 'invalid';
	role?: 'too_long' | 'personnummer';
};
export type ContactInput = Omit<Contact, 'id'>;

/** The form that adds or changes a contact. */
export function parseMoveContactForm(
	form: FormData
): { ok: true; value: ContactInput } | { ok: false; errors: ContactErrors } {
	const errors: ContactErrors = {};
	const name = formText(form, 'name');
	if (name === '') errors.name = 'required';
	else if (name.length > MAX_CONTACT_NAME) errors.name = 'too_long';
	else if (hasPersonnummer(name)) errors.name = 'personnummer';

	const email = formText(form, 'email');
	if (email !== '' && (email.length > MAX_CONTACT_EMAIL || !/^[^\s@]+@[^\s@]+$/.test(email)))
		errors.email = 'invalid';

	const phone = parsePhone(formText(form, 'phone'));
	if (!phone.ok) errors.phone = phone.problem;
	else if (phone.value === null && email === '') errors.phone = 'missing';

	const role = formText(form, 'role');
	if (role.length > MAX_CONTACT_ROLE) errors.role = 'too_long';
	else if (hasPersonnummer(role)) errors.role = 'personnummer';

	if (!phone.ok || Object.keys(errors).length > 0) return { ok: false, errors };
	return {
		ok: true,
		value: { name, phone: phone.value, email: email || null, role: role || null }
	};
}

/** "Alex 4 januari: De har tid den 20:e.", as it goes into the task's note. */
export function callNoteLine(name: string, date: string, text: string): string {
	return `${name} ${date}: ${text.replace(/\s+/g, ' ').trim()}`;
}
