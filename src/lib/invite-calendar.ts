/** The parts a friend has said yes to, for their own calendar (issue #420, spec 7.19). Pure. */
import type { CalendarEvent, CalendarTime } from '#lib/ics.ts';
import { newDay, notThen, partName, partStay, type AnsweredPart } from '#lib/invite.ts';
import { localToInstant } from '#lib/listings/status.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';

/** Without an end an event needs one all the same; the text says that it is not decided. */
const HOURS = 2;
const ZONE = 'Europe/Stockholm';

/** What can be put in the calendar: ahead, and the friend's yes still holds for it. */
export const forCalendar = (parts: readonly AnsweredPart[], today: string) =>
	parts.filter((part) => part.day >= today && !newDay(part) && !notThen(part, part.stay));

/** Their own time there, by the clock in Sweden on that day; the whole day without a time. */
function whenOf(part: AnsweredPart): { when: CalendarTime; open: boolean } {
	const stay = partStay(part, part.stay);
	const from = stay?.from ?? part.starts_at?.slice(0, 5);
	const until = stay?.until ?? part.ends_at?.slice(0, 5);
	const at = (time: string) => localToInstant(`${part.day}T${time}`, ZONE);
	const start = from ? at(from) : null;
	if (!start) return { when: { day: part.day }, open: false };
	const end = until ? at(until) : null;
	return {
		when: {
			start: new Date(start),
			end: end ? new Date(end) : new Date(Date.parse(start) + HOURS * 3_600_000)
		},
		open: end === null
	};
}

/** An event for a part: with its address only when the page shows it to this friend. */
export function partEvent(
	part: AnsweredPart,
	page: { url: string; host: string },
	locale: Language
): CalendarEvent {
	const options = { locale };
	const { when, open } = whenOf(part);
	const places = part.addresses.map(({ street, town }) =>
		[street, town].filter(Boolean).join(', ')
	);
	return {
		uid: `move-${part.id}@${page.host}`,
		when,
		summary: m.invite_calendar_event({ part: partName(part, locale) }, options),
		// A trip starts at the first of its two.
		location: places[0] ?? part.town ?? part.from,
		description: [
			places.length > 1 && m.invite_trip_from_to({ from: places[0], to: places[1] }, options),
			...part.addresses.flatMap(({ parking }) =>
				parking ? [m.invite_address_parking({ where: parking }, options)] : []
			),
			open && m.invite_calendar_open_end({}, options),
			m.invite_calendar_more({ url: page.url }, options)
		]
			.filter(Boolean)
			.join('\n'),
		url: page.url
	};
}
