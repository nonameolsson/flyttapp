import { Optimistic } from '#lib/optimistic/optimistic.svelte.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

/**
 * A listing's status and whether it is hidden, as they change at a tap (spec
 * 7.3), before the server has answered. One set of changes for the feed, the
 * map and the listing's page: a listing saved on the feed is saved when its
 * page opens, also while the save is on its way.
 */

type StatusRow = {
	id: string;
	status: ListingStatusName;
	viewing_at: string | null;
	changed_by: string | null;
	changed_at: string;
};

export type ListingState = {
	status: StatusRow | null;
	/** Newest first; the feed does not load it and passes none. */
	history: readonly StatusRow[];
	hidden: { hidden_by: string | null; hidden_at: string } | null;
};

export const listingChanges = new Optimistic<ListingState>();

/** A listing's last application day (YYYY-MM-DD), by listing id. */
export const lastDayChanges = new Optimistic<string | null>();

/** A home's position, as a member removes a wrong looked-up one or takes it back (spec 7.8). */
export type ListingPosition = {
	lat: number | null;
	lng: number | null;
	position_looked_up: boolean;
	position_rejected_at: string | null;
};

export const positionChanges = new Optimistic<ListingPosition>();

/** One status change: its row until the server's is loaded, and what an undo goes back to. */
export type StatusStep = {
	row: StatusRow;
	/** The row's id in the database, once it is saved. */
	savedId: string | null;
};

let count = 0;

export function statusStep(
	change: { status: ListingStatusName; viewing_at: string | null },
	by: string | null
): StatusStep {
	return {
		row: {
			id: `unsaved-${++count}`,
			...change,
			changed_by: by,
			changed_at: new Date().toISOString()
		},
		savedId: null
	};
}

const isStep = (row: StatusRow, step: StatusStep) =>
	row.id === step.row.id || (step.savedId !== null && row.id === step.savedId);

export function setStatus(step: StatusStep): (state: ListingState) => ListingState {
	return (state) =>
		// Already loaded with the server's row, by another reload than this change's own.
		state.history.some((row) => isStep(row, step))
			? state
			: { ...state, status: step.row, history: [step.row, ...state.history] };
}

/** Takes a status change out of the history again; `before` is the status it replaced. */
export function undoStatus(
	step: StatusStep,
	before: StatusRow | null
): (state: ListingState) => ListingState {
	return (state) => ({
		...state,
		status: before,
		history: state.history.filter((row) => !isStep(row, step))
	});
}

export function setHidden(
	hidden: boolean,
	by: string | null = null
): (state: ListingState) => ListingState {
	return (state) => {
		if (hidden === (state.hidden !== null)) return state;
		return {
			...state,
			hidden: hidden ? { hidden_by: by, hidden_at: new Date().toISOString() } : null
		};
	};
}

type FeedState = {
	id: string;
	status: ListingStatusName;
	viewingAt: string | null;
	notInterested: boolean;
};

/** A feed listing with its unsaved changes; the same object when it has none. */
export function withChanges<T extends FeedState>(listing: T): T {
	if (!listingChanges.has(listing.id)) return listing;
	const { status, hidden } = listingChanges.over(listing.id, {
		status: {
			id: '',
			status: listing.status,
			viewing_at: listing.viewingAt,
			changed_by: null,
			changed_at: ''
		},
		history: [],
		hidden: listing.notInterested ? { hidden_by: null, hidden_at: '' } : null
	});
	return {
		...listing,
		status: status?.status ?? 'new',
		viewingAt: status?.viewing_at ?? null,
		notInterested: hidden !== null
	};
}
