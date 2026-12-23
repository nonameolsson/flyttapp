// Actions the "Ask your listings" chat can suggest (issue #157, spec 7.17):
// a status, a viewing time or a note. The model only proposes them; each waits
// as a card on the page until the member taps to approve it. This file holds
// the pure parts the server, the page and the tests share: the tools' input,
// what a proposal says about the listing today, how a saved one is undone, and
// which answered proposals the browser sent back.
import type { UIMessage } from 'ai';
import { z } from 'zod';
import { isListingId } from '#lib/listings/ask.ts';
import { localToInstant, STATUSES } from '#lib/listings/status.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

/** The longest note, as in the note form and the database. */
export const MAX_NOTE_CHARS = 5_000;

/** Statuses set_status takes: a booked viewing has its own tool, which asks for the time. */
export const ACTION_STATUSES = STATUSES.filter((status) => status !== 'viewing_booked') as [
	ListingStatusName,
	...ListingStatusName[]
];

const listingId = z.string().describe('The listing id from search_listings or get_listing');

export const setStatusInput = z.object({
	id: listingId,
	status: z
		.enum(ACTION_STATUSES)
		.describe(
			'saved, applied, offered (they offered us the home), rejected (the landlord said no), declined (we said no), signed, or new (take it out of Saved)'
		)
});

export const setViewingInput = z.object({
	id: listingId,
	date: z.string().describe('The day of the viewing as YYYY-MM-DD'),
	time: z.string().describe('The start as HH:mm, 24-hour clock, in the household time zone')
});

export const addNoteInput = z.object({
	id: listingId,
	text: z
		.string()
		.describe("The note, in the member's own words and language, without a heading or signature")
});

export type SetStatusInput = z.infer<typeof setStatusInput>;
export type SetViewingInput = z.infer<typeof setViewingInput>;
export type AddNoteInput = z.infer<typeof addNoteInput>;

export const ACTION_NAMES = ['set_status', 'set_viewing', 'add_note'] as const;
export type ActionName = (typeof ACTION_NAMES)[number];

/** The instant a proposed viewing starts, or null when the day or time is not valid. */
export function viewingInstant(
	input: Pick<SetViewingInput, 'date' | 'time'>,
	timeZone: string
): string | null {
	return localToInstant(`${input.date}T${input.time}`, timeZone);
}

/**
 * What the card shows next to the proposal, read from the database when it was
 * made, so the member sees which listing it is and what changes even if the
 * model described it wrongly. It travels as the approval request's reason.
 */
const previewSchema = z.object({
	address: z.string().nullable(),
	title: z.string().nullable(),
	type: z.enum(['apartment', 'house', 'room', 'other']),
	status: z.enum(STATUSES as [ListingStatusName, ...ListingStatusName[]]),
	viewing_at: z.string().nullable(),
	time_zone: z.string()
});
export type ActionPreview = z.infer<typeof previewSchema>;

export function parsePreview(reason: string | undefined): ActionPreview | null {
	if (!reason) return null;
	try {
		return previewSchema.safeParse(JSON.parse(reason)).data ?? null;
	} catch {
		return null;
	}
}

/** How to take a saved change back: the status and viewing time before it, or the note it added. */
const undoSchema = z.union([
	z.object({
		status: z.enum(STATUSES as [ListingStatusName, ...ListingStatusName[]]),
		viewing_at: z.iso.datetime({ offset: true }).nullable(),
		// A card saved before offers had a day says nothing about it.
		answer_by: z.iso.date().nullable().default(null)
	}),
	z.object({ note: z.uuid() })
]);
export type ActionUndo = z.infer<typeof undoSchema>;

/**
 * What came of an approved change. The page puts it in the chat as the tool's
 * result, so the model hears it too. Without `undo` the change was there
 * already, so there is nothing of this card's to take back.
 */
const outcomeSchema = z.union([
	z.object({ saved: z.literal(true), undo: undoSchema.optional() }),
	z.object({ saved: z.literal(false), undone: z.literal(true) })
]);
export type ActionOutcome = z.infer<typeof outcomeSchema>;

export function parseOutcome(value: unknown): ActionOutcome | null {
	return outcomeSchema.safeParse(value).data ?? null;
}

/** What the page sends to save an approved change, or with `undo` to take it back. */
const changeRequestSchema = z.object({
	name: z.enum(['set_status', 'set_viewing', 'add_note']),
	input: z.unknown(),
	undo: undoSchema.optional()
});
export type ChangeRequest = z.infer<typeof changeRequestSchema>;

export function parseChangeRequest(value: unknown): ChangeRequest | null {
	return changeRequestSchema.safeParse(value).data ?? null;
}

/** Where a proposal stands, for its card. */
export type ActionState = 'waiting' | 'done' | 'undone' | 'declined';

/**
 * What a card shows: where the proposal stands, or how saving or undoing it
 * goes. `unsaved` and `not_undone` got no clear answer; `changed_since` was
 * not undone because the status has changed again.
 */
export type ActionProgress =
	ActionState | 'saving' | 'unsaved' | 'undoing' | 'not_undone' | 'changed_since';

/** A proposal in an answer, as its card shows it. */
export type ActionCard = {
	toolCallId: string;
	state: ActionState;
	/** How to take the saved change back, when this card made it. */
	undo?: ActionUndo;
	preview: ActionPreview;
	/** What the model asked for, sent back as it is to save the change. */
	input: unknown;
	listingId: string;
	change: ActionChange;
};

export type ActionChange =
	| { name: 'set_status'; status: ListingStatusName }
	| { name: 'set_viewing'; viewing_at: string }
	| { name: 'add_note'; text: string };

type Part = UIMessage['parts'][number];

/** The part's action, or null for text, the read tools and anything else. */
function actionName(part: Part): ActionName | null {
	return ACTION_NAMES.find((name) => part.type === `tool-${name}`) ?? null;
}

/** What a tool's input changes, on which listing; null when it is not valid. */
export function changeOf(
	name: ActionName,
	input: unknown,
	timeZone: string
): Pick<ActionCard, 'listingId' | 'change'> | null {
	if (name === 'set_status') {
		const { data } = setStatusInput.safeParse(input);
		return data ? { listingId: data.id, change: { name, status: data.status } } : null;
	}
	if (name === 'set_viewing') {
		const { data } = setViewingInput.safeParse(input);
		const viewingAt = data ? viewingInstant(data, timeZone) : null;
		return data && viewingAt
			? { listingId: data.id, change: { name, viewing_at: viewingAt } }
			: null;
	}
	const { data } = addNoteInput.safeParse(input);
	return data ? { listingId: data.id, change: { name, text: data.text.trim() } } : null;
}

const CARD_STATES: Record<string, ActionState> = {
	'approval-requested': 'waiting',
	'output-denied': 'declined'
};

/**
 * The proposals in an answer that the member was asked about. Those the
 * server turned down itself (an unknown listing, an impossible time) never
 * become a card: the model hears why and words its answer from that.
 */
export function actionCards(parts: readonly Part[]): ActionCard[] {
	const cards: ActionCard[] = [];
	for (const part of parts) {
		const name = actionName(part);
		if (!name || !('approval' in part) || !part.approval || part.approval.isAutomatic) continue;
		const { approval } = part;
		const preview = parsePreview(approval.requestReason);
		const change = preview && changeOf(name, part.input, preview.time_zone);
		if (!preview || !change || !isListingId(change.listingId)) continue;
		const outcome = part.state === 'output-available' ? parseOutcome(part.output) : null;
		const state =
			approval.approved === false
				? 'declined'
				: outcome
					? outcome.saved
						? 'done'
						: 'undone'
					: CARD_STATES[part.state];
		if (!state) continue;
		cards.push({
			toolCallId: part.toolCallId,
			state,
			undo: outcome?.saved ? outcome.undo : undefined,
			preview,
			input: part.input,
			...change
		});
	}
	return cards;
}

/** An answer in the order it was written: words, and the proposals between them. */
export type AnswerSegment = { kind: 'text'; text: string } | { kind: 'action'; card: ActionCard };

export function answerSegments(parts: readonly Part[]): AnswerSegment[] {
	const cards = new Map(actionCards(parts).map((card) => [card.toolCallId, card]));
	const segments: AnswerSegment[] = [];
	for (const part of parts) {
		if (part.type === 'text') {
			if (!part.text.trim()) continue;
			const previous = segments.at(-1);
			if (previous?.kind === 'text') previous.text += `\n\n${part.text}`;
			else segments.push({ kind: 'text', text: part.text });
		} else if ('toolCallId' in part) {
			const card = cards.get(part.toolCallId);
			if (card) segments.push({ kind: 'action', card });
		}
	}
	return segments;
}

/** The member's answer to a proposal, as the page puts it in the chat: a no, or what came of a yes. */
export function settleAction<M extends UIMessage>(
	messages: readonly M[],
	toolCallId: string,
	outcome: ActionOutcome | 'declined'
): M[] {
	const settle = (part: Part): Part => {
		if (!('toolCallId' in part) || part.toolCallId !== toolCallId) return part;
		if (!('approval' in part) || !part.approval) return part;
		const approval = { ...part.approval, approved: outcome !== 'declined' };
		return (
			outcome === 'declined'
				? { ...part, state: 'approval-responded', approval }
				: { ...part, state: 'output-available', output: outcome, approval }
		) as Part;
	};
	return messages.map((message) =>
		message.parts.some((part) => 'toolCallId' in part && part.toolCallId === toolCallId)
			? { ...message, parts: message.parts.map(settle) }
			: message
	);
}

/**
 * Whether the part is a proposal the member answered: a no, or a yes with its
 * outcome. A yes without one is not: the chat's endpoint saves nothing.
 */
function isAnswered(part: Part): boolean {
	if (actionName(part) === null || !('state' in part)) return false;
	if (part.state === 'approval-responded') return part.approval.approved === false;
	return part.state === 'output-available' || part.state === 'output-denied';
}

/**
 * Whether the chat should go on from its last answer rather than ask the
 * question again: the member answered a proposal, so asking again would lose
 * that (and suggest a change that may already be saved).
 */
export function endsWithAnsweredAction(messages: readonly UIMessage[]): boolean {
	const last = messages.at(-1);
	return (
		last?.role === 'assistant' &&
		last.parts.some(isAnswered) &&
		!actionCards(last.parts).some((card) => card.state === 'waiting')
	);
}

const uiMessageShape = z.object({
	id: z.string().optional(),
	role: z.literal('assistant'),
	parts: z.array(z.looseObject({ type: z.string() }))
});

/**
 * The last answer the browser sent back when the member answered a proposal in
 * it: its words up to that proposal and the proposals themselves, without what
 * the read tools returned (the model looks that up again). Null when the chat
 * does not end that way.
 */
export function answeredActions(messages: unknown): UIMessage | null {
	if (!Array.isArray(messages)) return null;
	const { data } = uiMessageShape.safeParse(messages.at(-1));
	if (!data) return null;
	const parts = data.parts as unknown as Part[];
	// Words after the last answered proposal are cut off mid-answer; the model starts them over.
	const end = parts.findLastIndex(isAnswered);
	if (end < 0) return null;
	return {
		id: data.id ?? 'answer',
		role: 'assistant',
		parts: parts
			.slice(0, end + 1)
			.filter(
				(part) =>
					part.type === 'step-start' ||
					(part.type === 'text' && typeof part.text === 'string' && part.text.trim() !== '') ||
					isAnswered(part)
			)
	};
}
