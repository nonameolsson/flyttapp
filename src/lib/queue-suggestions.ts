import { inMunicipality, type Landlord } from '#lib/landlords.ts';
import { m } from '#lib/paraglide/messages.js';
import type { HousingQueueRow } from '#lib/supabase/database.types.ts';

/**
 * Queues a household could join (spec 7.14): the landlords in its areas that
 * have a queue and that at least one member is not in. Queue time counts only
 * from the day of joining, so a queue nobody knew about costs months.
 */

/** A catalog landlord with what is known about its queue. */
export type QueueLandlord = Pick<
	Landlord,
	'id' | 'name' | 'municipality' | 'municipalities' | 'website'
> & {
	/** Null: nobody has checked, so it is never suggested. */
	has_queue: boolean | null;
	queue_url: string | null;
	/** Null: the landlord's page does not say. */
	queue_renew_months: number | null;
	queue_costs: boolean;
};

export type QueueSuggestion = {
	landlord: QueueLandlord;
	/** The members who are not in the queue, in the order of `members`. */
	missing: string[];
};

function words(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

/**
 * Whether a queue typed by name is this landlord's: one name starts with the
 * other's whole words ("Botrygg kö", "Bostadsförmedlingen").
 */
function sameName(typed: string, landlord: string): boolean {
	const [a, b] = [`${words(typed)} `, `${words(landlord)} `];
	return a.length > 1 && b.length > 1 && (a.startsWith(b) || b.startsWith(a));
}

/**
 * What to suggest, and what the member has hidden but would otherwise see.
 * Queues the member is not in themselves come first, then by name. `members`
 * starts with the signed-in member.
 */
export function queueSuggestions({
	catalog,
	municipalities,
	queues,
	members,
	hidden
}: {
	catalog: readonly QueueLandlord[];
	/** The municipalities of the household's search areas. */
	municipalities: readonly string[];
	queues: readonly Pick<HousingQueueRow, 'user_id' | 'landlord_id' | 'name'>[];
	members: readonly string[];
	hidden: readonly string[];
}): { shown: QueueSuggestion[]; hidden: QueueSuggestion[] } {
	const inQueue = (member: string, landlord: QueueLandlord) =>
		queues.some(
			(queue) =>
				queue.user_id === member &&
				(queue.landlord_id
					? queue.landlord_id === landlord.id
					: sameName(queue.name ?? '', landlord.name))
		);
	const all = catalog
		.filter((landlord) => landlord.has_queue === true)
		.filter((landlord) => municipalities.some((place) => inMunicipality(landlord, place)))
		.map((landlord) => ({
			landlord,
			missing: members.filter((member) => !inQueue(member, landlord))
		}))
		.filter(({ missing }) => missing.length > 0)
		.sort(
			(a, b) =>
				Number(b.missing[0] === members[0]) - Number(a.missing[0] === members[0]) ||
				a.landlord.name.localeCompare(b.landlord.name, 'sv')
		);
	return {
		shown: all.filter(({ landlord }) => !hidden.includes(landlord.id)),
		hidden: all.filter(({ landlord }) => hidden.includes(landlord.id))
	};
}

/**
 * Who is not in the queue, as the signed-in member reads it. Null when nobody
 * is: the list is of queues to join, so only a difference is worth a line.
 */
export function missingText(
	missing: readonly string[],
	me: string,
	members: readonly { id: string; name: string }[]
): string | null {
	if (missing.length === members.length) return null;
	if (!missing.includes(me)) {
		return m.queue_missing_other({
			name: members.find((member) => member.id === missing[0])?.name ?? ''
		});
	}
	return m.queue_missing_you();
}

/** Where to join: the page an admin found, or the landlord's website. */
export const joinUrl = (landlord: QueueLandlord): string | null =>
	landlord.queue_url ?? landlord.website;
