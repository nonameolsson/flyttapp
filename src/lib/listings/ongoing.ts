import { FOLLOW_UP_DAYS, timeToFollowUp } from '#lib/follow-up.ts';
import { daysUntil } from '#lib/listings/labels.ts';
import { hasEnded } from '#lib/listings/feed.ts';
import { CLOSES_AFTER_MS } from '#lib/viewing.ts';
import type { ListingStatusName, ListingType, OpinionStage } from '#lib/supabase/database.types.ts';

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
	/** The reader has said their part: rated the home, or that they were not there. */
	rated: boolean;
	/** They have written to the landlord since the viewing: that is a yes. */
	saidYes: boolean;
	/** The latest letter they say they sent, for a home applied for. */
	letterAt: string | null;
	/** When a member last said that they keep waiting for the answer. */
	keptWaitingAt: string | null;
	/** What the other member has asked the reader, who has not answered (spec 7.3). */
	asked: OpinionStage | null;
	/** The other member has rated the home. */
	otherRated: boolean;
	/** Who set the status the home has now; null once that account is gone. */
	changedBy: string | null;
	/** The reader's score, worked out for saved homes only (spec 6). */
	score: number | null;
	/** The mean of both members' overall ratings, once both have rated. */
	mean: number | null;
	/** The overall rating of the only one who was there, and whether that is the reader. */
	only: { overall: number; own: boolean } | null;
	/** One of them has said that they were not at the viewing. */
	someoneAway: boolean;
	/** The reader was not there, and the other one has not rated yet. */
	awaitsOther: boolean;
};

/**
 * What a home asks of the household:
 *
 * - `answer`: an offer, by its last day if that is known.
 * - `viewing`: a viewing that is booked and not over.
 * - `when`: a viewing whose time is not written down.
 * - `rate`: they have been there, and the reader has not said what they thought,
 *   or that they were not along.
 * - `decide`: seen and rated, or seen over a week ago: go on, or say no?
 * - `apply`: saved, with a last application day ahead. Where one registers in the
 *   ad itself (a queue), only while the ad is still there.
 * - `question`: the other member has asked what the reader thinks, and nothing
 *   above has a day to keep. Where something has, its step also says that they
 *   are asked (`home.asked`).
 */
export type StepKind = 'answer' | 'viewing' | 'when' | 'rate' | 'decide' | 'apply' | 'question';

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
	/** Applied for, or said yes to after the viewing: the landlord has the next word. Long silent ones first. */
	waiting: H[];
	/** Saved, with no day to keep: the best for the reader first. */
	saved: H[];
	signed: H[];
	ended: H[];
};

/** Whether a booked viewing is over: the checklist closes three hours after it starts. */
export function viewingOver(home: Pick<OngoingHome, 'viewingAt'>, now: Date): boolean {
	return home.viewingAt !== null && Date.parse(home.viewingAt) + CLOSES_AFTER_MS < now.getTime();
}

/** Rating is asked for while the visit is fresh; then only the decision is. */
const RATE_WITHIN_MS = 7 * 86_400_000;

/** The viewing was over a week ago: the decision is asked for, rated or not. */
export const decisionIsDue = (viewingAt: string, now: Date): boolean =>
	now.getTime() - Date.parse(viewingAt) >= RATE_WITHIN_MS;

/** What comes after a viewing stands below the days up to this many ahead. */
const AFTER_DAYS = 3;

function stepOf<H extends OngoingHome>(home: H, timeZone: string, now: Date): Step<H> | null {
	const step = ownStep(home, timeZone, now);
	// What a viewing asks is the same question: the other member's comes first.
	return home.asked && (!step || step.kind === 'rate' || step.kind === 'decide')
		? { kind: 'question', home, due: null, today: false }
		: step;
}

function ownStep<H extends OngoingHome>(home: H, timeZone: string, now: Date): Step<H> | null {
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
			if (viewingOver(home, now)) {
				if (home.saidYes) return null;
				const kind = home.rated || decisionIsDue(home.viewingAt, now) ? 'decide' : 'rate';
				return { kind, home, due: home.viewingAt, today: false };
			}
			return { kind: 'viewing', home, due: home.viewingAt, today: isToday(home.viewingAt) };
		case 'saved':
			if (home.byQueue && home.adGone) return null;
			return home.closes_at && daysUntil(home.closes_at, timeZone, now) >= 0
				? { kind: 'apply', home, due: home.closes_at, today: isToday(home.closes_at) }
				: null;
		default:
			return null;
	}
}

/**
 * How soon a step comes: today first, then an offer without a day or whose day
 * has passed, then the days in order, and last a viewing without a time. A
 * decision after a viewing, and then a rating, wait for what is due within a few
 * days: they can be done later, and a last day that is missed cannot. The other
 * member's question comes after what is for today or tomorrow.
 */
function order(step: Step, timeZone: string, now: Date): number {
	if (step.today) return -1;
	if (step.kind === 'answer' && !step.due) return 0;
	if (step.kind === 'question') return 1.5;
	if (step.kind === 'decide') return AFTER_DAYS + 0.3;
	if (step.kind === 'rate') return AFTER_DAYS + 0.6;
	if (!step.due) return Number.MAX_SAFE_INTEGER;
	return Math.max(0, daysUntil(step.due, timeZone, now));
}

/** To be done today or tomorrow, or an offer nobody knows the last day of. These stand first. */
export const isPressing = (step: Step, timeZone: string, now: Date): boolean =>
	order(step, timeZone, now) <= 1;

/**
 * Applied for some days ago (the member's own choice, as for the reminder) and
 * nothing heard: time to ask again, to keep waiting or to let it go. Where homes
 * are let by queue time, silence is how it works.
 */
export const isSilent = (
	home: OngoingHome,
	timeZone: string,
	now: Date,
	days = FOLLOW_UP_DAYS
): boolean =>
	home.status === 'applied' &&
	!home.byQueue &&
	timeToFollowUp(
		{ ...home, appliedAt: home.changedAt, closesAt: home.closes_at },
		days,
		timeZone,
		now
	);

const newestFirst = (a: OngoingHome, b: OngoingHome) => b.changedAt.localeCompare(a.changedAt);

export function sortOngoing<H extends OngoingHome>(
	homes: readonly H[],
	timeZone: string,
	now: Date,
	followUpDays = FOLLOW_UP_DAYS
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
	// An offer's last day comes before a question, however far ahead it is.
	const lastOffer = Math.max(
		...result.todo.map((step) => (step.kind === 'answer' ? order(step, timeZone, now) : 0)),
		0
	);
	const place = (step: Step) =>
		step.kind === 'question'
			? Math.max(order(step, timeZone, now), lastOffer + 0.1)
			: order(step, timeZone, now);
	result.todo.sort((a, b) => place(a) - place(b) || (a.due ?? '').localeCompare(b.due ?? ''));
	for (const list of [result.waiting, result.saved, result.signed, result.ended])
		list.sort(newestFirst);
	const silent = (home: H) => Number(isSilent(home, timeZone, now, followUpDays));
	result.waiting.sort((a, b) => silent(b) - silent(a));
	result.saved.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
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
