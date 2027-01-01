import { addDays } from '#lib/move-plan.ts';
import { addMonths, isDay } from '#lib/queues.ts';

/**
 * Reads a day out of what a member writes, "ring Telia på fredag" or "call
 * them by 5 March" (spec 7.19), by rules and in both languages, as the two
 * members may write in one each. It only suggests: the page shows the day
 * before it is saved. Pure, so it can be tested.
 */

export type DateInWords = {
	day: string;
	/** What was read as the day, as it is written. */
	words: string;
	/** The text without those words, or as it is when more comes after them. */
	rest: string;
};

const WEEKDAYS = [
	['söndagen', 'söndag', 'sunday', 'sön', 'sun'],
	['måndagen', 'måndag', 'monday', 'mån', 'mon'],
	['tisdagen', 'tisdag', 'tuesday', 'tis', 'tue'],
	['onsdagen', 'onsdag', 'wednesday', 'ons', 'wed'],
	['torsdagen', 'torsdag', 'thursday', 'tors', 'thu'],
	['fredagen', 'fredag', 'friday', 'fre', 'fri'],
	['lördagen', 'lördag', 'saturday', 'lör', 'sat']
];

const MONTHS = [
	['januari', 'january', 'jan'],
	['februari', 'february', 'feb'],
	['mars', 'march', 'mar'],
	['april', 'apr'],
	['maj', 'may'],
	['juni', 'june', 'jun'],
	['juli', 'july', 'jul'],
	['augusti', 'august', 'aug'],
	['september', 'sept', 'sep'],
	['oktober', 'october', 'okt', 'oct'],
	['november', 'nov'],
	['december', 'dec']
];

const SWEDISH = ['en|ett', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta', 'nio', 'tio'];
const ENGLISH = ['a|one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const oneOf = (names: string[]) => [...names].sort((a, b) => b.length - a.length).join('|');
const month = oneOf(MONTHS.flat());
const weekday = oneOf(WEEKDAYS.flatMap((names) => names.slice(0, 3)));
/** "på fre" is a day; "fre" alone is not. */
const anyWeekday = oneOf(WEEKDAYS.flat());
/** What stands before a day and goes with it. */
const mark = '(?:(?:senast|före|innan|till|by|before|until)\\s+(?:(?:på|on)\\s+)?|(?:på|on)\\s+)';
const the = '(?:(?:den|the)\\s+)?';
const date = '(\\d{1,2})(?::?[ae]|:?[dt]?je|\\.|st|nd|rd|th)?';
const year = '(?:,?\\s+(\\d{4}))?';
/** Nothing more comes after it. */
const last = '(?=[\\s.,!?)]*$)';
/** The same, or only a time. */
const lastOrTime = '(?=\\s*(?:[.,!?)]|$|kl\\b|at\\b))';

const pad = (n: number) => String(n).padStart(2, '0');
const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
/** Monday is 0. */
const weekdayNamed = (name: string) =>
	(WEEKDAYS.findIndex((names) => names.includes(name)) + 6) % 7;
const monthNamed = (name: string) => MONTHS.findIndex((names) => names.includes(name)) + 1;

/** That day of that month, the next time unless a year is given; null for a day that is not there, or has been. */
function dayOf(
	date: string,
	inMonth: number,
	inYear: string | undefined,
	today: string
): string | null {
	const from = Number(inYear ?? today.slice(0, 4));
	// Far enough for 29 February.
	for (let y = from; y <= from + (inYear ? 0 : 4); y++) {
		const day = `${y}-${pad(inMonth)}-${pad(Number(date))}`;
		if (isDay(day) && day >= today) return day;
	}
	return null;
}

/** The next time it is the 5th, in this month or a later one. */
function nextOfMonth(date: string, today: string): string | null {
	const [year, now] = today.split('-').map(Number);
	for (let i = 0; i < 3; i++) {
		const m = now - 1 + i;
		const day = `${year + Math.floor(m / 12)}-${pad((m % 12) + 1)}-${pad(Number(date))}`;
		if (isDay(day) && day >= today) return day;
	}
	return null;
}

/** In the week after this one, which is how most people mean "next Friday". */
const inNextWeek = (name: string, today: string) =>
	addDays(today, 7 - weekdayOf(today) + weekdayNamed(name));

function later(count: string, unit: string, words: string[], today: string): string {
	const number = Number(count) || words.findIndex((names) => names.split('|').includes(count)) + 1;
	if (/^m/.test(unit)) return addMonths(today, number);
	return addDays(today, number * (/^[vw]/.test(unit) ? 7 : 1));
}

type Read = (found: string[], today: string) => string | null;

/**
 * Each way to write a day, the most exact first. The first that fits decides,
 * also when it is no day to come: "fredag 5 mars 2020" is not next Friday.
 */
const WRITTEN: [string, Read][] = [
	[
		`${mark}?${the}(\\d{4}-\\d{2}-\\d{2})`,
		([day], today) => (isDay(day) && day >= today ? day : null)
	],
	[
		`${mark}?${the}(?:(?:${anyWeekday})\\s+${the})?${date}\\s+(?:of\\s+)?(${month})${year}`,
		([day, name, inYear], today) => dayOf(day, monthNamed(name), inYear, today)
	],
	...[mark, ''].map((before): [string, Read] => [
		// "May 20 people" is no day without such a word, or more after it.
		`${before}(?:(?:${anyWeekday}),?\\s+)?(${month})\\s+${date}${year}${before ? '' : last}`,
		([name, day, inYear], today) => dayOf(day, monthNamed(name), inYear, today)
	]),
	// Nor is "1/2 liter".
	...[`(?:senast|före|innan|by|before|until|den|on|${anyWeekday})\\s+${the}`, `(?:till\\s+)?`].map(
		(before, i): [string, Read] => [
			`${before}(\\d{1,2})/(\\d{1,2})(?:[/\\s](\\d{4}))?${i ? lastOrTime : ''}`,
			([day, number, inYear], today) => dayOf(day, Number(number), inYear, today)
		]
	),
	[
		`${mark}?(?:i\\s*över\\s*morgon|övermorgon|the day after tomorrow)`,
		(_, today) => addDays(today, 2)
	],
	[`${mark}?(?:i\\s?morgon|i\\s?morr?n|tomorrow)`, (_, today) => addDays(today, 1)],
	[`${mark}?(?:i\\s?dag|i\\s?kväll|today|tonight)`, (_, today) => today],
	[
		`om\\s+(\\d{1,2}|${SWEDISH.join('|')})\\s+(dag|dagar|vecka|veckor|månad|månader)`,
		([count, unit], today) => later(count, unit, SWEDISH, today)
	],
	[
		`in\\s+(\\d{1,2}|${ENGLISH.join('|')})\\s+(days?|weeks?|months?)`,
		([count, unit], today) => later(count, unit, ENGLISH, today)
	],
	// Which week it is, is not known here.
	[`(?:${anyWeekday})\\s+(?:i\\s+|in\\s+)?(?:vecka|week|v\\.?)\\s*\\d{1,2}`, () => null],
	[
		`${mark}?(${anyWeekday})\\s+(?:nästa\\s+vecka|next\\s+week)`,
		([name], today) => inNextWeek(name, today)
	],
	[`${mark}?(?:nästa|next)\\s+(${anyWeekday})`, ([name], today) => inNextWeek(name, today)],
	// Said on a Friday, "on Friday" is the next one: this one is "today".
	...[`${mark}(?:this\\s+)?(${anyWeekday})`, `(?<!black\\s|good\\s)(${weekday})${last}`].map(
		(source): [string, Read] => [
			source,
			([name], today) => addDays(today, ((weekdayNamed(name) - weekdayOf(today) + 6) % 7) + 1)
		]
	),
	[`${mark}?den\\s+${date}${last}`, ([day], today) => nextOfMonth(day, today)],
	[`${mark}?the\\s+(\\d{1,2})(?:st|nd|rd|th)${last}`, ([day], today) => nextOfMonth(day, today)]
];
const RULES = WRITTEN.map(([source, read]): [RegExp, Read] => [
	// `\b` knows neither å, ä nor ö.
	new RegExp(`(?<![\\p{L}\\d/-])(?:${source})(?![\\p{L}\\d/-])`, 'iu'),
	read
]);

/** The first day written in the text, or null. */
export function dateInWords(text: string, today: string): DateInWords | null {
	for (const [pattern, read] of RULES) {
		const found = pattern.exec(text);
		if (!found) continue;
		const day = read(
			found.slice(1).map((part) => part?.toLowerCase()),
			today
		);
		if (!day) return null;
		const before = text.slice(0, found.index);
		const after = text.slice(found.index + found[0].length);
		// "på måndag morgon" or "på lördag och söndag" says more than the day: kept as it is written.
		const whole = before.trim() === '' ? /^\s*[,:;–-]/.test(after) : /^[\s.,!?)]*$/.test(after);
		const rest = whole
			? `${before.trimEnd()} ${after.trimStart()}`
					.replace(/\s*\(\s*\)/g, '')
					.replace(/\s+([,.!?)])/g, '$1')
					.replace(/^[\s,.:;–-]+|[\s,:;–-]+$/g, '')
			: text.trim();
		// A day and nothing to do on it.
		if (!/\p{L}/u.test(before + after)) return null;
		return { day, words: found[0], rest };
	}
	return null;
}
