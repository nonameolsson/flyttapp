import type { How, Needed } from '#lib/move-lists.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { formatQueueDate } from '#lib/queues.ts';
import type { Language } from '#lib/supabase/database.types.ts';

export const needed: Record<Needed, () => string> = {
	before: m.lists_needed_before,
	first_night: m.lists_needed_first_night,
	later: m.lists_needed_later
};

export const hows: Record<How, () => string> = {
	sell: m.lists_how_sell,
	give: m.lists_how_give,
	throw: m.lists_how_throw
};

/** "1 450 kr". */
export const kronor = (amount: number) =>
	`${new Intl.NumberFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB').format(amount)}\u00a0kr`;

/** What most people need for a move. Nothing is added by itself. */
export const suggestions = [
	m.lists_suggest_boxes,
	m.lists_suggest_tape,
	m.lists_suggest_markers,
	m.lists_suggest_bags,
	m.lists_suggest_bulbs,
	m.lists_suggest_paper,
	m.lists_suggest_cleaning
];

/** Who often has an old address left. What is `own` is one for each member. */
export const tellSuggestions: { name: () => string; own?: true }[] = [
	{ name: m.lists_tell_employer, own: true },
	{ name: m.lists_tell_mobile, own: true },
	{ name: m.lists_tell_parcels, own: true },
	{ name: m.lists_tell_shops, own: true },
	{ name: m.lists_tell_associations },
	{ name: m.lists_tell_magazines },
	{ name: m.lists_tell_vet },
	{ name: m.lists_tell_friends }
];

/** The new address, to send to friends and family; the member changes and sends it. */
export function addressMessage(
	home: { address: string; moveIn: string; several: boolean; moved: boolean },
	locale: Language
): string {
	const words = {
		address: home.address || m.lists_message_no_address({}, { locale }),
		date: formatQueueDate(home.moveIn, locale)
	};
	if (home.moved)
		return home.several
			? m.lists_message_we_moved(words, { locale })
			: m.lists_message_one_moved(words, { locale });
	return home.several
		? m.lists_message_we(words, { locale })
		: m.lists_message_one(words, { locale });
}
