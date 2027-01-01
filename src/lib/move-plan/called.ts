import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

/** "i dag", "i går" or "3 januari", for something that has been done. */
export function dayInWords(day: string, today: string): string {
	if (day === today) return m.move_call_today();
	if (day === addDays(today, -1)) return m.move_call_yesterday();
	return new Intl.DateTimeFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
}

/** "Sam ringde i går, inget svar": the latest call about a task, or '' (spec 7.19). */
export function calledText({
	day,
	today,
	caller,
	noAnswer,
	written
}: {
	/** The day of the call, in the member's own time. */
	day: string | null;
	today: string;
	/** Who made it: null for the reader, '' when it is not known. */
	caller: string | null;
	noAnswer: boolean;
	/** The contact has only an e-mail address. */
	written: boolean;
}): string {
	if (!day) return '';
	const date = dayInWords(day, today);
	const text =
		caller === null
			? (written ? m.move_wrote_you : m.move_called_you)({ date })
			: caller
				? (written ? m.move_wrote_by : m.move_called_by)({ name: caller, date })
				: (written ? m.move_wrote : m.move_called)({ date });
	return noAnswer ? `${text}, ${m.move_called_no_answer()}` : text;
}
