import type { SupabaseClient } from '@supabase/supabase-js';
import { currentStatus } from '#lib/listings/status.ts';
import { groupOf, isAsap, planState, taskTitle, type Reader } from '#lib/move-plan.ts';
import { daysBetween, todayIn } from '#lib/queues.ts';
import type {
	Database,
	Language,
	ListingStatusName,
	ListingType,
	MoveTaskKind,
	MoveTaskRow
} from '#lib/supabase/database.types.ts';

/**
 * The move that Flytten is about (spec 7.19): which home it is, how far its
 * plan has come and what is next.
 */

/**
 * How long the tab stays after the move. Keys, deposit and the last boxes take
 * their time; after that the plan is found from the home's own page.
 */
export const TAB_DAYS_AFTER = 90;

type Home = { id: string; title: string | null; address: string | null; type: ListingType };

export type NextTask = {
	id: string;
	kind: MoveTaskKind;
	title: string;
	/** Null for one without a date. */
	due_on: string | null;
	late: boolean;
	/** Its usual date had passed already: "as soon as you can". */
	asap: boolean;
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
	  }
	| { kind: 'offer'; listing: Home };

type SlipTask = Pick<
	MoveTaskRow,
	'id' | 'kind' | 'title' | 'due_on' | 'due_changed' | 'assignee_id' | 'home_of' | 'done_at'
>;

/** The columns `planSlip()` reads. */
export const SLIP_TASK_COLUMNS =
	'id, kind, title, due_on, due_changed, assignee_id, home_of, done_at';

/** A home the household has signed for, and its plan if one is made. */
export type SignedHome = Home & {
	available_from: string | null;
	/** The day the contract was signed. */
	signed_on: string;
	plan: { id: string; move_in_on: string; created_at: string; tasks: SlipTask[] } | null;
};

/**
 * The move there is a tab for: a home signed after the latest plan was made,
 * since that is the next move, else the home of the latest plan. None once the
 * move is well over.
 */
export function currentMove(homes: readonly SignedHome[], today: string): SignedHome | null {
	const underWay = homes.filter(({ plan, available_from, signed_on }) => {
		// Without a plan the ad's own date is the best guess at when they move.
		const from = plan
			? plan.move_in_on
			: available_from && available_from > signed_on
				? available_from
				: signed_on;
		return (
			daysBetween(from, today) <= TAB_DAYS_AFTER ||
			(plan !== null && planState(plan.tasks, plan.move_in_on, today).active)
		);
	});
	const since = (home: SignedHome) => home.plan?.created_at.slice(0, 10) ?? home.signed_on;
	return (
		underWay.sort(
			(a, b) =>
				since(b).localeCompare(since(a)) || Number(a.plan !== null) - Number(b.plan !== null)
		)[0] ?? null
	);
}

/** What every page needs to know of it: the home, and how much the member has to do today and is late with. */
export type MoveTab = { id: string; due: number; late: number };

export function moveTab(move: SignedHome | null, me: string, today: string): MoveTab | null {
	if (!move) return null;
	const { plan } = move;
	const mine = (plan?.tasks ?? []).filter(
		(task) => !task.done_at && (!task.assignee_id || task.assignee_id === me)
	);
	const late = mine.filter((task) => plan && groupOf(task, plan.move_in_on, today) === 'late');
	return {
		id: move.id,
		due: mine.filter((task) => task.due_on === today && !late.includes(task)).length,
		late: late.length
	};
}

type LoadedMove = { move: SignedHome | null; today: string };

/** The layout and the page ask at the same time: one answer per request, which has its own client. */
const asked = new WeakMap<SupabaseClient<Database>, Promise<LoadedMove | undefined>>();

/** The move Flytten is about, or null; undefined when it could not be read. */
export function loadCurrentMove(
	supabase: SupabaseClient<Database>,
	userId: string
): Promise<LoadedMove | undefined> {
	const answer = asked.get(supabase) ?? readCurrentMove(supabase, userId);
	asked.set(supabase, answer);
	return answer;
}

async function readCurrentMove(
	supabase: SupabaseClient<Database>,
	userId: string
): Promise<LoadedMove | undefined> {
	// Most households have signed nothing: then this is all that is asked.
	const [signed, preferences] = await Promise.all([
		supabase.from('listing_status').select('listing_id').eq('status', 'signed'),
		supabase.from('user_preferences').select('time_zone').eq('user_id', userId).maybeSingle()
	]);
	if (signed.error) {
		console.error('Loading signed homes failed', signed.error.message);
		return undefined;
	}
	const today = todayIn(preferences.data?.time_zone ?? 'Europe/Stockholm');
	const ids = [...new Set(signed.data.map((row) => row.listing_id))];
	if (ids.length === 0) return { move: null, today };
	const { data, error } = await supabase
		.from('listing')
		.select(
			`id, title, address, type, available_from,
			listing_status (status, changed_at),
			listing_hidden (hidden_at),
			move_plan (id, move_in_on, created_at, move_task (${SLIP_TASK_COLUMNS}))`
		)
		.in('id', ids)
		.is('removed_by_admin_at', null);
	if (error) {
		console.error('Loading the move failed', error.message);
		return undefined;
	}
	const homes = data.flatMap((row): SignedHome[] => {
		const status = currentStatus<{ status: ListingStatusName; changed_at: string }>(
			row.listing_status
		);
		if (status?.status !== 'signed' || row.listing_hidden) return [];
		return [
			{
				...homeOf(row),
				available_from: row.available_from,
				signed_on: status.changed_at.slice(0, 10),
				plan: row.move_plan && {
					id: row.move_plan.id,
					move_in_on: row.move_plan.move_in_on,
					created_at: row.move_plan.created_at,
					tasks: row.move_plan.move_task
				}
			}
		];
	});
	return { move: currentMove(homes, today), today };
}

/** For the tabs on every page; undefined when it could not be read. */
export async function loadMoveTab(
	supabase: SupabaseClient<Database>,
	userId: string
): Promise<MoveTab | null | undefined> {
	const loaded = await loadCurrentMove(supabase, userId);
	return loaded && moveTab(loaded.move, userId, loaded.today);
}

/** The members' names by id, as `taskTitle()` takes them. */
export function namesOf(
	members: readonly { id: string; display_name: string | null; email: string }[]
): Reader['names'] {
	return Object.fromEntries(members.map((p) => [p.id, p.display_name || p.email]));
}

const homeOf = ({ id, title, address, type }: Home): Home => ({ id, title, address, type });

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
		listing: homeOf(listing),
		done: state.done,
		total: state.total,
		late: state.late,
		next:
			task && state.next
				? {
						id: task.id,
						kind: task.kind,
						title: taskTitle(task, language, reader),
						due_on: state.next.due_on,
						late: groupOf(task, plan.move_in_on, today) === 'late',
						asap: isAsap(task, plan.move_in_on),
						who: doer === reader.me ? { you: true } : name ? { you: false, name } : null
					}
				: null
	};
}
