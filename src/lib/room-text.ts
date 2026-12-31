import type { NoEstimate } from '#lib/furniture-estimate.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * The estimate in a line (spec 7.21), from the pieces that found no room. It says that the
 * furniture seems to have room, never that something fits.
 */
export function roomText(left: string[]): string {
	if (left.length === 0) return m.room_all_short();
	return [m.room_tight_for(), left[0], moreText(left)].filter(Boolean).join(' ');
}

/** "och 2 till" after the first piece; empty for one. */
export function moreText(left: string[]): string {
	return left.length > 1 ? m.room_and_more({ count: left.length - 1 }) : '';
}

/** The button on the listing's page behind which a plan is read and corrected. */
const button = () => ({ button: m.fit_title() });

/** Why there is no estimate, on the listing's page. */
export const noRoomAnswer: Record<NoEstimate, () => string> = {
	unread: () => m.room_none_unread(button()),
	tilted: m.room_none_tilted,
	no_scale: () => m.room_none_scale(button()),
	no_rooms: () => m.room_none_rooms(button()),
	no_shape: m.room_none_shape
};
