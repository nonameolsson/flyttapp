import type { How, Needed } from '#lib/move-lists.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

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
