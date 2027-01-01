import { addDays } from '#lib/move-plan.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import { STATUS_ENDINGS } from './status.ts';

/**
 * What a home's rows offer in place of their answer (spec 7.2): what the page
 * could tell once the household has added its furniture, or a place of its own.
 * Nothing is remembered: an offer is gone once what it asks for is there.
 */
export function rowOffers(home: {
	status: ListingStatusName;
	/** The ad has been taken down. */
	removed: boolean;
	hasPlan: boolean;
	hasFurniture: boolean;
	hasPosition: boolean;
	/** Whether travel times can be looked up at all. */
	travelOn: boolean;
	hasOwnPlace: boolean;
	/** The day the household moves in, when its moving plan says so. */
	moveInOn: string | null;
	today: string;
}): { furniture: boolean; travel: boolean } {
	const signed = home.status === 'signed';
	const over = (STATUS_ENDINGS as readonly ListingStatusName[]).includes(home.status);
	// A signed home's ad is often gone. What can be decided about it then is the furniture,
	// but nobody measures a sofa on the evening before the move or later.
	const open = !signed && !over && !home.removed;
	const packing = signed && (!home.moveInOn || home.today < addDays(home.moveInOn, -1));
	return {
		furniture: (open || packing) && home.hasPlan && !home.hasFurniture,
		travel: open && home.hasPosition && home.travelOn && !home.hasOwnPlace
	};
}
