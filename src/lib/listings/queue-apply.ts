import { isLandlordSource } from '#lib/landlords.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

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
	user_id: string;
	landlord_id: string | null;
	name: string | null;
	joined_on: string;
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

/**
 * The member who has been in these queues the longest, when at least two
 * members are in them and one joined before the others.
 */
export function longestWaiting(queues: readonly Queue[]): string | null {
	const since = new Map<string, string>();
	for (const queue of queues) {
		const first = since.get(queue.user_id);
		if (!first || queue.joined_on < first) since.set(queue.user_id, queue.joined_on);
	}
	const [first, second] = [...since].sort((a, b) => a[1].localeCompare(b[1]));
	return second && first[1] < second[1] ? first[0] : null;
}

/** The application whose queue place is shown: the latest "applied" (history is newest first). */
export function application<T extends { status: ListingStatusName }>(
	history: readonly T[]
): T | null {
	return history.find((change) => change.status === 'applied') ?? null;
}

/** Where the page remembers that it sent the member off to register interest. */
export function askedKey(listingId: string): string {
	return `queue-asked:${listingId}`;
}
