import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import { formText } from '#lib/form.ts';

/** Statuses in the order of the search (spec 7.3). */
export const STATUSES: readonly ListingStatusName[] = [
	'new',
	'saved',
	'applied',
	'viewing_booked',
	'offered',
	'rejected',
	'declined',
	'signed'
];

/** The steps of a search that goes well, after "new" (spec 7.3). */
export const STATUS_STEPS = [
	'saved',
	'applied',
	'viewing_booked',
	'offered',
	'signed'
] as const satisfies readonly ListingStatusName[];

/** Ways a search for one listing ends without a contract. */
export const STATUS_ENDINGS = [
	'rejected',
	'declined'
] as const satisfies readonly ListingStatusName[];

/**
 * Where a status sits on the steps, for the step picker: steps before it are
 * done. Endings and "new" count as no step reached.
 */
export function stepIndex(status: ListingStatusName): number {
	return (STATUS_STEPS as readonly ListingStatusName[]).indexOf(status);
}

/**
 * The steps before a status that the home has really been through: a step that
 * was skipped (offered without a viewing) is not ticked. An ending keeps every
 * step on the way to it. `leaving`: another step is picked and not saved yet, so
 * the one the home is at is ticked too instead of ringed.
 */
export function stepsTaken(
	status: ListingStatusName,
	history: readonly { status: ListingStatusName }[],
	leaving = false
): Set<ListingStatusName> {
	const been = new Set(history.map((change) => change.status));
	const ended = (STATUS_ENDINGS as readonly ListingStatusName[]).includes(status);
	const end = ended ? STATUS_STEPS.length : Math.max(0, stepIndex(status) + (leaving ? 1 : 0));
	return new Set(STATUS_STEPS.slice(0, end).filter((s) => been.has(s)));
}

/**
 * The step after a status, for a one-tap "next step": none after a contract,
 * after an ending, or before the listing is saved.
 */
export function nextStep(status: ListingStatusName): (typeof STATUS_STEPS)[number] | null {
	const i = stepIndex(status);
	return i < 0 ? null : (STATUS_STEPS[i + 1] ?? null);
}

export type StatusChange = {
	status: ListingStatusName;
	viewing_at: string | null;
	answer_by: string | null;
	changed_by: string | null;
	changed_at: string;
};

/** What a member picks: the status and the time or day that belongs to it. */
export type StatusPick = Pick<StatusChange, 'status' | 'viewing_at' | 'answer_by'>;

/** Whether the text is a day in the calendar, "2027-01-15". */
export function isDay(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The latest change in a status history, or null when the listing is still new. */
export function currentStatus<T extends { changed_at: string }>(history: readonly T[]): T | null {
	let latest: T | null = null;
	for (const change of history) {
		if (!latest || change.changed_at > latest.changed_at) latest = change;
	}
	return latest;
}

/** Whether picking a status changes nothing, so it needs no line in the history. */
export function isSameStatus(current: StatusPick | null, next: StatusPick): boolean {
	const time = (value: string | null | undefined) => (value ? Date.parse(value) : null);
	return (
		(current?.status ?? 'new') === next.status &&
		time(current?.viewing_at) === time(next.viewing_at) &&
		(current?.answer_by ?? null) === next.answer_by
	);
}

/** Offset of a time zone from UTC at an instant, in minutes (Stockholm in winter: 60). */
function zoneOffsetMinutes(instant: Date, timeZone: string): number {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', {
			timeZone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		})
			.formatToParts(instant)
			.map((p) => [p.type, p.value])
	);
	const asUtc = Date.UTC(
		Number(parts.year),
		Number(parts.month) - 1,
		Number(parts.day),
		Number(parts.hour),
		Number(parts.minute),
		Number(parts.second)
	);
	return Math.round((asUtc - instant.getTime()) / 60000);
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Turns a wall-clock time from an `<input type="datetime-local">`
 * ("2027-01-10T14:00") in the given time zone into an ISO instant.
 * Returns null for anything else.
 */
export function localToInstant(value: string, timeZone: string): string | null {
	const match = LOCAL_DATE_TIME.exec(value);
	if (!match) return null;
	const [, y, mo, d, h, mi] = match.map(Number);
	const wall = Date.UTC(y, mo - 1, d, h, mi);
	const check = new Date(wall);
	if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
	// Two passes find the right offset also next to a daylight saving change.
	let instant = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60000;
	instant = wall - zoneOffsetMinutes(new Date(instant), timeZone) * 60000;
	return new Date(instant).toISOString();
}

/** The value for an `<input type="datetime-local">` showing an instant in a time zone. */
export function instantToLocal(iso: string, timeZone: string): string {
	const instant = new Date(iso);
	const wall = new Date(instant.getTime() + zoneOffsetMinutes(instant, timeZone) * 60000);
	return wall.toISOString().slice(0, 16);
}

/** What the status form sends. */
export type StatusInput = StatusPick & {
	/** Whose queue place an application used (spec 7.14). */
	queue_place_of?: string;
	/** Both members registered, each with their own place. */
	queue_place_both?: boolean;
};

/** The form value for "both members" where a queue place is picked. */
export const BOTH_PLACES = 'both';

/** A status change from the status form, or null when it is not valid. */
export function parseStatusForm(form: FormData, timeZone: string): StatusInput | null {
	const status = formText(form, 'status') as ListingStatusName;
	if (!STATUSES.includes(status)) return null;
	const none = { status, viewing_at: null, answer_by: null };
	const place = status === 'applied' ? formText(form, 'queue_place_of') : '';
	if (place === BOTH_PLACES) return { ...none, queue_place_both: true };
	if (place) return { ...none, queue_place_of: place };

	if (status === 'offered') {
		const day = formText(form, 'answer_by');
		if (!day) return none;
		return isDay(day) ? { ...none, answer_by: day } : null;
	}
	if (status !== 'viewing_booked') return none;

	const viewing = formText(form, 'viewing_at');
	if (!viewing) return none;
	const viewingAt = localToInstant(viewing, timeZone);
	return viewingAt ? { ...none, viewing_at: viewingAt } : null;
}

/** The columns for a queue place picked in a form: a member's id, both, or nothing. */
export function queuePlaceUsed(value: string): {
	queue_place_of: string | null;
	queue_place_both: boolean;
} {
	return value === BOTH_PLACES
		? { queue_place_of: null, queue_place_both: true }
		: { queue_place_of: value || null, queue_place_both: false };
}

/** A note from the note form: trimmed, 1 to 5,000 characters, or null. */
export function parseNoteForm(form: FormData): string | null {
	const body = formText(form, 'body');
	return body.length >= 1 && body.length <= 5000 ? body : null;
}

function icsDate(date: Date): string {
	return date
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}/, '');
}

function icsText(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/\n/g, '\\n')
		.replace(/([,;])/g, '\\$1');
}

/** Folds a content line at 75 octets, as RFC 5545 requires. */
function icsFold(line: string): string {
	const bytes = new TextEncoder().encode(line);
	if (bytes.length <= 75) return line;
	const parts: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const charSize = new TextEncoder().encode(char).length;
		if (size + charSize > (parts.length === 0 ? 75 : 74)) {
			parts.push(current);
			current = '';
			size = 0;
		}
		current += char;
		size += charSize;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

/** A calendar file (.ics) with one event for a viewing, one hour long. */
export function viewingIcs(viewing: {
	uid: string;
	start: string;
	summary: string;
	location: string | null;
	url: string;
	now?: Date;
}): string {
	const start = new Date(viewing.start);
	const end = new Date(start.getTime() + 60 * 60000);
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Flyttapp//Viewing//EN',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'BEGIN:VEVENT',
		`UID:${viewing.uid}`,
		`DTSTAMP:${icsDate(viewing.now ?? new Date())}`,
		`DTSTART:${icsDate(start)}`,
		`DTEND:${icsDate(end)}`,
		`SUMMARY:${icsText(viewing.summary)}`,
		...(viewing.location ? [`LOCATION:${icsText(viewing.location)}`] : []),
		`URL:${viewing.url}`,
		`DESCRIPTION:${icsText(viewing.url)}`,
		'END:VEVENT',
		'END:VCALENDAR'
	];
	return lines.map(icsFold).join('\r\n') + '\r\n';
}
