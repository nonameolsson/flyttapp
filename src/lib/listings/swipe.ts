import type { Attachment } from 'svelte/attachments';

/**
 * Swiping a key tag sideways on the feed (spec 7.2): right and left each run
 * the action of one of the tag's own buttons. The finger drags the tag, what
 * will happen shows in the space it leaves, and nothing happens unless it is
 * let go of past a clear distance.
 *
 * Touch only, and `touch-action: pan-y` on the element (app.css) leaves
 * everything vertical to the browser: it takes over a scroll and cancels the
 * pointer here.
 */

export type SwipeSide = 'left' | 'right';

/** Fingers this near the screen's sides are the phone's own swipe back. */
const SCREEN_EDGE = 24;
/** How far the finger moves before it is a swipe or not. */
const SLOP = 10;
/** How far the tag must be dragged: a third of its width, within reach of a thumb. */
const MIN_DISTANCE = 72;
const MAX_DISTANCE = 128;

/** Whether a finger put down here can start a swipe. */
export function startsSwipe(x: number, screenWidth: number): boolean {
	return x >= SCREEN_EDGE && x <= screenWidth - SCREEN_EDGE;
}

/**
 * What a movement is, once it is long enough to tell. Only a clearly sideways
 * one is a swipe; the rest is a scroll, or a pull on the top of the list.
 */
export function swipeAxis(dx: number, dy: number): 'swipe' | 'other' | null {
	if (Math.hypot(dx, dy) < SLOP) return null;
	return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'swipe' : 'other';
}

/** How far a tag this wide must be dragged before letting go does something. */
export function swipeDistance(width: number): number {
	return Math.min(Math.max(width / 3, MIN_DISTANCE), MAX_DISTANCE);
}

/** How far a tag gives when there is nothing to do on that side; less than the page's margin. */
const GIVE = 10;

/** The tag follows a little and stops, so it feels held rather than broken. */
export function give(dx: number): number {
	return Math.sign(dx) * GIVE * (1 - Math.exp(-Math.abs(dx) / 60));
}

/** A flick counts before the full distance, once the tag's label is out from under it. */
const FLICK_DISTANCE = 56;
/** Pixels per millisecond. */
const FLICK_SPEED = 0.5;
/** The last stretch of the movement, which the speed is measured over. */
const FLICK_MS = 80;

/** Whether a tag let go at this offset and speed was flicked onwards, not back. */
export function isFlick(offset: number, speed: number): boolean {
	return (
		Math.abs(offset) >= FLICK_DISTANCE &&
		Math.abs(speed) >= FLICK_SPEED &&
		Math.sign(offset) === Math.sign(speed)
	);
}

export type SwipeAction = {
	icon: 'save' | 'hide' | 'show';
	/** What the tag's empty space says while it is dragged. */
	label: string;
	run: () => void;
	/** The tag leaves the list: it goes on out of the screen instead of back. */
	leaves: boolean;
};

export type SwipeShown = Pick<SwipeAction, 'icon' | 'label'> & { side: SwipeSide; armed: boolean };

type SwipeOptions = {
	/** Read when a swipe begins; a side without an action only gives a little. */
	actions: () => Partial<Record<SwipeSide, SwipeAction>>;
	/** What to show beside the tag, or null when it is back in its place. */
	onshow: (shown: SwipeShown | null) => void;
};

const BACK_MS = 220;
const OUT_MS = 160;
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** Fields keep their own gestures: a caret, a date picker. */
const OWN_GESTURE = 'input:not([type="checkbox"]), select, textarea';

/** Lets the element's `[data-swiped]` child be swiped. */
export function swipeable({ actions, onshow }: SwipeOptions): Attachment<HTMLElement> {
	return (element) => {
		let start: { id: number; x: number; y: number } | null = null;
		let possible: Partial<Record<SwipeSide, SwipeAction>> | null = null;
		let shown: SwipeShown | null = null;
		let offset = 0;
		/** Where the finger was in the last moments, for its speed. */
		let trail: { x: number; at: number }[] = [];
		let settling: Animation | undefined;
		/** The click some browsers send after a swipe must not open the home. */
		let swiped = false;

		const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
		const tag = () => element.querySelector<HTMLElement>('[data-swiped]');

		function show(next: SwipeShown | null) {
			if (shown?.side === next?.side && shown?.armed === next?.armed) return;
			shown = next;
			onshow(next);
		}

		function move(dx: number) {
			const side: SwipeSide = dx > 0 ? 'right' : 'left';
			const action = possible?.[side];
			offset = action ? dx : reduced() ? 0 : give(dx);
			const target = tag();
			if (target) target.style.translate = offset ? `${offset}px` : '';
			show(
				action && offset
					? {
							side,
							icon: action.icon,
							label: action.label,
							armed: Math.abs(offset) >= swipeDistance(element.offsetWidth)
						}
					: null
			);
		}

		/** Slides the tag to its place or out of the screen, then calls `done`. */
		function settle(to: number, ms: number, done: () => void) {
			const target = tag();
			const from = offset;
			offset = to;
			if (!target) return done();
			target.style.translate = to ? `${to}px` : '';
			if (from === to || reduced()) return done();
			const animation = target.animate([{ translate: `${from}px` }, { translate: `${to}px` }], {
				duration: ms,
				easing: to ? 'ease-in' : EASE
			});
			settling = animation;
			animation.onfinish = done;
		}

		const back = () => settle(0, BACK_MS, () => show(null));

		function down(event: PointerEvent) {
			swiped = false;
			if (event.pointerType !== 'touch') return;
			// A second finger is a pinch.
			if (!event.isPrimary) return cancel();
			if (settling?.playState === 'running') return;
			if ((event.target as Element).closest(OWN_GESTURE)) return;
			if (!startsSwipe(event.clientX, innerWidth)) return;
			start = { id: event.pointerId, x: event.clientX, y: event.clientY };
			trail = [];
		}

		function drag(event: PointerEvent) {
			if (!start || event.pointerId !== start.id) return;
			const dx = event.clientX - start.x;
			trail = [
				...trail.filter(({ at }) => event.timeStamp - at <= FLICK_MS),
				{ x: event.clientX, at: event.timeStamp }
			];
			if (!possible) {
				const axis = swipeAxis(dx, event.clientY - start.y);
				if (axis === null) return;
				if (axis === 'other') {
					start = null;
					return;
				}
				possible = actions();
				swiped = true;
				// The tag starts from where it is, not a jump of the slop. A quick
				// finger may already be further along, and the tag goes with it.
				start.x += Math.sign(dx) * SLOP;
			}
			move(event.clientX - start.x);
		}

		function up(event: PointerEvent) {
			if (!start || event.pointerId !== start.id) return;
			// Only the click of this very touch: a key press or a screen reader's
			// click has no pointerdown before it to clear this.
			setTimeout(() => (swiped = false), 50);
			// A finger that rested before it was lifted leaves nothing recent here.
			const recent = trail.filter(({ at }) => event.timeStamp - at <= FLICK_MS);
			const [first, last] = [recent[0], recent.at(-1)];
			const speed =
				first && last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;
			const action = shown && (shown.armed || isFlick(offset, speed)) && possible?.[shown.side];
			start = null;
			possible = null;
			if (!action) return back();
			if (!action.leaves) {
				back();
				action.run();
				return;
			}
			const out = Math.sign(offset) * innerWidth;
			settle(out, OUT_MS, () => {
				action.run();
				// Normally the tag is gone by the next frame. When the action did not
				// go through, it comes back.
				requestAnimationFrame(() => {
					if (element.isConnected) back();
				});
			});
		}

		function cancel() {
			if (!start) return;
			start = null;
			possible = null;
			back();
		}

		function click(event: MouseEvent) {
			if (!swiped) return;
			swiped = false;
			event.preventDefault();
			event.stopPropagation();
		}

		const cancelled = (event: PointerEvent) => {
			if (event.pointerId === start?.id) cancel();
		};
		element.addEventListener('pointerdown', down);
		element.addEventListener('pointermove', drag);
		element.addEventListener('pointerup', up);
		element.addEventListener('pointercancel', cancelled);
		element.addEventListener('click', click, true);
		return () => {
			element.removeEventListener('pointerdown', down);
			element.removeEventListener('pointermove', drag);
			element.removeEventListener('pointerup', up);
			element.removeEventListener('pointercancel', cancelled);
			element.removeEventListener('click', click, true);
		};
	};
}
