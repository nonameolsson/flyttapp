/**
 * The arithmetic of pulling down to refresh (spec 7.2): when a touch is a
 * pull, how far the tag follows the finger and when letting go refreshes.
 */

/** How far a finger moves before its direction is settled, once per touch. */
const SETTLE_PX = 10;
/** The tag never comes further down than this, however long the pull. */
const REACH_PX = 110;
/** How slowly it gets there: about 120 px of finger brings it to `RELEASE_PX`. */
const RESISTANCE_PX = 168;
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
	return dy <= 0 ? 0 : REACH_PX * (1 - Math.exp(-dy / RESISTANCE_PX));
}

/** The new homes that were not in the list before. One that came back is not new. */
export function arrivals(before: readonly { id: string }[], newIds: readonly string[]): string[] {
	const known = new Set(before.map(({ id }) => id));
	return newIds.filter((id) => !known.has(id));
}

export type Home = { id: string; status: string; viewingAt: string | null; notInterested: boolean };

/** Whether a home left the list, or the household has done something with one. */
export function hasChanged(before: readonly Home[], after: readonly Home[]): boolean {
	const now = new Map(after.map((home) => [home.id, home]));
	return before.some((was) => {
		const is = now.get(was.id);
		return (
			!is ||
			is.status !== was.status ||
			is.viewingAt !== was.viewingAt ||
			is.notInterested !== was.notInterested
		);
	});
}
