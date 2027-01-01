/** Calendar files (RFC 5545) and the same event for Google Calendar. Pure, so it is tested. */

/** When an event is: a start and an end, or a whole day ("2027-01-16"). */
export type CalendarTime = { start: Date; end: Date } | { day: string };

export type CalendarEvent = {
	uid: string;
	when: CalendarTime;
	summary: string;
	location: string | null;
	description: string;
	url: string;
	/** Higher each time the same event is made, so that a newer one replaces it. */
	sequence?: number;
};

/** "20270116T080000Z" */
const instant = (date: Date) =>
	date
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}/, '');

const dayAfter = (day: string) =>
	new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const plain = (day: string) => day.replaceAll('-', '');

function text(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/\n/g, '\\n')
		.replace(/([,;])/g, '\\$1');
}

/** Folds a content line at 75 octets, as RFC 5545 requires. */
function fold(line: string): string {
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

/** A calendar file (.ics) with these events. */
export function calendarFile(events: readonly CalendarEvent[], product: string, now: Date): string {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:-//Flyttapp//${product}//EN`,
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		...events.flatMap(({ uid, when, summary, location, description, url, sequence }) => [
			'BEGIN:VEVENT',
			`UID:${uid}`,
			`DTSTAMP:${instant(now)}`,
			...(sequence === undefined ? [] : [`SEQUENCE:${sequence}`]),
			...('day' in when
				? [`DTSTART;VALUE=DATE:${plain(when.day)}`, `DTEND;VALUE=DATE:${plain(dayAfter(when.day))}`]
				: [`DTSTART:${instant(when.start)}`, `DTEND:${instant(when.end)}`]),
			`SUMMARY:${text(summary)}`,
			...(location ? [`LOCATION:${text(location)}`] : []),
			`URL:${url}`,
			`DESCRIPTION:${text(description)}`,
			'END:VEVENT'
		]),
		'END:VCALENDAR'
	];
	return lines.map(fold).join('\r\n') + '\r\n';
}

/** Opens Google Calendar with the event filled in. */
export function googleCalendarUrl({
	when,
	summary,
	location,
	description
}: Pick<CalendarEvent, 'when' | 'summary' | 'location' | 'description'>): string {
	const url = new URL('https://calendar.google.com/calendar/render');
	url.searchParams.set('action', 'TEMPLATE');
	url.searchParams.set('text', summary);
	url.searchParams.set(
		'dates',
		'day' in when
			? `${plain(when.day)}/${plain(dayAfter(when.day))}`
			: `${instant(when.start)}/${instant(when.end)}`
	);
	url.searchParams.set('details', description);
	if (location) url.searchParams.set('location', location);
	return url.href;
}
