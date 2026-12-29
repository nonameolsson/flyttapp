// The photo viewer's touch gestures, kept pure so they can be tested: a
// sideways swipe pages (the browser's own scroll snap does that), a drag
// down closes, and a tap that was really the end of a drag or a pinch never
// closes.

/** How far a finger may move and still count as a tap. */
export const TAP_SLOP = 10;

/** localStorage key: this device has seen the swipe hint. */
export const SWIPE_HINT_KEY = 'flyttapp.photo-swipe-hint';

/** localStorage key: this device has been told that a drawing can be enlarged. */
export const ZOOM_HINT_KEY = 'flyttapp.drawing-zoom-hint';

/** A drag is vertical once it has moved past the slop more down than across. */
export function isVerticalDrag(dx: number, dy: number): boolean {
	return Math.abs(dy) > TAP_SLOP && Math.abs(dy) > Math.abs(dx);
}

/** Where a finger was, and when. */
export type Trace = { y: number; at: number };

/** Only a finger's last moments say how fast it let go. */
const TRACE_MS = 100;

/** The finger's way so far, without what is too old to say how fast it moves. */
export function traced(trail: Trace[], next: Trace): Trace[] {
	return [...trail.filter((point) => next.at - point.at <= TRACE_MS), next];
}

/** How fast the finger moved down as it let go, in px per ms; 0 when it had stopped. */
export function releaseSpeed(trail: Trace[], at: number): number {
	const recent = trail.filter((point) => at - point.at <= TRACE_MS);
	if (recent.length < 2) return 0;
	const [first, last] = [recent[0], recent[recent.length - 1]];
	return (last.y - first.y) / Math.max(1, last.at - first.at);
}

/** Faster than this is a flick, which closes once it is clearly meant. */
const FLICK_SPEED = 0.5;
const FLICK_REACH = 24;

/**
 * A drag down closes when it went a sixth of the screen, or at least 80px, or
 * when it was a quick flick. One on its way back up has changed its mind.
 */
export function closesOnRelease(dy: number, screenHeight: number, speed = 0): boolean {
	if (speed < -FLICK_SPEED) return false;
	return dy > Math.max(80, screenHeight / 6) || (dy > FLICK_REACH && speed > FLICK_SPEED);
}

/** Whether a touch that ended here was a tap (not a drag or a pinch). */
export function wasTap(dx: number, dy: number, fingers: number): boolean {
	return fingers <= 1 && Math.hypot(dx, dy) <= TAP_SLOP;
}
