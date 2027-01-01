import { isFollowUp, type Called } from '#lib/move-calls.ts';
import { groupOf, isAsap, planState, taskTitle, type Reader } from '#lib/move-plan.ts';
import type {
	Language,
	ListingType,
	MoveTaskKind,
	MoveTaskRow
} from '#lib/supabase/database.types.ts';

/**
 * How far a moving plan has come and what is next (spec 7.19), for Flytten and
 * the home's own page. Pure, so Flytten works it out again at a tap.
 */

export type Home = { id: string; title: string | null; address: string | null; type: ListingType };

export type NextTask = {
	id: string;
	kind: MoveTaskKind;
	title: string;
	/** Null for one without a date. */
	due_on: string | null;
	late: boolean;
	/** Its usual date had passed already: "as soon as you can". */
	asap: boolean;
	/** It waited for an answer, and the day to get in touch again has come. */
	follow_up: boolean;
	/** "you", the other member's name, or null when it is for both. */
	who: { you: true } | { you: false; name: string } | null;
};

/** The plan on the home's own page, or the offer to make one. */
export type MoveSlipData =
	| {
			kind: 'plan';
			listing: Home;
			done: number;
			total: number;
			late: number;
			next: NextTask | null;
			/** Nothing is next: all that is left waits for an answer until this day. */
			restsUntil: string | null;
	  }
	| { kind: 'offer'; listing: Home };

export type SlipTask = Pick<
	MoveTaskRow,
	'id' | 'kind' | 'title' | 'due_on' | 'due_changed' | 'assignee_id' | 'home_of' | 'done_at'
> &
	Called;

/** The columns `planSlip()` reads. */
export const SLIP_TASK_COLUMNS =
	'id, kind, title, due_on, due_changed, assignee_id, home_of, done_at, call_result, follow_up_on';

/** The members' names by id, as `taskTitle()` takes them. */
export function namesOf(
	members: readonly { id: string; display_name: string | null; email: string }[]
): Reader['names'] {
	return Object.fromEntries(members.map((p) => [p.id, p.display_name || p.email]));
}

type PlanSlip = Extract<MoveSlipData, { kind: 'plan' }>;

/** How far a plan has come, and what is next: the reader's own and shared tasks first. */
export function planSlip(
	plan: { move_in_on: string; move_task: readonly SlipTask[] },
	listing: Home,
	{ today, reader, language }: { today: string; reader: Reader; language: Language }
): PlanSlip {
	const state = planState(plan.move_task, plan.move_in_on, today, reader.me);
	const task = plan.move_task.find(({ id }) => id === state.next?.id);
	const doer = task?.assignee_id ?? null;
	const name = doer && reader.names[doer];
	return {
		kind: 'plan',
		listing: { id: listing.id, title: listing.title, address: listing.address, type: listing.type },
		done: state.done,
		total: state.total,
		late: state.late,
		restsUntil: state.restsUntil,
		next:
			task && state.next
				? {
						id: task.id,
						kind: task.kind,
						title: taskTitle(task, language, reader),
						due_on: state.next.due_on,
						late: groupOf(task, plan.move_in_on, today) === 'late',
						asap: isAsap(task, plan.move_in_on),
						follow_up: isFollowUp(task, today),
						who: doer === reader.me ? { you: true } : name ? { you: false, name } : null
					}
				: null
	};
}
