// How far a photo is enlarged in the viewer, and which part of it is seen.
// Pure, so the arithmetic can be tested. Points and shifts are in pixels from
// the middle of the photo's place on the screen.

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Zoom = Point & { scale: number };

/** The whole photo, as it opens. */
export const WHOLE: Zoom = { scale: 1, x: 0, y: 0 };
/** What a double tap enlarges to. */
export const DOUBLE_TAP_SCALE = 2.5;
export const MAX_SCALE = 5;

/** A second tap this soon, and this near the first, makes a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_REACH = 30;

export type Tap = Point & { at: number };

export function isDoubleTap(first: Tap | null, second: Tap): boolean {
	return (
		first !== null &&
		second.at - first.at <= DOUBLE_TAP_MS &&
		Math.hypot(second.x - first.x, second.y - first.y) <= DOUBLE_TAP_REACH
	);
}

/** Another scale, with what lies at `point` staying there. */
export function zoomAt(zoom: Zoom, scale: number, point: Point): Zoom {
	const next = Math.min(MAX_SCALE, Math.max(1, scale));
	const grown = next / zoom.scale;
	return {
		scale: next,
		x: point.x - (point.x - zoom.x) * grown,
		y: point.y - (point.y - zoom.y) * grown
	};
}

/** Moved no further than the photo reaches: its edges stop at the room's own. */
export function heldInside(zoom: Zoom, photo: Size, room: Size): Zoom {
	const hold = (shift: number, length: number, space: number) => {
		const spare = Math.max(0, (length * zoom.scale - space) / 2);
		return Math.min(spare, Math.max(-spare, shift));
	};
	return {
		scale: zoom.scale,
		x: hold(zoom.x, photo.width, room.width),
		y: hold(zoom.y, photo.height, room.height)
	};
}
