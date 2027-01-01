import { m } from '#lib/paraglide/messages.js';
import type { UserPreferences } from '#lib/supabase/database.types.ts';
import { formatAmount, formatNumber, unbroken } from './labels.ts';

type Wishes = Pick<
	UserPreferences,
	'rent_min' | 'rent_max' | 'rooms_min' | 'rooms_max' | 'radius_km'
>;

/** What the member is looking for, in one line: "8–10 000 kr · 2–4 rum · 15 km". */
export function wishesText(wishes: Wishes): string {
	// The unit once, after the higher of the two; whole thousands share theirs too: "7–11 000 kr".
	const bare = (amount: number) =>
		formatAmount(amount)
			.replace(/\s*(kr|SEK)\b/, '')
			.trim();
	const [low, high] = [Number(wishes.rent_min), Number(wishes.rent_max)];
	const thousands = low >= 1000 && low % 1000 === 0 && high >= 1000;
	const rent =
		low > 0
			? m.feed_wishes_rent({
					min: thousands ? formatNumber(low / 1000) : bare(low),
					max: bare(high)
				})
			: m.feed_wishes_max_rent({ rent: formatAmount(high) });
	const [min, max] = [Number(wishes.rooms_min), Number(wishes.rooms_max)];
	const rooms =
		min === max
			? m.feed_wishes_rooms_exact({ rooms: formatNumber(min) })
			: m.feed_wishes_rooms({ min: formatNumber(min), max: formatNumber(max) });
	return [rent, rooms, m.feed_wishes_radius({ km: formatNumber(Number(wishes.radius_km)) })]
		.map(unbroken)
		.join(' · ');
}

/** "1 rum, du söker 2–4": the home's rooms beside the member's wish. Null when the ad leaves them out. */
export function roomsBesideWish(
	rooms: number | null,
	wishes: Pick<Wishes, 'rooms_min' | 'rooms_max'>
): string | null {
	if (rooms === null) return null;
	const [min, max] = [Number(wishes.rooms_min), Number(wishes.rooms_max)];
	return m.factor_detail_size({
		rooms: formatNumber(Number(rooms)),
		wanted: min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`
	});
}

/** The same, only for a home whose rooms are outside the wish: they lower the score but hide nothing (spec 4). */
export function roomsOutsideWish(
	rooms: number | null,
	wishes: Pick<Wishes, 'rooms_min' | 'rooms_max'>
): string | null {
	if (rooms === null) return null;
	const inside =
		Number(rooms) >= Number(wishes.rooms_min) && Number(rooms) <= Number(wishes.rooms_max);
	return inside ? null : roomsBesideWish(rooms, wishes);
}
