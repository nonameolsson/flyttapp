// The photo viewer's touch gestures, kept pure so they can be tested: a
// sideways swipe pages (the browser's own scroll snap does that), a drag
// down closes, and a tap that was really the end of a drag or a pinch never
// closes.

/** How far a finger may move and still count as a tap. */
export const TAP_SLOP = 10;

/** localStorage key: this device has seen the swipe hint. */
export const SWIPE_HINT_KEY = 'flyttapp.photo-swipe-hint';

/** A drag is vertical once it has moved past the slop more down than across. */
export function isVerticalDrag(dx: number, dy: number): boolean {
	return Math.abs(dy) > TAP_SLOP && Math.abs(dy) > Math.abs(dx);
}

/** A drag down closes when it went a sixth of the screen, or at least 80px. */
export function closesOnRelease(dy: number, screenHeight: number): boolean {
	return dy > Math.max(80, screenHeight / 6);
}

/** Whether a touch that ended here was a tap (not a drag or a pinch). */
export function wasTap(dx: number, dy: number, fingers: number): boolean {
	return fingers <= 1 && Math.hypot(dx, dy) <= TAP_SLOP;
}
