// What the "Ask your listings" chat shows below an answer (issue #156, spec
// 7.17): the listings the answer names as key tags, and the follow-up
// questions the model suggests. Pure. Both come from what the page already
// has: the tools' results in the chat's messages, and the answer's own text.
import { LISTING_LINK, type listingBrief } from '#lib/listings/ask.ts';
import type { FeedItem } from '#lib/listings/feed.ts';

/** A listing as the chat's tools answer with it. */
export type ListingBrief = ReturnType<typeof listingBrief>;

/** Cards shown before "show more", so a long list does not bury the next question. */
export const CARDS_SHOWN = 4;
/** The most follow-up questions shown after an answer. */
export const MAX_FOLLOW_UPS = 3;
/** A suggestion longer than this is not a button's worth of text. */
export const MAX_FOLLOW_UP_CHARS = 120;
/** What a follow-up question's line starts with; not in the answers' Markdown. */
export const FOLLOW_UP_MARK = '>>>';

const FOLLOW_UP_LINE = /^\s*>{2,}\s*(.*)$/;
/** The mark while it is still streaming in. */
const PARTIAL_MARK = /\n\s*>\s*$/;

/**
 * An answer's text without its follow-up lines, and those questions. Works on
 * a half-streamed answer too: the mark never shows on the page.
 */
export function splitFollowUps(text: string): { answer: string; followUps: string[] } {
	const kept: string[] = [];
	const followUps: string[] = [];
	for (const line of text.replace(PARTIAL_MARK, '').split('\n')) {
		const match = FOLLOW_UP_LINE.exec(line);
		if (!match) {
			kept.push(line);
			continue;
		}
		const question = match[1].trim();
		if (question && question.length <= MAX_FOLLOW_UP_CHARS && !followUps.includes(question))
			followUps.push(question);
	}
	return { answer: kept.join('\n').trim(), followUps: followUps.slice(0, MAX_FOLLOW_UPS) };
}

type ChatMessage = { role: string; parts: readonly { type: string }[] };

function isBrief(value: unknown): value is ListingBrief {
	if (typeof value !== 'object' || value === null) return false;
	const { id, type, status } = value as Record<string, unknown>;
	return typeof id === 'string' && typeof type === 'string' && typeof status === 'string';
}

/** The listings one finished tool call answered with. */
function briefsIn(part: { type: string }): ListingBrief[] {
	const { state, output } = part as { state?: unknown; output?: unknown };
	if (state !== 'output-available') return [];
	if (part.type === 'tool-get_listing') return isBrief(output) ? [output] : [];
	if (part.type === 'tool-search_listings') {
		const { listings } = (output ?? {}) as { listings?: unknown };
		return Array.isArray(listings) ? listings.filter(isBrief) : [];
	}
	return [];
}

/**
 * The listings to show as cards below the answer at `index`: those its text
 * links to, in that order. A search often finds more than the answer names, so
 * the rest stay out. An answer may name a listing looked up for an earlier
 * question, so earlier results count too, the latest one winning.
 */
export function answerListings(messages: readonly ChatMessage[], index: number): ListingBrief[] {
	const answer = messages[index];
	if (!answer) return [];
	const found = new Map<string, ListingBrief>();
	for (const message of messages.slice(0, index + 1)) {
		if (message.role !== 'assistant') continue;
		for (const part of message.parts) {
			for (const brief of briefsIn(part)) found.set(brief.id.toLowerCase(), brief);
		}
	}
	const text = answer.parts
		.map((part) => (part.type === 'text' ? (part as { text?: string }).text : ''))
		.join('');
	const ids = new Set(
		[...text.matchAll(/\]\(([^)\s]+)\)/g)]
			.map((match) => LISTING_LINK.exec(match[1])?.[1].toLowerCase())
			.filter((id) => id !== undefined)
	);
	return [...ids].map((id) => found.get(id)).filter((brief) => brief !== undefined);
}

/**
 * The time zone to show a card's times in. The tools answer with times already
 * in the member's zone, so the tag must not move them again.
 */
export const CARD_TIME_ZONE = 'UTC';

/**
 * A tool's listing as the key tag takes it. The compact, read-only tag shows
 * no score breakdown, photo, dates or cost, so those stay empty. Null without
 * a score, which is what the tag's stub is for.
 */
export function cardItem(brief: ListingBrief): FeedItem | null {
	if (brief.score === null) return null;
	return {
		listing: {
			id: brief.id,
			title: brief.title,
			address: brief.address,
			area: brief.area,
			lat: null,
			lng: null,
			position_looked_up: false,
			type: brief.type,
			rooms: brief.rooms,
			size_m2: brief.size_m2,
			rent_sek: brief.rent_sek,
			available_from: brief.available_from,
			available_to: null,
			closes_at: null,
			first_seen_at: '',
			balcony: brief.balcony,
			garden: brief.garden,
			furnished: brief.furnished,
			contract_type: brief.contract,
			sources: [],
			image: null,
			status: brief.status,
			viewingAt: brief.viewing ? `${brief.viewing.replace(' ', 'T')}:00Z` : null,
			answerBy: brief.answer_by,
			notInterested: brief.not_interested
		},
		result: {
			score: brief.score,
			factors: [],
			missing: [],
			overBudget: false,
			hidden: null,
			effectiveRent: null,
			distanceKm: null
		},
		hidden: null,
		verdict: null,
		cost: null,
		isNew: false
	};
}
