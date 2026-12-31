import { m } from '#lib/paraglide/messages.js';
import type { UserPreferences } from '#lib/supabase/database.types.ts';
import { formatAmount, formatNumber, unbroken } from './labels.ts';

type Wishes = Pick<
	UserPreferences,
	'rent_min' | 'rent_max' | 'rooms_min' | 'rooms_max' | 'radius_km'
>;

/** What the member is looking for, in one line: "8 000 till 10 000 kr · 2 till 4 rum · 15 km". */
export function wishesText(wishes: Wishes): string {
	const rent =
		Number(wishes.rent_min) > 0
			? m.feed_wishes_rent({
					// The unit once, after the higher of the two.
					min: formatAmount(wishes.rent_min)
						.replace(/\s*(kr|SEK)\b/, '')
						.trim(),
					max: formatAmount(wishes.rent_max)
						.replace(/\s*(kr|SEK)\b/, '')
						.trim()
				})
			: m.feed_wishes_max_rent({ rent: formatAmount(wishes.rent_max) });
	const [min, max] = [Number(wishes.rooms_min), Number(wishes.rooms_max)];
	const rooms =
		min === max
			? m.feed_wishes_rooms_exact({ rooms: formatNumber(min) })
			: m.feed_wishes_rooms({ min: formatNumber(min), max: formatNumber(max) });
	return [rent, rooms, m.feed_wishes_radius({ km: formatNumber(Number(wishes.radius_km)) })]
		.map(unbroken)
		.join(' · ');
}
