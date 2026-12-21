// The words on the feed search's chips (issue #155).
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { FeedQuery, QueryChip, UnstatedField } from '#lib/listings/feed-search.ts';
import { formatAmount, formatDate, formatNumber, typeLabel } from '#lib/listings/labels.ts';

const yesNo = (value: boolean | null, yes: () => string, no: () => string) =>
	value ? yes() : no();

/** "a, b och c" in Swedish, "a, b and c" in English. */
export function joinList(items: readonly string[]): string {
	return new Intl.ListFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
		type: 'conjunction'
	}).format(items);
}

/** What a chip says, e.g. "3 rum", "Högst 9 000 kr", "Balkong". */
export function chipLabel(query: FeedQuery, chip: QueryChip): string {
	switch (chip) {
		case 'types':
			return joinList(query.types.map((type) => typeLabel[type]()));
		case 'rooms': {
			const { roomsMin: min, roomsMax: max } = query;
			if (min !== null && max !== null)
				return min === max
					? m.feed_search_rooms({ rooms: formatNumber(min) })
					: m.feed_search_rooms_range({ min: formatNumber(min), max: formatNumber(max) });
			if (min !== null) return m.feed_search_rooms_min({ rooms: formatNumber(min) });
			return m.feed_search_rooms_max({ rooms: formatNumber(max ?? 0) });
		}
		case 'rent':
			return m.feed_search_rent_max({ amount: formatAmount(query.rentMax ?? 0) });
		case 'size':
			return m.feed_search_size_min({ size: formatNumber(query.sizeMin ?? 0) });
		case 'area':
			return m.feed_search_area({ area: query.area });
		case 'balcony':
			return yesNo(query.balcony, m.feed_search_balcony, m.feed_search_no_balcony);
		case 'garden':
			return yesNo(query.garden, m.feed_search_garden, m.feed_search_no_garden);
		case 'furnished':
			return yesNo(query.furnished, m.feed_search_furnished, m.feed_search_unfurnished);
		case 'contract':
			return yesNo(query.firstHand, m.feed_search_first_hand, m.feed_search_second_hand);
		case 'available':
			return m.feed_search_available_by({ date: formatDate(query.availableBy) });
		case 'words':
			return m.feed_search_words({ words: joinList(query.words) });
		case 'sort':
			return m.feed_search_sort({ order: sortLabel(query) });
	}
}

/** The order alone: "billigast först". */
export function sortLabel(query: FeedQuery): string {
	return query.sort === 'rent'
		? m.feed_search_sort_rent()
		: query.sort === 'size'
			? m.feed_search_sort_size()
			: m.feed_search_sort_newest();
}

/** What the input asks for when a chip's number is edited in place. */
export function chipValueLabel(chip: 'rooms' | 'rent' | 'size'): string {
	return chip === 'rent'
		? m.feed_search_edit_rent()
		: chip === 'size'
			? m.feed_search_edit_size()
			: m.feed_search_edit_rooms();
}

// A figure: digits with the spaces, no-break spaces, points, commas and
// dashes that group or join them ("9 000", "2,5", "2–3").
const FIGURE = /\d(?:[\d\s\u00a0\u202f.,–-]*\d)?/g;

/**
 * A label in parts, so the figures can be typed in carbon like every other
 * figure in the app (DESIGN.md, the Carbon Rule).
 */
export function labelParts(label: string): { text: string; figure: boolean }[] {
	const parts: { text: string; figure: boolean }[] = [];
	let at = 0;
	for (const match of label.matchAll(FIGURE)) {
		const start = match.index;
		if (start > at) parts.push({ text: label.slice(at, start), figure: false });
		parts.push({ text: match[0], figure: true });
		at = start + match[0].length;
	}
	if (at < label.length) parts.push({ text: label.slice(at), figure: false });
	return parts;
}

const UNSTATED: Record<UnstatedField, () => string> = {
	rooms: () => m.feed_unstated_rooms(),
	rent: () => m.feed_unstated_rent(),
	size: () => m.feed_unstated_size(),
	balcony: () => m.feed_unstated_balcony(),
	garden: () => m.feed_unstated_garden(),
	furnished: () => m.feed_unstated_furnished(),
	contract: () => m.feed_unstated_contract()
};

/** "balkong och hyra": the searched values a listing (or several) does not state. */
export function unstatedText(fields: Iterable<UnstatedField>): string {
	const order = Object.keys(UNSTATED) as UnstatedField[];
	const set = new Set(fields);
	return joinList(order.filter((field) => set.has(field)).map((field) => UNSTATED[field]()));
}

/** The unit beside a chip's number while it is edited. */
export function chipUnit(chip: 'rooms' | 'rent' | 'size'): string {
	return chip === 'rent'
		? m.feed_search_unit_rent()
		: chip === 'size'
			? m.feed_search_unit_size()
			: m.feed_search_unit_rooms();
}
