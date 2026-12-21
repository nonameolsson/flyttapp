// Actions the "Ask your listings" chat can suggest (issue #157, spec 7.17):
// a status, a viewing time or a note. The model only proposes them; each waits
// as a card on the page until the member taps to approve it. This file holds
// the pure parts the server, the page and the tests share: the tools' input,
// what a proposal says about the listing today, and which answered proposals
// the browser sent back.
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

/** Where a proposal stands, for its card. */
export type ActionState = 'waiting' | 'saving' | 'done' | 'declined' | 'failed';

/** A proposal in an answer, as its card shows it. */
export type ActionCard = {
	toolCallId: string;
	approvalId: string;
	state: ActionState;
	preview: ActionPreview;
	listingId: string;
	change:
		| { name: 'set_status'; status: ListingStatusName }
		| { name: 'set_viewing'; viewing_at: string }
		| { name: 'add_note'; text: string };
};

type Part = UIMessage['parts'][number];

/** The part's action, or null for text, the read tools and anything else. */
function actionName(part: Part): ActionName | null {
	return ACTION_NAMES.find((name) => part.type === `tool-${name}`) ?? null;
}

function changeOf(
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
	'approval-responded': 'saving',
	'output-available': 'done',
	'output-error': 'failed',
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
		const state = approval.approved === false ? 'declined' : CARD_STATES[part.state];
		if (!state) continue;
		cards.push({ toolCallId: part.toolCallId, approvalId: approval.id, state, preview, ...change });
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

/** Part states with an answer from the member, or an outcome. */
const ANSWERED = [
	'approval-responded',
	'output-available',
	'output-error',
	'output-denied'
] as const;

function isAnswered(part: Part): boolean {
	return (
		actionName(part) !== null &&
		'state' in part &&
		(ANSWERED as readonly unknown[]).includes(part.state)
	);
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
