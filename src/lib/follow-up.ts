import { dayOf } from '#lib/notifications.ts';

/**
 * Following up an application (spec 7.7): the day to ask whether the landlord
 * has answered. Pure, and one rule for the reminder, the home's page and
 * På gång, so that they ask on the same day.
 */

/** How many days a member can choose to wait; 0 sends no reminder. */
export const FOLLOW_UP_DAY_OPTIONS = [0, 3, 5, 7, 10, 14] as const;

/** Used by the pages for a member who has turned the reminder off. */
export const FOLLOW_UP_DAYS = 7;

export type Application = {
	/** When the status became Applied. */
	appliedAt: string;
	/** The latest letter they say they sent. */
	letterAt: string | null;
	/** The last application day: landlords seldom answer before it. */
	closesAt: string | null;
	/** When a member last said that they keep waiting. */
	keptWaitingAt: string | null;
};

const later = (a: string, b: string | null) => (b && Date.parse(b) > Date.parse(a) ? b : a);

/** What the days are counted from: an instant, and the day it counts as. */
export function countedFrom(
	{ appliedAt, letterAt, closesAt, keptWaitingAt }: Application,
	timeZone: string
): { since: string; day: string; waited: boolean } {
	const written = later(appliedAt, letterAt);
	const since = later(written, keptWaitingAt);
	const day = dayOf(since, timeZone);
	return { since, day: closesAt && closesAt > day ? closesAt : day, waited: since !== written };
}

export function addDays(day: string, days: number): string {
	const date = new Date(`${day}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

/** The day (YYYY-MM-DD) from which the pages ask whether the landlord has answered. */
export const followUpDay = (application: Application, days: number, timeZone: string): string =>
	addDays(countedFrom(application, timeZone).day, days || FOLLOW_UP_DAYS);

export const timeToFollowUp = (
	application: Application,
	days: number,
	timeZone: string,
	now: Date
): boolean => dayOf(now.toISOString(), timeZone) >= followUpDay(application, days, timeZone);
