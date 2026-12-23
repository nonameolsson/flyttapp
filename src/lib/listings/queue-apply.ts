import { isLandlordSource } from '#lib/landlords.ts';
import { queueState } from '#lib/queues.ts';
import type { HousingQueueRow, ListingStatusName } from '#lib/supabase/database.types.ts';

/**
 * Applying for a home let by queue time (spec 7.3, 7.14): where to register
 * interest, the household's queues with its landlord, and whose queue place an
 * application used. Pure.
 *
 * The queue dates are what members typed; the app never works out points or a
 * place in line.
 */

/** MKB's homes are applied for through this queue, not on MKB's own site. */
const BOPLATS_SOURCE = 'mkb_fastighets_ab';
const BOPLATS_NAME = /boplats\s*syd/i;

/** Whether the home is applied for through Boplats Syd, which the button says. */
export function throughBoplats(sources: readonly { source: string }[]): boolean {
	return sources.some((s) => s.source === BOPLATS_SOURCE);
}

/** The ad to register interest at: the landlord's own page, before Boio's or another's. */
export function interestAd<S extends { source: string; url: string | null }>(
	sources: readonly S[]
): (S & { url: string }) | null {
	const linked = sources.filter((s): s is S & { url: string } => Boolean(s.url));
	return linked.find((s) => isLandlordSource(s.source)) ?? linked[0] ?? null;
}

type Queue = {
	landlord_id: string | null;
	name: string | null;
};

/** The household's queues that lead to this home: its landlords', and Boplats Syd for MKB. */
export function queuesFor<Q extends Queue>(
	queues: readonly Q[],
	sources: readonly { source: string }[]
): Q[] {
	const ids = new Set(sources.map((s) => s.source));
	return queues.filter((queue) =>
		queue.landlord_id
			? ids.has(queue.landlord_id)
			: ids.has(BOPLATS_SOURCE) && BOPLATS_NAME.test(queue.name ?? '')
	);
}

type Renewal = Pick<HousingQueueRow, 'joined_on' | 'last_renewed_on' | 'renew_every_months'>;

/** Whether a queue's renewal date has passed: its queue time may be gone. */
function renewalOverdue(queue: Renewal, today: string): boolean {
	return queueState(queue, today) === 'overdue';
}

/** A member's standing in the queues for one landlord. */
export type Standing = {
	member: string;
	/** Joined, the earliest of their queues that still counts. */
	since: string;
	/** Every queue of theirs has a renewal date that has passed. */
	overdue: boolean;
};

/**
 * Each member's earliest queue, longest wait first. A queue whose renewal is
 * overdue may no longer give any queue time: it counts only when the member has
 * no other, and then stands last.
 */
export function queueStandings(
	queues: readonly (Renewal & { user_id: string })[],
	today: string
): Standing[] {
	const members = new Map<string, Standing>();
	for (const queue of queues) {
		const next = {
			member: queue.user_id,
			since: queue.joined_on,
			overdue: renewalOverdue(queue, today)
		};
		const held = members.get(queue.user_id);
		if (!held || before(next, held)) members.set(queue.user_id, next);
	}
	return [...members.values()].sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
}

function before(a: Standing, b: Standing): boolean {
	return a.overdue === b.overdue ? a.since < b.since : b.overdue;
}

/** Whose login to register with, from the household's standings. */
export type QueueAdvice =
	/** No queue is noted: is anyone in it? */
	| { kind: 'nobody' }
	/** Every noted queue has a renewal date that has passed. */
	| { kind: 'overdue' }
	| { kind: 'only' | 'longest'; member: string; since: string }
	| { kind: 'tie'; since: string };

export function queueAdvice(standings: readonly Standing[]): QueueAdvice {
	const [first, second] = standings;
	if (!first) return { kind: 'nobody' };
	if (first.overdue) return { kind: 'overdue' };
	const { member, since } = first;
	if (!second || second.overdue) return { kind: 'only', member, since };
	return since < second.since ? { kind: 'longest', member, since } : { kind: 'tie', since };
}

/**
 * The line of the history that says, or can say, whose queue place was used:
 * one that already does, else the "applied" one, else the newest (a home can
 * go straight to a viewing). Only the changes since it was last new or saved
 * count. History is newest first.
 */
export function placeRow<
	T extends {
		status: ListingStatusName;
		queue_place_of?: string | null;
		queue_place_both?: boolean;
	}
>(history: readonly T[]): T | null {
	const end = history.findIndex((row) => row.status === 'new' || row.status === 'saved');
	const rows = end === -1 ? history : history.slice(0, end);
	return (
		rows.find((row) => row.queue_place_of || row.queue_place_both) ??
		rows.find((row) => row.status === 'applied') ??
		rows[0] ??
		null
	);
}

/** A name as an owner: "Sams", "Alex" in Swedish; "Sam's" in English. */
export function possessive(name: string, locale: 'sv' | 'en'): string {
	if (locale === 'en') return /s$/i.test(name) ? `${name}’` : `${name}’s`;
	return /[sxz]$/i.test(name) ? name : `${name}s`;
}

const ASKED = 'queue-asked:';

/** Where the page remembers that it sent this member off to register interest. */
export function askedKey(userId: string, listingId: string): string {
	return `${ASKED}${userId}:${listingId}`;
}

/** Whether the member was sent off to register and has not said how it went. */
export function isAsked(storage: Pick<Storage, 'getItem'>, key: string): boolean {
	try {
		return storage.getItem(key) !== null;
	} catch {
		return false;
	}
}

/** Signing out takes the unanswered questions with it. */
export function dropKeptAsks(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) if (key?.startsWith(ASKED)) storage.removeItem(key);
}
