// How the admin pages write a time and a date: one way on all of them.

import { getLocale } from '#lib/paraglide/runtime.js';

const timeZone = 'Europe/Stockholm';

function format(iso: string | null, clock: boolean, now: Date): string {
	if (!iso) return '–';
	const at = new Date(iso);
	const year = (date: Date) => date.toLocaleDateString('sv-SE', { year: 'numeric', timeZone });
	return at.toLocaleString(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
		day: 'numeric',
		month: 'short',
		year: year(at) === year(now) ? undefined : 'numeric',
		...(clock && { hour: '2-digit', minute: '2-digit' }),
		timeZone
	});
}

/** "19 dec. 14:07"; the year is named only when it is not this one. */
export const adminTime = (iso: string | null, now = new Date()) => format(iso, true, now);

/** "19 dec.", or "19 dec. 2025". */
export const adminDate = (iso: string | null, now = new Date()) => format(iso, false, now);
