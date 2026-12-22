import type { SupabaseClient } from '@supabase/supabase-js';
import { currentStatus } from '#lib/listings/status.ts';
import { planState, taskTitle } from '#lib/move-plan.ts';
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
			next: { title: string; due_on: string } | null;
			/** The move is over and this member has not said whether the search is. */
			askSearch: boolean;
	  }
	| { kind: 'offer'; listing: Home };

type History = { status: ListingStatusName; changed_at: string }[];

export type FeedPlan = {
	id: string;
	move_in_on: string;
	created_at: string;
	listing: (Home & { listing_status: History }) | null;
	move_task: Pick<MoveTaskRow, 'id' | 'kind' | 'title' | 'due_on' | 'done_at'>[];
};

/** The household's plans, newest first. The feed works without them, so a failure is only logged. */
export async function loadFeedPlans(
	supabase: SupabaseClient<Database>
): Promise<FeedPlan[] | null> {
	const { data, error } = await supabase
		.from('move_plan')
		.select(
			`id, move_in_on, created_at,
			listing (id, title, address, type, listing_status (status, changed_at)),
			move_task (id, kind, title, due_on, done_at)`
		)
		.order('created_at', { ascending: false });
	if (error) console.error('Loading moving plans failed', error.message);
	return data;
}

const homeOf = ({ id, title, address, type }: Home): Home => ({ id, title, address, type });

/** What the feed says about moving, if anything: about the latest plan whose home is still signed. */
export function moveSlip(
	plans: readonly FeedPlan[] | null,
	listings: readonly (Home & { listing_status: History })[],
	context: { today: string; now: Date; askedPlanId: string | null; language: Language }
): MoveSlipData | null {
	if (!plans) return null;
	const { today, now, askedPlanId, language } = context;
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
	const next = state.next && plan.move_task.find((task) => task.id === state.next?.id);
	return {
		kind: 'plan',
		listing: homeOf(plan.listing),
		done: state.done,
		total: state.total,
		late: state.late,
		next:
			next && state.next ? { title: taskTitle(next, language), due_on: state.next.due_on } : null,
		askSearch
	};
}
