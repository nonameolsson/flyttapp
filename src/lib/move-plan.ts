import type { Notice } from '#lib/alerts.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { formText } from '#lib/form.ts';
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
	'movers',
	'electricity',
	'broadband',
	'insurance',
	'mail',
	'cleaning',
	'photos',
	'registration',
	'keys',
	'custom'
] as const satisfies readonly MoveTaskKind[];

/**
 * Days from the move-in date. Starting points, not rules. Electricity has a
 * week more than the other contracts: the grid company usually wants a
 * month's notice for the old home.
 */
const DAYS_FROM_MOVE_IN = {
	movers: -42,
	electricity: -35,
	broadband: -28,
	insurance: -14,
	mail: -14,
	photos: 0,
	// Skatteverket: at the latest one week after the move.
	registration: 7
} as const satisfies Partial<Record<MoveTaskKind, number>>;

/** The usual notice period of a rental without an end date, in months. */
export const DEFAULT_NOTICE_MONTHS = 3;
export const MAX_NOTICE_MONTHS = 12;
export const MAX_MOVE_TITLE = 120;
export const MAX_MOVE_NOTE = 500;
/** How far from today a move-in date may be. */
const MOVE_IN_DAYS_BACK = 60;
const MOVE_IN_DAYS_AHEAD = 730;
/** How long after the move the household is asked whether the search is over. */
export const SEARCH_QUESTION_DAYS = 14;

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
	let day: string | null = null;
	if (kind === 'notice' || kind === 'cleaning' || kind === 'keys') {
		if (!months) return null;
		const advice = noticeAdvice(moveIn, months, today);
		if (kind === 'notice') day = advice.to;
		// Clean on the day before the lease's last; the keys are due the day
		// after it, by noon unless something else is agreed.
		else day = addDays(advice.ends, kind === 'cleaning' ? -1 : 1);
	} else if (kind !== 'contract' && kind !== 'custom') {
		day = addDays(moveIn, DAYS_FROM_MOVE_IN[kind]);
	}
	return day !== null && day < today ? today : day;
}

/** A rented home someone leaves: whose it is (null: both members') and its notice period. */
export type OldHome = { assignee_id: string | null; notice_months: number };

/** The tasks a new plan starts with. Each rented home has its own notice, cleaning and keys. */
export function initialTasks(
	{ moveIn, contractOn, homes }: PlanInput,
	today: string
): NewMoveTask[] {
	return MOVE_TASK_KINDS.flatMap((kind): NewMoveTask[] => {
		if (kind === 'custom') return [];
		if (kind === 'contract')
			return [{ kind, due_on: contractOn, assignee_id: null, notice_months: null }];
		const about: OldHome[] | [{ assignee_id: null; notice_months: null }] =
			kind === 'notice' || kind === 'cleaning' || kind === 'keys'
				? homes
				: [{ assignee_id: null, notice_months: null }];
		return about.map((home) => ({
			kind,
			...home,
			due_on: suggestedDate({ kind, ...home }, moveIn, today)
		}));
	});
}

type Movable = Pick<
	MoveTaskRow,
	'id' | 'kind' | 'notice_months' | 'assignee_id' | 'due_on' | 'due_changed' | 'done_at'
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
					other.kind === 'notice' &&
					other.done_at !== null &&
					other.assignee_id === task.assignee_id &&
					other.notice_months === task.notice_months
			);
		if (settled) return [];
		const due_on = suggestedDate(task, moveIn, today);
		return due_on === null || due_on === task.due_on ? [] : [{ id: task.id, due_on }];
	});
}

export const MOVE_GROUPS = ['late', 'undated', 'week', 'later', 'done'] as const;
export type MoveGroup = (typeof MOVE_GROUPS)[number];

type Dated = Pick<MoveTaskRow, 'id' | 'kind' | 'due_on' | 'done_at'>;

export function groupOf(task: Pick<MoveTaskRow, 'due_on' | 'done_at'>, today: string): MoveGroup {
	if (task.done_at) return 'done';
	if (!task.due_on) return 'undated';
	if (task.due_on < today) return 'late';
	return daysBetween(today, task.due_on) < 7 ? 'week' : 'later';
}

function byDate(a: Dated, b: Dated): number {
	return (
		(a.due_on ?? '').localeCompare(b.due_on ?? '') ||
		MOVE_TASK_KINDS.indexOf(a.kind) - MOVE_TASK_KINDS.indexOf(b.kind) ||
		a.id.localeCompare(b.id)
	);
}

/** The checklist by date: late, without a date, the coming week, later and done; empty groups left out. */
export function groupTasks<T extends Dated>(
	tasks: readonly T[],
	today: string
): { group: MoveGroup; tasks: T[] }[] {
	return MOVE_GROUPS.map((group) => ({
		group,
		tasks: tasks.filter((task) => groupOf(task, today) === group).sort(byDate)
	})).filter((entry) => entry.tasks.length > 0);
}

export type PlanState = {
	done: number;
	total: number;
	late: number;
	/** The open task whose date comes first. */
	next: { id: string; due_on: string } | null;
	/** Everything is done, or two weeks have passed since the move. */
	over: boolean;
	/** Still worth a place at the top of the feed when the question is answered. */
	active: boolean;
};

export function planState(tasks: readonly Dated[], moveIn: string, today: string): PlanState {
	const open = tasks.filter((task) => !task.done_at);
	const dated = open
		.filter((task): task is Dated & { due_on: string } => task.due_on !== null)
		.sort(byDate);
	const settled = daysBetween(moveIn, today) >= SEARCH_QUESTION_DAYS;
	return {
		done: tasks.length - open.length,
		total: tasks.length,
		late: dated.filter((task) => task.due_on < today).length,
		next: dated[0] ? { id: dated[0].id, due_on: dated[0].due_on } : null,
		over: (tasks.length > 0 && open.length === 0) || settled,
		// The old lease can run on for months: a plan stays while something is
		// ahead, but one that was left half ticked does not stay for ever.
		active:
			open.length > 0 &&
			(!settled || dated.some((t) => daysBetween(t.due_on, today) < SEARCH_QUESTION_DAYS))
	};
}

const titles: Record<Exclude<MoveTaskKind, 'custom'>, typeof m.move_task_notice> = {
	notice: m.move_task_notice,
	contract: m.move_task_contract,
	movers: m.move_task_movers,
	electricity: m.move_task_electricity,
	broadband: m.move_task_broadband,
	insurance: m.move_task_insurance,
	mail: m.move_task_mail,
	cleaning: m.move_task_cleaning,
	photos: m.move_task_photos,
	registration: m.move_task_registration,
	keys: m.move_task_keys
};

/** The task's title: the member's own, or its kind's in the reader's language. */
export function taskTitle(task: Pick<MoveTaskRow, 'kind' | 'title'>, language: Language): string {
	if (task.title) return task.title;
	return task.kind === 'custom' ? '' : titles[task.kind]({}, { locale: language });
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
				assignee_id: shared || members.length === 1 ? null : id,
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
	assignee?: 'invalid';
	note?: 'too_long' | 'personnummer';
};

/**
 * The form that adds or edits a task. With `current`, a title left as the
 * app's own stays the app's (so each member reads it in their language), and
 * a changed date is marked as set by hand.
 */
export function parseTaskForm(
	form: FormData,
	members: readonly string[],
	current: Pick<MoveTaskRow, 'kind' | 'due_on' | 'due_changed'> | null
): { ok: true; value: Required<MoveTaskFields> } | { ok: false; errors: TaskErrors } {
	const errors: TaskErrors = {};
	const kind = current?.kind ?? 'custom';

	const typed = formText(form, 'title');
	const own =
		kind !== 'custom' &&
		(typed === '' ||
			(['sv', 'en'] as const).some((l) => taskTitle({ kind, title: null }, l) === typed));
	const title = own ? null : typed;
	if (title === '') errors.title = 'required';
	else if (title && title.length > MAX_MOVE_TITLE) errors.title = 'too_long';
	else if (title && hasPersonnummer(title)) errors.title = 'personnummer';

	const dueInput = formText(form, 'due_on');
	if (dueInput !== '' && !isDay(dueInput)) errors.due_on = 'invalid';
	const due_on = dueInput || null;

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
			assignee_id: assignee || null,
			note: note || null
		}
	};
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

/** More tasks than this at once become one notification. */
export const MAX_SINGLE_MOVE_REMINDERS = 3;

export function movePlanPath(listingId: string): string {
	return `/listings/${listingId}/move`;
}

type DueTask = PendingMoveReminderRecipient['tasks'][number];

/**
 * The notifications for a member's due tasks, in their language. Several lead
 * times that came at once are one notification; many tasks become a summary.
 */
export function moveReminderNotices(tasks: readonly DueTask[], language: Language): Notice[] {
	const locale = { locale: language };
	if (tasks.length > MAX_SINGLE_MOVE_REMINDERS) {
		const first = tasks[0];
		return [
			{
				title: m.move_reminder_summary_title({ count: tasks.length }, locale),
				body: m.move_reminder_summary_body(
					{ task: taskTitle(first, language), date: formatQueueDate(first.due_on, language) },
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
			title: taskTitle(task, language),
			body:
				task.kind === 'notice'
					? m.move_reminder_notice_body({ date }, locale)
					: m.move_reminder_body({ date }, locale),
			url: movePlanPath(task.listing_id),
			tag: `move-${task.id}`,
			kind: 'move',
			listingId: null
		};
	});
}
