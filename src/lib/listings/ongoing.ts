import { daysUntil } from '#lib/listings/labels.ts';
import { hasEnded } from '#lib/listings/feed.ts';
import { CLOSES_AFTER_MS } from '#lib/viewing.ts';
import type { ListingStatusName, ListingType } from '#lib/supabase/database.types.ts';

/**
 * På gång (spec 7.3): the homes the household has acted on, by what they ask
 * for. Pure, so it is tested; the page words it.
 */

/** A home as the page's load shapes it (src/lib/server/ongoing.ts). */
export type OngoingHome = {
	id: string;
	title: string | null;
	address: string | null;
	type: ListingType;
	rent_sek: number | null;
	rooms: number | null;
	/** The last application day. */
	closes_at: string | null;
	image: string | null;
	/** Let by queue time: the household registers interest instead of writing. */
	byQueue: boolean;
	/** The source has taken the ad down. */
	adGone: boolean;
	status: ListingStatusName;
	changedAt: string;
	viewingAt: string | null;
	answerBy: string | null;
	/** Always false here, for `withChanges()`. */
	notInterested: boolean;
	/** The reader has rated the home. */
	rated: boolean;
	/** The mean of both members' overall ratings, once both have rated. */
	mean: number | null;
};

/**
 * What a home asks of the household:
 *
 * - `answer`: an offer, by its last day if that is known.
 * - `viewing`: a viewing that is booked and not over.
 * - `when`: a viewing whose time is not written down.
 * - `rate`: they have been there, and the reader has not said what they thought.
 * - `apply`: saved, with a last application day ahead.
 */
export type StepKind = 'answer' | 'viewing' | 'when' | 'rate' | 'apply';

export type Step<H extends OngoingHome = OngoingHome> = {
	kind: StepKind;
	home: H;
	/** The day it has to be done by, or happens: a date or an instant. */
	due: string | null;
	/** Today is the day. */
	today: boolean;
};

export type Ongoing<H extends OngoingHome = OngoingHome> = {
	todo: Step<H>[];
	/** Applied for, or seen and rated: the landlord has the next word. */
	waiting: H[];
	/** Saved, with no day to keep. */
	saved: H[];
	signed: H[];
	ended: H[];
};

/** Whether a booked viewing is over: the checklist closes three hours after it starts. */
export function viewingOver(home: Pick<OngoingHome, 'viewingAt'>, now: Date): boolean {
	return home.viewingAt !== null && Date.parse(home.viewingAt) + CLOSES_AFTER_MS < now.getTime();
}

function stepOf<H extends OngoingHome>(home: H, timeZone: string, now: Date): Step<H> | null {
	const isToday = (day: string) => daysUntil(day, timeZone, now) === 0;
	switch (home.status) {
		case 'offered':
			return {
				kind: 'answer',
				home,
				due: home.answerBy,
				today: home.answerBy !== null && isToday(home.answerBy)
			};
		case 'viewing_booked':
			if (!home.viewingAt) return { kind: 'when', home, due: null, today: false };
			if (viewingOver(home, now))
				return home.rated ? null : { kind: 'rate', home, due: home.viewingAt, today: false };
			return { kind: 'viewing', home, due: home.viewingAt, today: isToday(home.viewingAt) };
		case 'saved':
			return home.closes_at && daysUntil(home.closes_at, timeZone, now) >= 0
				? { kind: 'apply', home, due: home.closes_at, today: isToday(home.closes_at) }
				: null;
		default:
			return null;
	}
}

/**
 * How soon a step comes: today first, then an offer without a day or whose day
 * has passed and a rating while the visit is fresh, then the days in order,
 * and last a viewing without a time.
 */
function order(step: Step, timeZone: string, now: Date): number {
	if (step.today) return -1;
	if (step.kind === 'answer' && !step.due) return 0;
	if (!step.due) return Number.MAX_SAFE_INTEGER;
	return Math.max(0, daysUntil(step.due, timeZone, now));
}

const newestFirst = (a: OngoingHome, b: OngoingHome) => b.changedAt.localeCompare(a.changedAt);

export function sortOngoing<H extends OngoingHome>(
	homes: readonly H[],
	timeZone: string,
	now: Date
): Ongoing<H> {
	const result: Ongoing<H> = { todo: [], waiting: [], saved: [], signed: [], ended: [] };
	for (const home of homes) {
		const step = stepOf(home, timeZone, now);
		if (step) result.todo.push(step);
		else if (hasEnded(home.status)) result.ended.push(home);
		else if (home.status === 'signed') result.signed.push(home);
		else if (home.status === 'saved') result.saved.push(home);
		else if (home.status !== 'new') result.waiting.push(home);
	}
	result.todo.sort(
		(a, b) =>
			order(a, timeZone, now) - order(b, timeZone, now) || (a.due ?? '').localeCompare(b.due ?? '')
	);
	for (const list of [result.waiting, result.saved, result.signed, result.ended])
		list.sort(newestFirst);
	return result;
}

/** The homes still open that the household has been to see, the latest visit first. */
export function seenHomes<H extends OngoingHome>(homes: readonly H[], now: Date): H[] {
	return homes
		.filter(
			(home) =>
				!hasEnded(home.status) &&
				home.status !== 'new' &&
				home.status !== 'signed' &&
				(home.rated || home.mean !== null || viewingOver(home, now))
		)
		.sort(newestFirst);
}
