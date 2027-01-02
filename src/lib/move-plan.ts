import type { Notice } from '#lib/alerts.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
import { FOLLOW_UP_DAYS, isFollowUp, isResting, type Called } from '#lib/move-calls.ts';
import { m } from '#lib/paraglide/messages.js';
import { addMonths, daysBetween, formatQueueDate, isDay } from '#lib/queues.ts';
import type {
	Language,
	MoveTaskFields,
	MoveTaskKind,
	MoveTaskRow,
	NewMoveTask,
	PendingMoveReminderRecipient
} from '#lib/supabase/database.types.ts';

/**
 * The moving plan (spec 7.19): the tasks a signed home starts with, their
 * dates, and what the plan's page and its reminders say. Pure, so it can be
 * tested without a database.
 *
 * The app suggests dates from what the members typed. It gives no legal
 * advice: the notice period is theirs, and the text says to check the contract.
 */

/** The tasks in the order they usually come, which also settles equal dates. */
export const MOVE_TASK_KINDS = [
	'notice',
	'contract',
	'sorting',
	'movers',
	'electricity',
	'broadband',
	'packing',
	'insurance',
	'mail',
	'furnishing',
	'cleaning',
	'prepare',
	'handover',
	'photos',
	'registration',
	'keys',
	'boxes',
	'custom'
] as const satisfies readonly MoveTaskKind[];

/**
 * Days from the move-in date. Starting points, not rules. Electricity has a
 * week more than the other contracts: the grid company usually wants a
 * month's notice for the old home.
 */
const DAYS_FROM_MOVE_IN = {
	// Selling takes longest, and nothing should be packed in vain.
	sorting: -42,
	movers: -42,
	electricity: -35,
	broadband: -28,
	packing: -21,
	insurance: -14,
	mail: -14,
	furnishing: -7,
	prepare: -3,
	handover: 0,
	photos: 0,
	// Skatteverket: at the latest one week after the move.
	registration: 7,
	// The database adds it with the first box in the new home.
	boxes: 30
} as const satisfies Partial<Record<MoveTaskKind, number>>;

/** The usual notice period of a rental without an end date, in months. */
export const DEFAULT_NOTICE_MONTHS = 3;
export const MAX_NOTICE_MONTHS = 12;
export const MAX_MOVE_TITLE = 120;
export const MAX_MOVE_NOTE = 2000;
/** How far from today a move-in date may be. */
const MOVE_IN_DAYS_BACK = 60;
const MOVE_IN_DAYS_AHEAD = 730;
/** How long after the move a plan that was left half ticked still counts. */
export const HALF_TICKED_DAYS = 14;

export function addDays(day: string, days: number): string {
	return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function endOfMonth(day: string): string {
	return addDays(addMonths(`${day.slice(0, 7)}-01`, 1), -1);
}

/**
 * When a lease ends after notice: at the first month-end at least the notice
 * period later. Notice on 21 December with three months ends it on 31 March.
 */
export function leaseEnd(noticeOn: string, months: number): string {
	return endOfMonth(addMonths(noticeOn, months));
}

export type NoticeAdvice = {
	/**
	 * The first and last day to give notice for the lease to end as the new home
	 * begins. When that has passed: today, and the last day with the same end.
	 */
	from: string;
	to: string;
	/** When the lease then ends. */
	ends: string;
	/** Too late for the lease to end as the new home begins: they overlap for `overlap` days. */
	late: boolean;
	overlap: number;
};

/**
 * When to give notice on a home so its lease covers the time until the
 * move-in date and as little as possible after it: the lease should end at
 * the first month-end that leaves no day without a home. Every day of one
 * month gives the same end; earlier ends the lease before the move.
 */
export function noticeAdvice(moveIn: string, months: number, today: string): NoticeAdvice {
	const wanted = endOfMonth(addDays(moveIn, -1));
	const last = endOfMonth(addMonths(`${wanted.slice(0, 7)}-01`, -months));
	const late = last < today;
	const ends = late ? leaseEnd(today, months) : wanted;
	return {
		from: late ? today : `${last.slice(0, 7)}-01`,
		// Notice on any day of a month ends the lease on the same day.
		to: late ? endOfMonth(today) : last,
		ends,
		late,
		overlap: Math.max(0, daysBetween(moveIn, ends) + 1)
	};
}

/**
 * What a notice date someone chose leads to when it is outside the advised
 * days: a lease that ends before the move, or one that runs on after it.
 */
export function noticeDateProblem(
	day: string,
	moveIn: string,
	months: number,
	today: string
): { when: 'before' | 'after'; limit: string; ends: string; overlap: number } | null {
	const { from, to, late } = noticeAdvice(moveIn, months, today);
	const when = day > to ? 'after' : day < from && !late ? 'before' : null;
	if (!when) return null;
	const ends = leaseEnd(day, months);
	return {
		when,
		limit: when === 'after' ? to : from,
		ends,
		overlap: Math.max(0, daysBetween(moveIn, ends) + 1)
	};
}

/**
 * The date a task starts with; null when only the members know it (the
 * contract, their own tasks). A date that has already passed becomes today:
 * it is as urgent, and not yet missed.
 */
export function suggestedDate(
	task: Pick<MoveTaskRow, 'kind' | 'notice_months'>,
	moveIn: string,
	today: string
): string | null {
	const { kind, notice_months: months } = task;
	let day: string | null;
	if (kind === 'notice' || kind === 'cleaning' || kind === 'keys') {
		if (!months) return null;
		const advice = noticeAdvice(moveIn, months, today);
		if (kind === 'notice') day = advice.to;
		// Clean on the day before the lease's last; the keys are due the day
		// after it, by noon unless something else is agreed.
		else day = addDays(advice.ends, kind === 'cleaning' ? -1 : 1);
	} else {
		day = usualDate(kind, moveIn);
	}
	return day !== null && day < today ? today : day;
}

/** The date a task counted from the move-in date has when there is time for it. */
function usualDate(kind: MoveTaskKind, moveIn: string): string | null {
	return kind in DAYS_FROM_MOVE_IN
		? addDays(moveIn, DAYS_FROM_MOVE_IN[kind as keyof typeof DAYS_FROM_MOVE_IN])
		: null;
}

/**
 * A task whose usual date had passed when the plan was made or moved: it got
 * that day's date instead. Nothing is missed until they move in, so the page
 * says "as soon as you can" and does not call it late the next morning.
 */
export function isAsap(
	task: Pick<MoveTaskRow, 'kind' | 'due_on' | 'due_changed'>,
	moveIn: string
): boolean {
	const usual = usualDate(task.kind, moveIn);
	return (
		usual !== null &&
		task.due_on !== null &&
		!task.due_changed &&
		usual < task.due_on &&
		task.due_on < moveIn
	);
}

/** A rented home someone leaves: whose it is (null: both members') and its notice period. */
export type OldHome = { home_of: string | null; notice_months: number };

/**
 * The tasks a new plan starts with. Each rented home has its own notice, cleaning and keys;
 * the furniture plan is only printed for a home that has a floor plan with a scale (`furnishing`).
 */
export function initialTasks(
	{ moveIn, contractOn, homes }: PlanInput,
	today: string,
	{ furnishing = false }: { furnishing?: boolean } = {}
): NewMoveTask[] {
	return MOVE_TASK_KINDS.flatMap((kind): NewMoveTask[] => {
		if (kind === 'custom' || kind === 'boxes' || (kind === 'furnishing' && !furnishing)) return [];
		if (kind === 'contract')
			return [{ kind, due_on: contractOn, assignee_id: null, home_of: null, notice_months: null }];
		const about: OldHome[] | [{ home_of: null; notice_months: null }] =
			kind === 'notice' || kind === 'cleaning' || kind === 'keys'
				? homes
				: [{ home_of: null, notice_months: null }];
		return about.map((home) => ({
			kind,
			...home,
			assignee_id: home.home_of,
			due_on: suggestedDate({ kind, ...home }, moveIn, today)
		}));
	});
}

/**
 * The day to get in touch again that a member starts with after a call: a few
 * days ahead, and before the task's own date when that comes sooner.
 */
export function firstFollowUp(
	task: Pick<MoveTaskRow, 'kind' | 'due_on' | 'due_changed'>,
	moveIn: string,
	today: string
): string {
	const day = addDays(today, FOLLOW_UP_DAYS);
	const { due_on: due } = task;
	if (!due || due <= today || isAsap(task, moveIn)) return day;
	const before = [addDays(due, -1), addDays(today, 1)].sort()[1];
	return before < day ? before : day;
}

type Movable = Pick<
	MoveTaskRow,
	'id' | 'kind' | 'notice_months' | 'home_of' | 'due_on' | 'due_changed' | 'done_at'
>;

/**
 * The new dates when the move-in date changes, for open tasks whose date
 * nobody changed by hand. Once notice is given that lease's end is settled,
 * so its cleaning and keys stay too.
 */
export function rescheduledDates(
	tasks: readonly Movable[],
	moveIn: string,
	today: string
): { id: string; due_on: string }[] {
	return tasks.flatMap((task) => {
		if (task.done_at || task.due_changed) return [];
		const settled =
			(task.kind === 'cleaning' || task.kind === 'keys') &&
			tasks.some(
				(other) =>
					other.kind === 'notice' && other.done_at !== null && other.home_of === task.home_of
			);
		if (settled) return [];
		const due_on = suggestedDate(task, moveIn, today);
		// Still "as soon as you can", from the day it became so.
		if (due_on === today && task.due_on && task.due_on < today && isAsap(task, moveIn)) return [];
		return due_on === null || due_on === task.due_on ? [] : [{ id: task.id, due_on }];
	});
}

/** What a task has to say about when an old home's lease ends. */
export type OverlapTask = Pick<
	MoveTaskRow,
	'kind' | 'notice_months' | 'home_of' | 'due_on' | 'due_changed' | 'done_at'
>;

type LeaseOverlap = { home_of: string | null; days: number | null; ends: string | null };

/**
 * For how long both homes are paid for, per rented home: 0 days when its lease
 * ends before the move. Before notice is given it follows from the date it is
 * planned for; after that, from the day the keys are due, unless that was set by
 * hand: then nobody has said when the lease ends, and both are null.
 */
export function leaseOverlaps(
	tasks: readonly OverlapTask[],
	moveIn: string,
	today: string
): LeaseOverlap[] {
	return tasks.flatMap((task): LeaseOverlap[] => {
		if (task.kind !== 'notice' || !task.notice_months) return [];
		let ends: string;
		if (task.done_at) {
			const keys = tasks.find((t) => t.kind === 'keys' && t.home_of === task.home_of);
			if (!keys?.due_on || keys.due_changed)
				return [{ home_of: task.home_of, days: null, ends: null }];
			ends = addDays(keys.due_on, -1);
		} else if (task.due_changed && task.due_on) {
			ends = leaseEnd(task.due_on < today ? today : task.due_on, task.notice_months);
		} else {
			ends = noticeAdvice(moveIn, task.notice_months, today).ends;
		}
		return [{ home_of: task.home_of, days: Math.max(0, daysBetween(moveIn, ends) + 1), ends }];
	});
}

/** The old homes whose lease runs on after the move, while it still does. */
export function doubleRent(
	tasks: readonly OverlapTask[],
	moveIn: string,
	today: string
): { home_of: string | null; days: number; ends: string }[] {
	return leaseOverlaps(tasks, moveIn, today).flatMap(({ home_of, days, ends }) =>
		days && ends && ends >= today ? [{ home_of, days, ends }] : []
	);
}

/** `waiting` is for someone else's answer after a call, until the day to ask again. */
export type MoveGroup = 'late' | 'week' | 'undated' | 'later' | 'waiting' | 'done';

type Dated = Pick<MoveTaskRow, 'id' | 'kind' | 'due_on' | 'due_changed' | 'done_at'> &
	Partial<Pick<MoveTaskRow, 'at_time'>> &
	Called;

export function groupOf(
	task: Pick<MoveTaskRow, 'kind' | 'due_on' | 'due_changed' | 'done_at'> & Called,
	moveIn: string,
	today: string
): MoveGroup {
	if (task.done_at) return 'done';
	// The member has done their part until that day, whatever the task's own says.
	if (isResting(task, today)) return 'waiting';
	if (isFollowUp(task, today)) return 'week';
	if (!task.due_on) return 'undated';
	// "As soon as you can" is late first when they have moved in without it.
	if (isAsap(task, moveIn)) return moveIn < today ? 'late' : 'week';
	if (task.due_on < today) return 'late';
	return isThisWeek(task.due_on, today) ? 'week' : 'later';
}

/**
 * A day as it is said near today: "onsdag 6 januari" within a week, "20 januari"
 * this year, and with its year otherwise. Today and tomorrow have words of their own.
 */
export function nearDate(day: string, today: string, language: Language): string {
	const away = daysBetween(today, day);
	return new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
		...(away > 1 && away < 7 ? { weekday: 'long' } : {}),
		day: 'numeric',
		month: 'long',
		...(day.slice(0, 4) === today.slice(0, 4) || (away > 1 && away < 7) ? {} : { year: 'numeric' }),
		timeZone: 'UTC'
	}).format(new Date(`${day}T12:00:00Z`));
}

const isThisWeek = (day: string, today: string) => daysBetween(today, day) < 7;

/** The day a task asks for something: the one to follow up on, when it waits for an answer. */
const dayOf = (task: Dated) =>
	(!task.done_at && task.call_result === 'waiting' && task.follow_up_on) || task.due_on;

function byDate(a: Dated, b: Dated): number {
	return (
		(dayOf(a) ?? '').localeCompare(dayOf(b) ?? '') ||
		// What has no time can be done around what has.
		(a.at_time ?? '99').localeCompare(b.at_time ?? '99') ||
		MOVE_TASK_KINDS.indexOf(a.kind) - MOVE_TASK_KINDS.indexOf(b.kind) ||
		a.id.localeCompare(b.id)
	);
}

export type TaskGroup<T> = {
	/** The group, or for later tasks their month ("2027-02"). */
	key: string;
	group: MoveGroup;
	month: string | null;
	tasks: T[];
	/** Where among the tasks the move-in day comes, in the one group it falls in. */
	moveInAt: number | null;
};

/**
 * The checklist as the page shows it: late, the coming week, without a date,
 * then one group per month, what waits for an answer, and done. The move-in day has its place among
 * them until it has passed or all is done. Empty groups are left out.
 */
export function groupTasks<T extends Dated>(
	tasks: readonly T[],
	moveIn: string,
	today: string
): TaskGroup<T>[] {
	const sorted = [...tasks].sort(byDate);
	const inGroup = (group: MoveGroup) =>
		sorted.filter((task) => groupOf(task, moveIn, today) === group);
	const ahead = tasks.some((task) => !task.done_at) && moveIn >= today;
	const inWeek = ahead && isThisWeek(moveIn, today);

	const later = inGroup('later');
	const monthOf = (day: string | null) => (day ?? '').slice(0, 7);
	const months = new Set(later.map((task) => monthOf(task.due_on)));
	if (ahead && !inWeek) months.add(monthOf(moveIn));

	const entry = (group: MoveGroup, list: T[], month: string | null, hasMoveIn: boolean) => {
		// Before that day's own tasks: they are done once you have the keys.
		const at = list.findIndex((task) => (dayOf(task) ?? '') >= moveIn);
		return {
			key: month ?? group,
			group,
			month,
			tasks: list,
			moveInAt: hasMoveIn ? (at === -1 ? list.length : at) : null
		};
	};
	return [
		entry('late', inGroup('late'), null, false),
		entry('week', inGroup('week'), null, inWeek),
		entry('undated', inGroup('undated'), null, false),
		...[...months].sort().map((month) =>
			entry(
				'later',
				later.filter((task) => monthOf(task.due_on) === month),
				month,
				ahead && !inWeek && month === monthOf(moveIn)
			)
		),
		entry('waiting', inGroup('waiting'), null, false),
		entry('done', inGroup('done'), null, false)
	].filter((group) => group.tasks.length > 0 || group.moveInAt !== null);
}

export type PlanState = {
	done: number;
	total: number;
	late: number;
	/**
	 * The open task whose date comes first, before the other member's own when
	 * `me` is given. One without a date only when no dated one is left, except the
	 * deposit: the home depends on it, so it comes right after what is late. A
	 * call to follow up comes before all of it; null while every task left waits
	 * for an answer.
	 */
	next: { id: string; due_on: string | null } | null;
	/** The open tasks by what comes first, `next` before the others. */
	order: string[];
	/** When every open task waits for an answer: the first day to get in touch again. */
	restsUntil: string | null;
	/** Something in it is still ahead: the tab Flytten stays for it. */
	active: boolean;
};

export function planState(
	tasks: readonly (Dated & Pick<MoveTaskRow, 'assignee_id'>)[],
	moveIn: string,
	today: string,
	me: string | null = null
): PlanState {
	const left = tasks.filter((task) => !task.done_at);
	const resting = left.filter((task) => isResting(task, today)).sort(byDate);
	const followUps = left.filter((task) => isFollowUp(task, today)).sort(byDate);
	const open = left.filter((task) => !isResting(task, today));
	const dated = open
		.filter((task) => !isFollowUp(task, today))
		.filter((task): task is (typeof open)[number] & { due_on: string } => task.due_on !== null)
		.sort(byDate);
	const first = (list: typeof open) =>
		list.find((task) => me === null || !task.assignee_id || task.assignee_id === me) ?? list[0];
	const isLate = (task: (typeof open)[number]) => groupOf(task, moveIn, today) === 'late';
	const ranked = [
		...followUps,
		...dated.filter(isLate),
		...open.filter((t) => t.kind === 'contract' && !t.due_on && !isFollowUp(t, today)),
		...dated.filter((task) => !isLate(task))
	];
	const next = first(ranked) ?? first(open);
	const settled = daysBetween(moveIn, today) >= HALF_TICKED_DAYS;
	return {
		done: tasks.length - left.length,
		total: tasks.length,
		late: dated.filter(isLate).length,
		next: next ? { id: next.id, due_on: next.due_on } : null,
		order: [
			...(next ? [next] : []),
			...[...ranked, ...open.filter((task) => !ranked.includes(task))].filter(
				(task) => task !== next
			),
			...resting
		].map((task) => task.id),
		restsUntil: open.length === 0 ? (resting[0]?.follow_up_on ?? null) : null,
		// The old lease can run on for months: a plan stays while something is
		// ahead, but one that was left half ticked does not stay for ever.
		active:
			left.length > 0 &&
			(!settled ||
				left.some((t) => {
					const day = dayOf(t);
					return day !== null && daysBetween(day, today) < HALF_TICKED_DAYS;
				}))
	};
}

const titles: Record<Exclude<MoveTaskKind, 'custom'>, typeof m.move_task_notice> = {
	notice: m.move_task_notice,
	contract: m.move_task_contract,
	sorting: m.move_task_sorting,
	movers: m.move_task_movers,
	electricity: m.move_task_electricity,
	broadband: m.move_task_broadband,
	packing: m.move_task_packing,
	insurance: m.move_task_insurance,
	mail: m.move_task_mail,
	furnishing: m.move_task_furnishing,
	cleaning: m.move_task_cleaning,
	prepare: m.move_task_prepare,
	handover: m.move_task_handover,
	photos: m.move_task_photos,
	registration: m.move_task_registration,
	keys: m.move_task_keys,
	boxes: m.move_task_boxes
};

const mine: Partial<Record<MoveTaskKind, typeof m.move_task_notice_mine>> = {
	notice: m.move_task_notice_mine,
	cleaning: m.move_task_cleaning_mine,
	keys: m.move_task_keys_mine
};
const theirs: Partial<Record<MoveTaskKind, typeof m.move_task_notice_theirs>> = {
	notice: m.move_task_notice_theirs,
	cleaning: m.move_task_cleaning_theirs,
	keys: m.move_task_keys_theirs
};

/** Who reads a title, and the members' names by id: an old home is "yours" or named. */
/**
 * How many open tasks each member has and how many are both's, or null while
 * nobody has one of their own. Counts, never a judgement on who does more.
 */
export function openShares(
	tasks: readonly Pick<MoveTaskRow, 'assignee_id' | 'done_at'>[],
	me: string
): { mine: number; theirs: number; both: number } | null {
	const open = tasks.filter((task) => !task.done_at);
	const both = open.filter((task) => !task.assignee_id).length;
	const mine = open.filter((task) => task.assignee_id === me).length;
	if (both === open.length) return null;
	return { mine, theirs: open.length - both - mine, both };
}

export type Reader = { me: string; names: Readonly<Record<string, string>> };

/** "Sams", "Alex" and "Sam's", "Alex's". Without a name, what stands before the @. */
export function genitive(name: string, language: Language): string {
	const short = name.split('@')[0];
	if (language === 'en') return `${short}'s`;
	return /[sxz]$/i.test(short) ? short : `${short}s`;
}

/**
 * The task's title: the member's own, or its kind's in the reader's language.
 * When the members leave different homes, it says whose.
 */
export function taskTitle(
	task: Pick<MoveTaskRow, 'kind' | 'title' | 'home_of'>,
	language: Language,
	{ me, names }: Reader
): string {
	const { kind, title, home_of } = task;
	if (title) return title;
	if (kind === 'custom') return '';
	const locale = { locale: language };
	if (home_of === me && mine[kind]) return mine[kind]({}, locale);
	const name = home_of && names[home_of];
	if (name && theirs[kind]) return theirs[kind]({ owner: genitive(name, language) }, locale);
	return titles[kind]({}, locale);
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

export type PlanInput = { moveIn: string; contractOn: string | null; homes: OldHome[] };
export type PlanErrors = {
	move_in_on?: 'required' | 'invalid';
	contract_on?: 'invalid';
	/** Members whose "do you rent today?" is not answered, and whose notice period cannot be used. */
	rents?: string[];
	notice?: string[];
};

function parseMoveIn(
	form: FormData,
	today: string
): { day: string } | { error: 'required' | 'invalid' } {
	const day = formText(form, 'move_in_on');
	if (day === '') return { error: 'required' };
	if (!isDay(day)) return { error: 'invalid' };
	const days = daysBetween(today, day);
	return days < -MOVE_IN_DAYS_BACK || days > MOVE_IN_DAYS_AHEAD ? { error: 'invalid' } : { day };
}

/**
 * The form that makes a plan. Each member says whether they rent today and
 * their notice period; two members in the same home answer once, and the
 * home's tasks are then for both.
 */
export function parsePlanForm(
	form: FormData,
	today: string,
	members: readonly string[]
): { ok: true; value: PlanInput } | { ok: false; errors: PlanErrors } {
	const errors: PlanErrors = {};
	const moveIn = parseMoveIn(form, today);
	if ('error' in moveIn) errors.move_in_on = moveIn.error;

	const contractInput = formText(form, 'contract_on');
	if (contractInput !== '' && !isDay(contractInput)) errors.contract_on = 'invalid';

	const shared = members.length > 1 && form.get('same_home') === 'on';
	const homes: OldHome[] = [];
	const unanswered: string[] = [];
	const badNotice: string[] = [];
	for (const id of shared ? members.slice(0, 1) : members) {
		const rents = formText(form, `rents-${id}`);
		if (rents === 'no') continue;
		if (rents !== 'yes') {
			unanswered.push(id);
			continue;
		}
		const input = formText(form, `notice-${id}`);
		const months = /^\d{1,2}$/.test(input) ? Number(input) : 0;
		if (months < 1 || months > MAX_NOTICE_MONTHS) badNotice.push(id);
		else
			homes.push({
				home_of: shared || members.length === 1 ? null : id,
				notice_months: months
			});
	}
	if (unanswered.length > 0) errors.rents = unanswered;
	if (badNotice.length > 0) errors.notice = badNotice;

	if ('error' in moveIn || Object.keys(errors).length > 0) return { ok: false, errors };
	return { ok: true, value: { moveIn: moveIn.day, contractOn: contractInput || null, homes } };
}

/** The form that changes the move-in date. */
export function parseMoveInForm(
	form: FormData,
	today: string
): { ok: true; day: string } | { ok: false; error: 'required' | 'invalid' } {
	const result = parseMoveIn(form, today);
	return 'error' in result ? { ok: false, error: result.error } : { ok: true, day: result.day };
}

export type TaskErrors = {
	title?: 'required' | 'too_long' | 'personnummer';
	due_on?: 'invalid';
	at_time?: 'invalid' | 'no_day';
	assignee?: 'invalid';
	note?: 'too_long' | 'personnummer';
};

/**
 * The form that adds or edits a task. With `current`, a title left as the
 * app's own (which the form sends along as `app_title`) stays the app's, so
 * each member reads it in their language, and a changed date is marked as set
 * by hand.
 */
export function parseTaskForm(
	form: FormData,
	members: readonly string[],
	current: Pick<MoveTaskRow, 'kind' | 'due_on' | 'due_changed'> | null
): { ok: true; value: Required<MoveTaskFields> } | { ok: false; errors: TaskErrors } {
	const errors: TaskErrors = {};
	const kind = current?.kind ?? 'custom';

	const typed = formText(form, 'title');
	const own = kind !== 'custom' && (typed === '' || typed === formText(form, 'app_title'));
	const title = own ? null : typed;
	if (title === '') errors.title = 'required';
	else if (title && title.length > MAX_MOVE_TITLE) errors.title = 'too_long';
	else if (title && hasPersonnummer(title)) errors.title = 'personnummer';

	const dueInput = formText(form, 'due_on');
	if (dueInput !== '' && !isDay(dueInput)) errors.due_on = 'invalid';
	const due_on = dueInput || null;

	const at_time = formText(form, 'at_time').slice(0, 5) || null;
	if (at_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at_time)) errors.at_time = 'invalid';
	else if (at_time && !due_on && !errors.due_on) errors.at_time = 'no_day';

	const assignee = formText(form, 'assignee_id');
	if (assignee !== '' && !members.includes(assignee)) errors.assignee = 'invalid';

	const note = formText(form, 'note');
	if (note.length > MAX_MOVE_NOTE) errors.note = 'too_long';
	else if (hasPersonnummer(note)) errors.note = 'personnummer';

	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return {
		ok: true,
		value: {
			title,
			due_on,
			due_changed: current === null || current.due_changed || current.due_on !== due_on,
			at_time,
			assignee_id: assignee || null,
			note: note || null
		}
	};
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

/** More tasks than this at once become one notification. */
/**
 * What the member changed in a task's form, as it stood when they opened it
 * (`was_…`): the other member may have changed the rest meanwhile.
 */
export function changedFields(form: FormData, value: Required<MoveTaskFields>): MoveTaskFields {
	const changes: MoveTaskFields = { ...value };
	for (const field of ['title', 'due_on', 'at_time', 'assignee_id', 'note'] as const) {
		if (!form.has(`was_${field}`) || formText(form, `was_${field}`) !== formText(form, field))
			continue;
		delete changes[field];
		if (field === 'due_on') delete changes.due_changed;
	}
	return changes;
}

export const MAX_SINGLE_MOVE_REMINDERS = 3;

export function movePlanPath(listingId: string): string {
	return `/listings/${listingId}/move`;
}

type DueTask = PendingMoveReminderRecipient['tasks'][number];

/**
 * The notifications for a member's due tasks, in their language. Several lead
 * times that came at once are one notification; many tasks become a summary.
 */
export function moveReminderNotices(
	tasks: readonly DueTask[],
	language: Language,
	me: string
): Notice[] {
	const locale = { locale: language };
	const titleOf = (task: DueTask) =>
		taskTitle(task, language, {
			me,
			names: task.home_of && task.home_name ? { [task.home_of]: task.home_name } : {}
		});
	if (tasks.length > MAX_SINGLE_MOVE_REMINDERS) {
		const first = tasks[0];
		return [
			{
				title: m.move_reminder_summary_title({ count: tasks.length }, locale),
				body: m.move_reminder_summary_body(
					{ task: titleOf(first), date: formatQueueDate(first.due_on, language) },
					locale
				),
				url: movePlanPath(first.listing_id),
				tag: 'move-plan',
				kind: 'move',
				listingId: null
			}
		];
	}
	return tasks.map((task) => {
		const date = formatQueueDate(task.due_on, language);
		return {
			title: titleOf(task),
			body: task.follow_up
				? task.contact
					? m.move_reminder_follow_up({ contact: task.contact }, locale)
					: m.move_reminder_follow_up_any({}, locale)
				: task.kind === 'boxes'
					? task.boxes_left === 1
						? m.move_reminder_boxes_body_one({}, locale)
						: m.move_reminder_boxes_body({ count: task.boxes_left ?? 0 }, locale)
					: task.kind === 'notice'
						? m.move_reminder_notice_body({ date }, locale)
						: m.move_reminder_body({ date }, locale),
			url: movePlanPath(task.listing_id) + (task.kind === 'boxes' ? '/boxes?unpack' : ''),
			tag: `move-${task.id}`,
			kind: 'move',
			listingId: null
		};
	});
}
