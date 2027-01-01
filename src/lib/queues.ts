import type { Notice } from '#lib/alerts.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
import { m } from '#lib/paraglide/messages.js';
import type {
	HousingQueueRow,
	Language,
	PendingQueueReminderRecipient
} from '#lib/supabase/database.types.ts';

/**
 * Housing queues (spec 7.14): the queues a member is in, how long they have
 * been in them, and when each must next be renewed. Pure, so it can be
 * tested without a database.
 *
 * The app never computes queue points or positions: they belong to each
 * landlord and their rules differ. It works only from what the member typed.
 */

/** A renewal within this many days shows as "soon". */
export const SOON_DAYS = 30;

/**
 * Days before the renewal date a reminder goes out (negative: after it). The
 * database decides which are due (`pending_queue_reminders()`); this is the
 * same list, for the page and the docs.
 */
export const QUEUE_REMINDER_LEADS = [30, 7, 0, -7] as const;

export const MAX_RENEW_MONTHS = 36;
export const MAX_QUEUE_NOTE = 500;
export const MAX_QUEUE_NAME = 100;
export const MAX_QUEUE_URL = 300;

export type QueueState = 'ok' | 'soon' | 'overdue';

type QueueDates = Pick<HousingQueueRow, 'joined_on' | 'last_renewed_on' | 'renew_every_months'>;

/** The intervals the form offers by name; any other is typed. */
export const RENEW_CHOICES = [12, 6, 24] as const;

/** What the form's question about renewal is answered with. */
export type Renewal = `${(typeof RENEW_CHOICES)[number]}` | 'other' | 'never' | 'unknown';

/** The form's answer for what is saved, or for what the catalog knows. */
export function renewalChoice(months: number | null, never = false): Renewal {
	if (months === null) return never ? 'never' : 'unknown';
	return RENEW_CHOICES.some((choice) => choice === months) ? (`${months}` as Renewal) : 'other';
}

function parseDay(day: string): { y: number; m: number; d: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
	if (!match) return null;
	const [y, mo, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(y, mo - 1, d));
	if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
		return null;
	}
	return { y, m: mo, d };
}

/** Whether a string is a real calendar day, "2027-01-15". */
export function isDay(day: string): boolean {
	return parseDay(day) !== null;
}

function iso(y: number, mo: number, d: number): string {
	return new Date(Date.UTC(y, mo - 1, d)).toISOString().slice(0, 10);
}

/**
 * A day plus whole months. A month that is too short ends on its last day,
 * as in Postgres: 31 January plus one month is 28 (or 29) February.
 */
export function addMonths(day: string, months: number): string {
	const parsed = parseDay(day);
	if (!parsed) throw new Error(`Not a day: ${day}`);
	const index = parsed.y * 12 + (parsed.m - 1) + months;
	const y = Math.floor(index / 12);
	const mo = (index % 12) + 1;
	const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
	return iso(y, mo, Math.min(parsed.d, last));
}

/** Whole days from one day to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Today's date in a time zone, "2027-01-15". */
export function todayIn(timeZone: string, now = new Date()): string {
	try {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(now);
	} catch {
		return todayIn('Europe/Stockholm', now);
	}
}

/** The next renewal date: the last renewal (or the join date) plus the interval; null when none is needed. */
export function nextRenewal(queue: QueueDates): string | null {
	if (!queue.renew_every_months) return null;
	return addMonths(queue.last_renewed_on ?? queue.joined_on, queue.renew_every_months);
}

/** ok, soon (within SOON_DAYS, the day itself included) or overdue; null when no renewal is needed. */
export function queueState(queue: QueueDates, today: string): QueueState | null {
	const due = nextRenewal(queue);
	if (!due) return null;
	const days = daysBetween(today, due);
	if (days < 0) return 'overdue';
	return days <= SOON_DAYS ? 'soon' : 'ok';
}

/** Whole years and months from joining until today. */
export function timeInQueue(joinedOn: string, today: string): { years: number; months: number } {
	const from = parseDay(joinedOn);
	const to = parseDay(today);
	if (!from || !to) return { years: 0, months: 0 };
	let total = (to.y - from.y) * 12 + (to.m - from.m);
	if (to.d < from.d && addMonths(joinedOn, total) > today) total -= 1;
	total = Math.max(0, total);
	return { years: Math.floor(total / 12), months: total % 12 };
}

/** "I kön 2 år 3 mån", "I kön 8 mån", or "Ny i kön" for less than a month. */
export function formatTimeInQueue(joinedOn: string, today: string): string {
	const { years, months } = timeInQueue(joinedOn, today);
	if (years === 0 && months === 0) return m.queue_time_new();
	const time =
		years > 0 && months > 0
			? m.queue_time_years_months({ years, months })
			: years > 0
				? m.queue_time_years({ years })
				: m.queue_time_months({ months });
	return m.queue_in_queue({ time });
}

const dateLocale: Record<Language, string> = { sv: 'sv-SE', en: 'en-GB' };

/** "15 januari 2027" or "15 January 2027". */
export function formatQueueDate(day: string, language: Language): string {
	return new Intl.DateTimeFormat(dateLocale[language], {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
}

/** "mars 2024" or "March 2024", for "in the queue since". */
export function formatQueueMonth(day: string, language: Language): string {
	return new Intl.DateTimeFormat(dateLocale[language], {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
}

type CatalogLandlord = { id: string; name: string; website: string | null };

/** The queue's name: the catalog landlord's, or the one typed. */
export function queueName(
	queue: Pick<HousingQueueRow, 'landlord_id' | 'name'>,
	landlords: readonly Pick<CatalogLandlord, 'id' | 'name'>[]
): string {
	const landlord = queue.landlord_id ? landlords.find((l) => l.id === queue.landlord_id) : null;
	return landlord?.name ?? queue.name ?? queue.landlord_id ?? '';
}

/** What the row on Vi needs to know about a queue. */
export type QueueOnUs = Pick<HousingQueueRow, 'user_id' | 'landlord_id' | 'name'> & QueueDates;

/** How many of the queues should have been renewed already. */
export const countOverdue = (queues: readonly QueueDates[], today: string): number =>
	queues.filter((queue) => queueState(queue, today) === 'overdue').length;

/** What the mark for overdue queues says to a screen reader. */
export const lateQueuesLabel = (count: number): string =>
	count === 1 ? m.us_late_queues_one() : m.us_queues_overdue({ count });

/**
 * How the household's queues stand, in one line for Vi (spec 7.14): what is
 * overdue, else the next renewal within 30 days, else how many queues each
 * member is in. What is about the other member alone starts with their name.
 */
export function queuesAnswer(
	queues: readonly QueueOnUs[],
	{
		me,
		members,
		landlords,
		today,
		language
	}: {
		me: string;
		members: readonly { id: string; name: string }[];
		landlords: readonly Pick<CatalogLandlord, 'id' | 'name'>[];
		today: string;
		language: Language;
	}
): { answer: string; late: boolean } {
	const nameOf = (id: string) => members.find((member) => member.id === id)?.name;
	const said = (about: readonly QueueOnUs[], what: string) => {
		const owners = new Set(about.map((queue) => queue.user_id));
		const name = owners.size === 1 && !owners.has(me) ? nameOf(about[0].user_id) : undefined;
		return name ? m.us_queue_of({ name, what }) : what;
	};
	const date = (day: string) => formatQueueDate(day, language).replaceAll(' ', '\u00a0');

	const due = queues
		.flatMap((queue) => {
			const on = nextRenewal(queue);
			return on ? [{ queue, on, state: queueState(queue, today) }] : [];
		})
		.sort((a, b) => a.on.localeCompare(b.on));
	const overdue = due.filter(({ state }) => state === 'overdue');
	if (overdue.length > 0) {
		const [{ queue, on }] = overdue;
		const what =
			overdue.length === 1
				? m.us_queue_overdue({ queue: queueName(queue, landlords), date: date(on) })
				: m.us_queues_overdue({ count: overdue.length });
		return {
			answer: said(
				overdue.map(({ queue }) => queue),
				what
			),
			late: true
		};
	}
	const soon = due.find(({ state }) => state === 'soon');
	if (soon) {
		const queue = queueName(soon.queue, landlords);
		const what =
			soon.on === today
				? m.us_queue_today({ queue })
				: m.us_queue_soon({ queue, date: date(soon.on) });
		return { answer: said([soon.queue], what), late: false };
	}
	if (queues.length === 0) return { answer: m.us_queues_none(), late: false };

	const mine = queues.filter((queue) => queue.user_id === me).length;
	const counts = mine === 0 ? [] : [mine === 1 ? m.us_queues_one() : m.us_queues({ count: mine })];
	for (const { id, name } of members) {
		const count = id === me ? 0 : queues.filter((queue) => queue.user_id === id).length;
		if (count === 1) counts.push(m.us_queues_other_one({ name }));
		else if (count > 1) counts.push(m.us_queues_other({ name, count }));
	}
	return { answer: counts.join(' · '), late: false };
}

/** Where the member logs in: the queue's own page, or the landlord's website. */
export function queueUrl(
	queue: Pick<HousingQueueRow, 'landlord_id' | 'url'>,
	landlords: readonly CatalogLandlord[]
): string | null {
	if (queue.url) return queue.url;
	const landlord = queue.landlord_id ? landlords.find((l) => l.id === queue.landlord_id) : null;
	return landlord?.website ?? null;
}

/**
 * Queues grouped by member, members in the order given; inside a group,
 * the next renewal first and queues without one last. `due` is the date to
 * sort by, for a page that keeps its order while a renewal moves the date.
 */
export function groupByMember<
	Q extends QueueDates & { user_id: string; id: string },
	M extends { id: string }
>(
	queues: readonly Q[],
	members: readonly M[],
	due: (queue: Q) => string | null = nextRenewal
): { member: M; queues: Q[] }[] {
	const order = (q: Q) => due(q) ?? '9999-12-31';
	return members.map((member) => ({
		member,
		queues: queues
			.filter((q) => q.user_id === member.id)
			.sort((a, b) => order(a).localeCompare(order(b)) || a.id.localeCompare(b.id))
	}));
}

/**
 * A login page as people type it: "example.se/login" gives
 * "https://example.se/login", and http is upgraded to https (the database
 * takes https only). Empty gives null; anything else gives undefined.
 */
export function parseQueueUrl(input: string): string | null | undefined {
	const text = input.trim();
	if (text === '') return null;
	const withScheme = /^https?:\/\//i.test(text)
		? text.replace(/^http:\/\//i, 'https://')
		: `https://${text}`;
	if (/\s/.test(withScheme) || withScheme.length > MAX_QUEUE_URL) return undefined;
	try {
		const url = new URL(withScheme);
		if (url.protocol !== 'https:' || !url.hostname.includes('.')) return undefined;
	} catch {
		return undefined;
	}
	return withScheme;
}

export type QueueInput = {
	user_id: string;
	landlord_id: string | null;
	name: string | null;
	url: string | null;
	joined_on: string;
	renew_every_months: number | null;
	never_renew: boolean;
	last_renewed_on: string | null;
	note: string | null;
};

export type QueueField =
	| 'member'
	| 'queue'
	| 'name'
	| 'url'
	| 'joined_on'
	| 'renew_every_months'
	| 'last_renewed_on'
	| 'note';
export type QueueProblem =
	'required' | 'invalid' | 'too_long' | 'future' | 'personnummer' | 'exists';
export type QueueErrors = Partial<Record<QueueField, QueueProblem>>;

/**
 * Reads the add/edit form. A landlord picked from the catalog wins over a
 * typed name. Dates must be real days, not after today; a renewal not
 * before joining.
 */
export function parseQueueForm(
	form: FormData,
	today: string,
	members: readonly string[],
	landlordIds: readonly string[]
): { ok: true; value: QueueInput } | { ok: false; errors: QueueErrors } {
	const errors: QueueErrors = {};

	const member = formText(form, 'member');
	if (!members.includes(member)) errors.member = 'required';

	// "other" is a queue that is not in the catalog, typed by name.
	const landlordChoice = formText(form, 'landlord_id');
	const landlordInput = landlordChoice === 'other' ? '' : landlordChoice;
	const landlordId =
		landlordInput !== '' && landlordIds.includes(landlordInput) ? landlordInput : null;
	if (landlordInput !== '' && !landlordId) errors.queue = 'invalid';
	const nameInput = formText(form, 'name');
	const name = landlordId ? null : nameInput || null;
	if (!landlordId && !name && !errors.queue) errors.queue = 'required';
	if (name && name.length > MAX_QUEUE_NAME) errors.name = 'too_long';

	const url = parseQueueUrl(formText(form, 'url'));
	if (url === undefined) errors.url = 'invalid';

	const joinedOn = formText(form, 'joined_on');
	if (joinedOn === '') errors.joined_on = 'required';
	else if (!isDay(joinedOn)) errors.joined_on = 'invalid';
	else if (joinedOn > today) errors.joined_on = 'future';

	// A page opened before the question had named answers sends only the months.
	const renewal = formText(form, 'renewal') || 'other';
	const renewInput =
		renewal === 'other'
			? formText(form, 'renew_every_months')
			: ['never', 'unknown'].includes(renewal)
				? ''
				: renewal;
	let renew: number | null = null;
	if (renewInput === '') {
		if (formText(form, 'renewal') === 'other') errors.renew_every_months = 'required';
	} else {
		renew = /^\d{1,2}$/.test(renewInput) ? Number(renewInput) : NaN;
		if (!(renew >= 1 && renew <= MAX_RENEW_MONTHS)) errors.renew_every_months = 'invalid';
	}

	const renewedInput = formText(form, 'last_renewed_on');
	let renewed: string | null = null;
	if (renewedInput !== '') {
		renewed = renewedInput;
		if (!isDay(renewed)) errors.last_renewed_on = 'invalid';
		else if (renewed > today) errors.last_renewed_on = 'future';
		else if (isDay(joinedOn) && renewed < joinedOn) errors.last_renewed_on = 'invalid';
	}

	const note = formText(form, 'note');
	if (note.length > MAX_QUEUE_NOTE) errors.note = 'too_long';
	else if (hasPersonnummer(note)) errors.note = 'personnummer';

	if (Object.keys(errors).length > 0 || url === undefined) return { ok: false, errors };
	return {
		ok: true,
		value: {
			user_id: member,
			landlord_id: landlordId,
			name,
			url,
			joined_on: joinedOn,
			renew_every_months: renew,
			never_renew: renewal === 'never',
			last_renewed_on: renewed,
			note: note || null
		}
	};
}

/** Whether the member already has this queue, so that it is not noted twice. */
export function alreadyNoted(
	queue: Pick<QueueInput, 'user_id' | 'landlord_id' | 'name'>,
	queues: readonly Pick<HousingQueueRow, 'id' | 'user_id' | 'landlord_id' | 'name'>[],
	except?: string
): boolean {
	const plain = (name: string | null) => name?.trim().toLowerCase() ?? '';
	return queues.some(
		(other) =>
			other.id !== except &&
			other.user_id === queue.user_id &&
			(queue.landlord_id
				? other.landlord_id === queue.landlord_id
				: !other.landlord_id && plain(other.name) === plain(queue.name))
	);
}

export const QUEUES_PATH = '/search/queues';

/**
 * The notification for a queue's due reminders, in the member's language.
 * Several reminders that came at once (a queue added a week before its
 * date) become one notification, worded for the latest of them.
 */
export function queueReminderNotice(
	queue: PendingQueueReminderRecipient['queues'][number],
	language: Language
): Notice {
	const locale = { locale: language };
	const date = formatQueueDate(queue.due_on, language);
	const overdue = Math.min(...queue.lead_days) < 0;
	return {
		title: overdue
			? m.queue_reminder_overdue_title({}, locale)
			: m.queue_reminder_title({}, locale),
		body: overdue
			? m.queue_reminder_overdue_body({ queue: queue.name, date }, locale)
			: m.queue_reminder_body({ queue: queue.name, date }, locale),
		url: QUEUES_PATH,
		tag: `queue-${queue.id}`,
		kind: 'queue',
		listingId: null
	};
}
