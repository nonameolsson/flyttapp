// The words on the feed search's chips (issue #155).
import { m } from '#lib/paraglide/messages.js';
import type { FeedQuery, QueryChip } from '#lib/listings/feed-search.ts';
import { formatAmount, formatDate, formatNumber, typeLabel } from '#lib/listings/labels.ts';

const yesNo = (value: boolean | null, yes: () => string, no: () => string) =>
	value ? yes() : no();

/** What a chip says, e.g. "3 rum", "Högst 9 000 kr", "Balkong". */
export function chipLabel(query: FeedQuery, chip: QueryChip): string {
	switch (chip) {
		case 'types':
			return query.types.map((type) => typeLabel[type]()).join(', ');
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
			return m.feed_search_words({ words: query.words.join(', ') });
		case 'sort':
			return query.sort === 'rent'
				? m.feed_search_sort_rent()
				: query.sort === 'size'
					? m.feed_search_sort_size()
					: m.feed_search_sort_newest();
	}
}
