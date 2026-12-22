/**
 * The arithmetic of pulling down to refresh (spec 7.2): when a touch is a
 * pull, how far the tag follows the finger and when letting go refreshes.
 */

/** How far a finger moves before its direction is settled, once per touch. */
const SETTLE_PX = 10;
/** The tag never comes further down than this, however long the pull. */
const REACH_PX = 110;
/** How far down the tag must be for letting go to refresh. */
export const RELEASE_PX = 56;

export type Direction = 'pull' | 'other' | 'unsettled';

/**
 * What a touch that has moved this far is. Only a clearly downward one is a
 * pull; a sideways one belongs to what is under it, such as a tag being swiped.
 */
export function direction(dx: number, dy: number): Direction {
	if (Math.hypot(dx, dy) < SETTLE_PX) return 'unsettled';
	return dy > Math.abs(dx) ? 'pull' : 'other';
}

/** How far down the tag is for a pull of `dy`: it follows more slowly the further it goes. */
export function tagOffset(dy: number): number {
	return dy <= 0 ? 0 : REACH_PX * (1 - Math.exp(-dy / (2 * REACH_PX)));
}

/** How many homes are in the list now that were not there before. */
export function countNew(before: readonly { id: string }[], after: readonly { id: string }[]) {
	const known = new Set(before.map(({ id }) => id));
	return after.filter(({ id }) => !known.has(id)).length;
}
