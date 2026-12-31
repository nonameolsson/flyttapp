import type { SupabaseClient } from '@supabase/supabase-js';
import { tool, type ToolApprovalStatus, type ToolSet } from 'ai';
import {
	addNoteInput,
	changeOf,
	MAX_NOTE_CHARS,
	setStatusInput,
	setViewingInput,
	viewingInstant,
	type ActionOutcome,
	type ActionPreview,
	type AddNoteInput,
	type ChangeRequest,
	type SetStatusInput,
	type SetViewingInput
} from '#lib/listings/ask-actions.ts';
import { isListingId, type AskListing } from '#lib/listings/ask.ts';
import { currentStatus, type StatusPick } from '#lib/listings/status.ts';
import { saveNote, saveStatus } from '#lib/server/listing-changes.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The changes the chat can suggest (issue #157, spec 7.17): a status, a
 * viewing time or a note on one of the household's listings. The model only
 * suggests them (`actionTools`, `actionApproval()`); each is saved when the
 * member approves its card (`saveAction()`, `listings/ask/changes`), as the
 * member and through the same code as the listing page. There is deliberately
 * no tool that hides or deletes a listing or touches finances or settings.
 */

type Client = SupabaseClient<Database>;

/** The part of the chat's data the suggestions need. */
type ActionData = { listings: AskListing[]; timeZone: string };

/** Whether two statuses are the same, viewing time included, so saving one over the other changes nothing. */
function isSame(a: Today, b: Today): boolean {
	const time = (iso: string | null) => (iso ? Date.parse(iso) : null);
	return (
		a.status === b.status &&
		time(a.viewing_at) === time(b.viewing_at) &&
		a.answer_by === b.answer_by
	);
}

function isNoteLength(text: string): boolean {
	return text.length >= 1 && text.length <= MAX_NOTE_CHARS;
}

/**
 * The tools as the model sees them. They have no `execute`: the chat's endpoint
 * only suggests, and an approved change is saved by `saveAction()`.
 */
export const actionTools = {
	set_status: tool({
		description:
			"Suggest a new status for one listing. The member sees a card and must approve before anything is saved. For a booked viewing use set_viewing. A new status also ends a booked viewing's time.",
		inputSchema: setStatusInput
	}),
	set_viewing: tool({
		description:
			'Suggest marking one listing as "viewing booked" at a day and time, or moving a booked viewing. The member sees a card and must approve before anything is saved. Ask for the day and time if you do not have both.',
		inputSchema: setViewingInput
	}),
	add_note: tool({
		description:
			'Suggest a note on one listing, which both members of the household can read. The member sees the whole note on a card and must approve before anything is saved.',
		inputSchema: addNoteInput
	})
} satisfies ToolSet;

/**
 * Why a change was not made: not a valid change (`invalid`), the listing has
 * moved on since the change that should be undone (`changed`), or the database
 * said no (`failed`).
 */
export type ActionProblem = 'invalid' | 'changed' | 'failed';
type ActionResult = { ok: true; outcome: ActionOutcome } | { ok: false; problem: ActionProblem };

type Today = StatusPick;

/** The listing's status today, or null when it is not one of the household's (RLS). */
async function statusToday(supabase: Client, id: string): Promise<Today | ActionProblem> {
	const { data, error } = await supabase
		.from('listing')
		.select('id, listing_status (status, viewing_at, answer_by, changed_at)')
		.eq('id', id)
		.maybeSingle();
	if (error) {
		console.error('Reading the listing to change failed', error.code, error.message);
		return 'failed';
	}
	if (!data) return 'invalid';
	const current = currentStatus(data.listing_status);
	return {
		status: current?.status ?? 'new',
		viewing_at: current?.viewing_at ?? null,
		answer_by: current?.answer_by ?? null
	};
}

/**
 * Saves a change the member approved on its card, or takes a saved one back
 * (`undo`), as the member. The same approval sent twice, after a dropped
 * connection, saves it once. An undo is refused once someone has changed the
 * status again, so it never overwrites the other member.
 */
export async function saveAction(
	supabase: Client,
	member: { userId: string; timeZone: string },
	{ name, input, undo }: ChangeRequest
): Promise<ActionResult> {
	const problem = (what: ActionProblem): ActionResult => ({ ok: false, problem: what });
	const action = changeOf(name, input, member.timeZone);
	if (!action || !isListingId(action.listingId)) return problem('invalid');
	const { listingId, change } = action;

	if (undo && 'note' in undo) {
		if (change.name !== 'add_note') return problem('invalid');
		// RLS allows deleting only your own notes; one already gone is undone.
		const { error } = await supabase
			.from('listing_note')
			.delete()
			.eq('id', undo.note)
			.eq('listing_id', listingId);
		if (error) {
			console.error('Undoing a note failed', error.code, error.message);
			return problem('failed');
		}
		return { ok: true, outcome: { saved: false, undone: true } };
	}

	const today = await statusToday(supabase, listingId);
	if (typeof today === 'string') return problem(today);

	if (change.name === 'add_note') {
		if (undo || !isNoteLength(change.text)) return problem('invalid');
		const { data: same, error } = await supabase
			.from('listing_note')
			.select('id')
			.eq('listing_id', listingId)
			.eq('author_id', member.userId)
			.eq('body', change.text)
			.limit(1);
		if (error) {
			console.error('Checking for the same note failed', error.code, error.message);
			return problem('failed');
		}
		if (same.length > 0) return { ok: true, outcome: { saved: true } };
		const note = await saveNote(supabase, listingId, change.text);
		return note ? { ok: true, outcome: { saved: true, undo: { note } } } : problem('failed');
	}

	const wanted: Today =
		change.name === 'set_viewing'
			? { status: 'viewing_booked', viewing_at: change.viewing_at, answer_by: null }
			: {
					status: change.status,
					viewing_at: null,
					// The chat knows no days: an offer keeps the one it has.
					answer_by: change.status === 'offered' ? today.answer_by : null
				};
	if (undo) {
		// Sent twice: it is back already.
		if (!isSame(today, undo)) {
			if (!isSame(today, wanted)) return problem('changed');
			if (!(await saveStatus(supabase, listingId, undo))) return problem('failed');
		}
		return { ok: true, outcome: { saved: false, undone: true } };
	}
	if (isSame(today, wanted)) return { ok: true, outcome: { saved: true } };
	if (!(await saveStatus(supabase, listingId, wanted))) return problem('failed');
	return { ok: true, outcome: { saved: true, undo: today } };
}

/**
 * Every action asks the member, with what the listing looks like today on the
 * card; one that cannot be right, or would change nothing, is turned down
 * before they see it, and the model hears why.
 */
export function actionApproval(data: ActionData) {
	const ask = (
		id: string,
		problem: (listing: AskListing) => string | false
	): ToolApprovalStatus => {
		const listing = data.listings.find((l) => l.id === id);
		if (!listing) return { type: 'denied', reason: 'No such listing' };
		const reason = problem(listing);
		if (reason) return { type: 'denied', reason };
		const preview: ActionPreview = {
			address: listing.address,
			title: listing.title,
			type: listing.type,
			status: listing.status,
			viewing_at: listing.viewing_at,
			time_zone: data.timeZone
		};
		return { type: 'user-approval', reason: JSON.stringify(preview) };
	};
	const unchanged = (listing: AskListing, wanted: Today) =>
		isSame(listing, wanted) && 'The listing already has that, so nothing would change';
	return {
		set_status: ({ id, status }: SetStatusInput) =>
			// The chat sets no day to answer by, so the listing's own stays.
			ask(id, (listing) =>
				unchanged(listing, { status, viewing_at: null, answer_by: listing.answer_by })
			),
		set_viewing: (input: SetViewingInput) => {
			const viewing_at = viewingInstant(input, data.timeZone);
			return ask(input.id, (listing) =>
				viewing_at
					? unchanged(listing, { status: 'viewing_booked', viewing_at, answer_by: null })
					: 'Not a valid day and time'
			);
		},
		add_note: ({ id, text }: AddNoteInput) =>
			ask(
				id,
				() => !isNoteLength(text.trim()) && `A note is 1 to ${MAX_NOTE_CHARS} characters long`
			)
	};
}
