import type { SubmitFunction } from '$app/forms';
import { m } from '#lib/paraglide/messages.js';
import { Optimistic, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
import type { StatusInput } from '#lib/listings/status.ts';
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
	answer_by: string | null;
	changed_by: string | null;
	changed_at: string;
	/** Whose queue place an application used (spec 7.14). */
	queue_place_of?: string | null;
	queue_place_both?: boolean;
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

/** When the household last said that they keep waiting for an answer, by listing id (spec 7.7). */
export const waitChanges = new Optimistic<string | null>();

/** "We keep waiting": the question goes away at the tap. */
export function submitWait(
	home: { id: string; name: string },
	hooks: { onstart?: () => void; onfailed?: () => void } = {}
): SubmitFunction {
	return (input) => {
		if (sameTap()) return input.cancel();
		const at = new Date().toISOString();
		const failed = m.save_failed_for({ name: home.name });
		return waitChanges.submit({
			key: home.id,
			change: () => () => at,
			...hooks,
			failed: () => failed,
			retry: true
		})(input);
	};
}

/** The slip's undo of "we keep waiting": `before` is what stood there, and is sent as a field. */
export function undoWait(
	home: { id: string; before: string | null },
	onstart: () => void
): SubmitFunction {
	return waitChanges.submit({
		key: home.id,
		change: () => () => home.before,
		onstart,
		failed: () => m.feed_undo_failed()
	});
}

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

export function statusStep(change: StatusInput, by: string | null): StatusStep {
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

/** Which queue place an application used: a member's, both, or not said. */
export type QueuePlaceUsed = { queue_place_of: string | null; queue_place_both: boolean };

/** Corrects whose queue place the application `id` used (spec 7.14). */
export function setQueuePlace(
	id: string,
	used: QueuePlaceUsed
): (state: ListingState) => ListingState {
	const fix = (row: StatusRow) => (row.id === id ? { ...row, ...used } : row);
	return (state) => ({
		...state,
		status: state.status && fix(state.status),
		history: state.history.map(fix)
	});
}

/** A status changed from a key tag, for the slip that offers to undo it. */
export type StatusTold = {
	id: string;
	name: string;
	step: StatusStep;
	/** The status it replaced, which an undo shows again. */
	before: StatusRow;
};

/** What a key tag knows of the listing whose status it changes. */
export type TagHome = {
	id: string;
	name: string;
	status: ListingStatusName;
	viewingAt: string | null;
	answerBy: string | null;
};

/**
 * Saves a status from a key tag. The answer brings the change's id, which the
 * slip's undo needs (`undoTold()`).
 */
export function changeStatus(
	home: TagHome,
	read: (form: FormData) => StatusInput | null,
	hooks: {
		onstart?: () => void;
		/** Runs at the tap, with what an undo needs. */
		onchanged?: (told: StatusTold) => void;
		onfailed?: () => void;
	} = {}
): SubmitFunction {
	return (input) => {
		const change = read(input.formData);
		const step = change && statusStep(change, null);
		const failed = m.save_failed_for({ name: home.name });
		return listingChanges.submit({
			key: home.id,
			change: () => step && setStatus(step),
			onstart: () => {
				hooks.onstart?.();
				if (step)
					hooks.onchanged?.({
						id: home.id,
						name: home.name,
						step,
						before: {
							...statusStep(
								{ status: home.status, viewing_at: home.viewingAt, answer_by: home.answerBy },
								null
							).row
						}
					});
			},
			onsaved: (saved) => {
				if (step) step.savedId = (saved?.undo as { id: string } | undefined)?.id ?? null;
			},
			onfailed: hooks.onfailed,
			failed: () => failed
		})(input);
	};
}

/** The slip's undo of a status changed from a key tag. */
export function undoTold({ id, step, before }: StatusTold, onstart: () => void): SubmitFunction {
	return listingChanges.submit({
		key: id,
		change: () => undoStatus(step, before),
		onstart,
		before: (formData) => {
			// Its save has been answered by now; when it failed there is nothing to undo.
			if (!step.savedId) return false;
			formData.set('id', step.savedId);
		},
		failed: () => m.feed_undo_failed()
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
	answerBy: string | null;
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
			answer_by: listing.answerBy,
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
		answerBy: status?.answer_by ?? null,
		notInterested: hidden !== null
	};
}
