import type { NoEstimate } from '#lib/furniture-estimate.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * The estimate in a line (spec 7.21), from the pieces that found no room. It says that the
 * furniture seems to have room, never that something fits.
 */
export function roomText(left: string[]): string {
	if (left.length === 0) return m.room_all_short();
	const [name] = left;
	return left.length === 1
		? m.room_left_one({ name })
		: m.room_left_more({ name, count: left.length - 1 });
}

/** Why there is no estimate, on the listing's page. */
export const noRoomAnswer: Record<NoEstimate, () => string> = {
	unread: m.room_none_unread,
	tilted: m.room_none_tilted,
	no_scale: m.room_none_scale,
	no_rooms: m.room_none_rooms,
	no_shape: m.room_none_shape
};
