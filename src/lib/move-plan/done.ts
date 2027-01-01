import { m } from '#lib/paraglide/messages.js';
import { dayInWords } from './called.ts';

/** "Klart i går av Sam": who ticked a task and when (spec 7.19), or '' when it is not known who. */
export function doneText({
	day,
	today,
	by
}: {
	/** The day it was ticked, in the member's own time. */
	day: string;
	today: string;
	/** Who ticked it: null for the reader, '' when it is not known. */
	by: string | null;
}): string {
	if (by === '') return '';
	const date = dayInWords(day, today);
	return by === null ? m.move_done_you({ date }) : m.move_done_by({ name: by, date });
}
