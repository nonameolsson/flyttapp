import type { SupabaseClient } from '@supabase/supabase-js';
import { tool, type ModelMessage, type ToolApprovalStatus, type ToolSet } from 'ai';
import {
	addNoteInput,
	MAX_NOTE_CHARS,
	setStatusInput,
	setViewingInput,
	viewingInstant,
	type ActionPreview,
	type AddNoteInput,
	type SetStatusInput,
	type SetViewingInput
} from '#lib/listings/ask-actions.ts';
import type { AskListing } from '#lib/listings/ask.ts';
import { saveNote, saveStatus } from '#lib/server/listing-changes.ts';
import type { Database, ListingStatusName } from '#lib/supabase/database.types.ts';

/**
 * The chat's tools that change something (issue #157, spec 7.17): a status, a
 * viewing time or a note on one of the household's listings. None runs until
 * the member approves its card (`actionApproval()`), and each saves as the
 * member, through the same code as the listing page. There is deliberately no
 * tool that hides or deletes a listing or touches finances or settings.
 */

type Client = SupabaseClient<Database>;

/** The part of the chat's data the actions need. */
type ActionData = { listings: AskListing[]; userId: string; timeZone: string };

/** What the SDK tells an approval rule about the tool call. */
type ApprovalOptions = { toolCallId: string; messages: ModelMessage[] };

const SAVE_FAILED = 'It could not be saved';

function find(data: ActionData, id: string): AskListing | undefined {
	return data.listings.find((listing) => listing.id === id);
}

/** Whether the listing already has this status and viewing time, so saving it changes nothing. */
function isUnchanged(
	listing: AskListing,
	status: ListingStatusName,
	viewingAt: string | null
): boolean {
	const time = (iso: string | null) => (iso ? Date.parse(iso) : null);
	return listing.status === status && time(listing.viewing_at) === time(viewingAt);
}

/** Whether the tool call is one the browser sent back with an answer, not a new suggestion. */
function isAnswer({ toolCallId, messages }: ApprovalOptions): boolean {
	return messages.some(
		({ role, content }) =>
			role === 'assistant' &&
			typeof content !== 'string' &&
			content.some((part) => part.type === 'tool-call' && part.toolCallId === toolCallId)
	);
}

export function actionTools(supabase: Client, data: ActionData) {
	/**
	 * Saves a status unless the listing already has it: an approval the browser
	 * sends twice (a dropped connection, "Try again") must not fill the history.
	 */
	async function changeStatus(id: string, status: ListingStatusName, viewingAt: string | null) {
		const listing = find(data, id);
		if (!listing) throw new Error('No such listing');
		if (isUnchanged(listing, status, viewingAt)) return { saved: true };
		if (!(await saveStatus(supabase, id, { status, viewing_at: viewingAt })))
			throw new Error(SAVE_FAILED);
		return { saved: true };
	}

	return {
		set_status: tool({
			description:
				"Suggest a new status for one listing. The member sees a card and must approve before anything is saved. For a booked viewing use set_viewing. A new status also ends a booked viewing's time.",
			inputSchema: setStatusInput,
			execute: ({ id, status }) => changeStatus(id, status, null)
		}),
		set_viewing: tool({
			description:
				'Suggest marking one listing as "viewing booked" at a day and time, or moving a booked viewing. The member sees a card and must approve before anything is saved. Ask for the day and time if you do not have both.',
			inputSchema: setViewingInput,
			execute: async (input) => {
				const viewingAt = viewingInstant(input, data.timeZone);
				if (!viewingAt) throw new Error('Not a valid day and time');
				return changeStatus(input.id, 'viewing_booked', viewingAt);
			}
		}),
		add_note: tool({
			description:
				'Suggest a note on one listing, which both members of the household can read. The member sees the whole note on a card and must approve before anything is saved.',
			inputSchema: addNoteInput,
			execute: async ({ id, text }) => {
				const body = text.trim();
				// As with a status: the same approval sent twice adds one note.
				const { data: same, error } = await supabase
					.from('listing_note')
					.select('id')
					.eq('listing_id', id)
					.eq('author_id', data.userId)
					.eq('body', body)
					.limit(1);
				if (error) {
					console.error('Checking for the same note failed', error.code, error.message);
					throw new Error(SAVE_FAILED);
				}
				if (same.length === 0 && !(await saveNote(supabase, id, body)))
					throw new Error(SAVE_FAILED);
				return { saved: true };
			}
		})
	} satisfies ToolSet;
}

/**
 * Every action asks the member, with what the listing looks like today on the
 * card; one that cannot be right, or would change nothing, is turned down
 * before they see it. The SDK
 * asks again when the approval comes back, so a made-up id or time sent by a
 * browser is turned down there too.
 */
export function actionApproval(data: ActionData) {
	const ask = (id: string, problem?: string | false): ToolApprovalStatus => {
		const listing = find(data, id);
		if (!listing) return { type: 'denied', reason: 'No such listing' };
		if (problem) return { type: 'denied', reason: problem };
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
	/** Turns down a new suggestion of what the listing already has; an answer to one may be a resend. */
	const unchanged = (
		id: string,
		status: ListingStatusName,
		viewingAt: string | null,
		options: ApprovalOptions
	) => {
		const listing = find(data, id);
		return (
			listing !== undefined &&
			isUnchanged(listing, status, viewingAt) &&
			!isAnswer(options) &&
			'The listing already has that, so nothing would change'
		);
	};
	return {
		set_status: ({ id, status }: SetStatusInput, options: ApprovalOptions) =>
			ask(id, unchanged(id, status, null, options)),
		set_viewing: (input: SetViewingInput, options: ApprovalOptions) => {
			const viewingAt = viewingInstant(input, data.timeZone);
			return ask(
				input.id,
				viewingAt
					? unchanged(input.id, 'viewing_booked', viewingAt, options)
					: 'Not a valid day and time'
			);
		},
		add_note: ({ id, text }: AddNoteInput) => {
			const length = text.trim().length;
			return ask(
				id,
				(length < 1 || length > MAX_NOTE_CHARS) &&
					`A note is 1 to ${MAX_NOTE_CHARS} characters long`
			);
		}
	};
}
