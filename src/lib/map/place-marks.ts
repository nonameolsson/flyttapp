// Where the household's own places are drawn on the map (spec 7.8). The homes'
// tags lie on top, since the homes are what is being chosen, so a place that a
// tag would cover moves beside it, with a line back to its spot. Places that
// would lie on each other share one disc with their number. Positions are in
// pixels on the screen, so this runs again whenever the map has moved.

export type PlacePoint = { id: string; x: number; y: number };

/** A tag's paper on the screen. */
export type TagBox = { left: number; top: number; right: number; bottom: number };

export type PlaceMark = {
	/** One place, or several that share the disc. */
	ids: string[];
	/** The spot itself. */
	at: { x: number; y: number };
	/** Where the disc is drawn: on the spot, or beside a tag that covers it. */
	disc: { x: number; y: number };
};

/** The disc as pin-image.ts draws it, without its outer ring. */
export const DISC_RADIUS = 13;
/** Discs closer than this can't be told apart or tapped one by one. */
const TOGETHER = 26;
/** How far into the disc a tag may reach: its symbol still shows. */
const VISIBLE_RADIUS = 10;
/** From this far off its spot a disc has a line back to it. */
export const LINE_FROM = 16;

const DISTANCES = [12, 22, 34, 46, 60];
/** Below first, where a tag's tail leaves room, and above last. */
const DIRECTIONS = [90, 45, 135, 0, 180, 315, 225, 270].map((degrees) => {
	const angle = (degrees * Math.PI) / 180;
	return { x: Math.cos(angle), y: Math.sin(angle) };
});

const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
	Math.hypot(a.x - b.x, a.y - b.y);

function reaches(box: TagBox, { x, y }: { x: number; y: number }): boolean {
	const nearest = {
		x: Math.min(box.right, Math.max(box.left, x)),
		y: Math.min(box.bottom, Math.max(box.top, y))
	};
	return apart(nearest, { x, y }) < VISIBLE_RADIUS;
}

/**
 * The discs to draw. Earlier places come first: they keep their spot, and a
 * later one close by joins them. `alone` never shares its disc (the place the
 * member has tapped).
 */
export function arrangePlaces(
	points: readonly PlacePoint[],
	tags: readonly TagBox[],
	alone = ''
): PlaceMark[] {
	const groups: { ids: string[]; at: { x: number; y: number } }[] = [];
	for (const { id, x, y } of points) {
		const near =
			id === alone
				? undefined
				: groups.find((group) => group.ids[0] !== alone && apart(group.at, { x, y }) < TOGETHER);
		if (near) near.ids.push(id);
		else groups.push({ ids: [id], at: { x, y } });
	}

	const marks: PlaceMark[] = [];
	for (const group of groups) {
		const free = (spot: { x: number; y: number }) =>
			!tags.some((tag) => reaches(tag, spot)) &&
			!marks.some((mark) => apart(mark.disc, spot) < DISC_RADIUS * 2);
		const spots = [
			group.at,
			...DISTANCES.flatMap((distance) =>
				DIRECTIONS.map((way) => ({
					x: group.at.x + way.x * distance,
					y: group.at.y + way.y * distance
				}))
			)
		];
		marks.push({ ...group, disc: spots.find(free) ?? group.at });
	}
	return marks;
}
