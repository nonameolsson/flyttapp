import type { SupabaseClient } from '@supabase/supabase-js';
import { currentStatus } from '#lib/listings/status.ts';
import { isAsap, planState, taskTitle, type Reader } from '#lib/move-plan.ts';
import type {
	Database,
	Language,
	ListingStatusName,
	ListingType,
	MoveTaskRow
} from '#lib/supabase/database.types.ts';

/**
 * The moving plan at the top of the feed (spec 7.19): how far it has come and
 * what is next, the question after the move, or the offer to make one.
 */

/** How long after signing the feed offers to make a plan. */
const OFFER_DAYS = 14;

type Home = { id: string; title: string | null; address: string | null; type: ListingType };

export type MoveSlipData =
	| {
			kind: 'plan';
			listing: Home;
			done: number;
			total: number;
			late: number;
			next: {
				title: string;
				due_on: string;
				/** Its usual date had passed already: "as soon as you can". */
				asap: boolean;
				/** "you", the other member's name, or null when it is for both. */
				who: { you: true } | { you: false; name: string } | null;
			} | null;
			/** The move is over and this member has not said whether the search is. */
			askSearch: boolean;
	  }
	| { kind: 'offer'; listing: Home };

type History = { status: ListingStatusName; changed_at: string }[];

type SlipTask = Pick<
	MoveTaskRow,
	'id' | 'kind' | 'title' | 'due_on' | 'due_changed' | 'assignee_id' | 'home_of' | 'done_at'
>;

/** The columns `planSlip()` reads. */
export const SLIP_TASK_COLUMNS =
	'id, kind, title, due_on, due_changed, assignee_id, home_of, done_at';

export type FeedPlan = {
	id: string;
	move_in_on: string;
	created_at: string;
	listing: (Home & { listing_status: History }) | null;
	move_task: SlipTask[];
};

/** The household's plans, and the members' names for the tasks that are one member's. */
export type FeedPlans = { plans: FeedPlan[]; names: Reader['names'] };

/** The household's plans, newest first. The feed works without them, so a failure is only logged. */
export async function loadFeedPlans(supabase: SupabaseClient<Database>): Promise<FeedPlans | null> {
	const { data, error } = await supabase
		.from('move_plan')
		.select(
			`id, move_in_on, created_at,
			listing (id, title, address, type, listing_status (status, changed_at)),
			move_task (${SLIP_TASK_COLUMNS})`
		)
		.order('created_at', { ascending: false });
	if (error) {
		console.error('Loading moving plans failed', error.message);
		return null;
	}
	if (data.length === 0) return { plans: [], names: {} };
	const members = await supabase.from('profile').select('id, display_name, email');
	return { plans: data, names: namesOf(members.data ?? []) };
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
): Omit<PlanSlip, 'askSearch'> {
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
						title: taskTitle(task, language, reader),
						due_on: state.next.due_on,
						asap: isAsap(task, plan.move_in_on),
						who: doer === reader.me ? { you: true } : name ? { you: false, name } : null
					}
				: null
	};
}

/** What the feed says about moving, if anything: about the latest plan whose home is still signed. */
export function moveSlip(
	loaded: FeedPlans | null,
	listings: readonly (Home & { listing_status: History })[],
	context: { today: string; now: Date; askedPlanId: string | null; language: Language; me: string }
): MoveSlipData | null {
	if (!loaded) return null;
	const { plans, names } = loaded;
	const { today, now, askedPlanId, language, me } = context;
	// A newly signed home without a plan comes first: it is the next move.
	const planned = new Set(plans.map((plan) => plan.listing?.id));
	const offered = listings.find((listing) => {
		const status = currentStatus(listing.listing_status);
		return (
			status?.status === 'signed' &&
			!planned.has(listing.id) &&
			now.getTime() - Date.parse(status.changed_at) < OFFER_DAYS * 86_400_000
		);
	});
	if (offered) return { kind: 'offer', listing: homeOf(offered) };

	const plan = plans.find(
		({ listing }) => listing && currentStatus(listing.listing_status)?.status === 'signed'
	);
	if (!plan?.listing) return null;
	const state = planState(plan.move_task, plan.move_in_on, today);
	const askSearch = state.over && plan.id === plans[0].id && askedPlanId !== plan.id;
	if (!askSearch && !state.active) return null;
	return { ...planSlip(plan, plan.listing, { today, language, reader: { me, names } }), askSearch };
}
