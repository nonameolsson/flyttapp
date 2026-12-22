import { flushSync } from 'svelte';
import type { Attachment } from 'svelte/attachments';

/**
 * Dragging the phone's bottom sheets (spec 7.2, 7.8): the sheet follows the
 * finger up to its tall height and down until it is put away, and comes to
 * rest at the nearest of the two, or where a flick sent it. A tall sheet folds
 * first: putting it away takes a second pull.
 *
 * The bar at the top, marked `data-sheet-handle`, always drags (with
 * `touch-action: none` in the page's CSS). The rest of the sheet does when a
 * scroll would do nothing: down from the top of what scrolls, or up where
 * nothing scrolls. A mouse can drag the bar. Every drag has a button that
 * does the same.
 *
 * `data-closing` is on the sheet while letting go would put it away, and
 * `data-past` while one that can't be is pulled below its low height.
 */

/** How far the finger moves before it is a drag or not. */
const SLOP = 4;
/** Pixels per millisecond, over the last stretch of the movement. */
const FLICK_SPEED = 0.5;
const FLICK_MS = 80;
/** A flick shorter than this was a tap that slipped. */
const FLICK_DISTANCE = 24;
/** How far a sheet gives past its last stop. */
const GIVE = 16;
/** How far down a low sheet is pulled before letting go puts it away. */
const CLOSE_DISTANCE = 120;
/** How far below its low height a sheet is pulled before `data-past`. */
const PAST = 24;

const SETTLE_MS = 240;
const AWAY_MS = 160;
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** What a movement is, once it is long enough to tell. */
export function dragAxis(dx: number, dy: number): 'drag' | 'other' | null {
	if (Math.hypot(dx, dy) < SLOP) return null;
	return Math.abs(dy) > Math.abs(dx) ? 'drag' : 'other';
}

/** The sheet follows a little past its last stop, so it feels held. */
export function held(height: number, stops: number[]): number {
	const least = Math.min(...stops);
	const most = Math.max(...stops);
	const give = (over: number) => GIVE * (1 - Math.exp(-over / 60));
	if (height > most) return most + give(height - most);
	if (height < least) return least - give(least - height);
	return height;
}

/** The height at which a sheet goes away when let go: a third of it, or less of a high one. */
export function closesAt(low: number): number {
	return low - Math.min(CLOSE_DISTANCE, low / 3);
}

/**
 * The height a sheet dragged from `from` and let go at `height` rests at, 0
 * being put away. `speed` is upwards, in pixels per millisecond: a flick goes
 * on to the next stop that way, anything slower to the nearest.
 */
export function restAt(height: number, speed: number, from: number, stops: number[]): number {
	const sorted = [...stops].sort((a, b) => a - b);
	const moved = height - from;
	if (Math.abs(speed) >= FLICK_SPEED && Math.abs(moved) >= FLICK_DISTANCE) {
		const up = speed > 0;
		// A flick back the way it came returns to the nearest stop that way.
		const start = up === moved > 0 ? from : height;
		const next = up ? sorted.find((stop) => stop > start) : sorted.findLast((stop) => stop < start);
		return next ?? (up ? sorted.at(-1)! : sorted[0]);
	}
	if (sorted[0] === 0 && height < sorted[1]) return height <= closesAt(sorted[1]) ? 0 : sorted[1];
	return sorted.reduce((best, stop) =>
		Math.abs(stop - height) < Math.abs(best - height) ? stop : best
	);
}

type SheetOptions = {
	/** Read when a finger comes down: a side panel is not dragged. */
	enabled: () => boolean;
	tall: () => boolean;
	/** Makes the sheet tall or low. Its height may only depend on this. */
	setTall: (tall: boolean) => void;
	/** The low height, where it is known. Else it is measured. */
	low?: () => number;
	/** Puts the sheet away. Without it the low sheet stays where it is. */
	onclose?: () => void;
	/** Pulling up what scrolls makes a low sheet tall before anything scrolls. */
	growsFirst?: boolean;
	/** The sheet is being moved, or has come to rest. */
	onmoving?: (moving: boolean) => void;
};

const scrolls = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowY);

/** Fields keep their own gestures: a slider, a caret. */
const OWN_GESTURE = 'input, select, textarea';

export function draggableSheet(options: SheetOptions): Attachment<HTMLElement> {
	return (sheet) => {
		type Touch = { x: number; y: number; onHandle: boolean };
		let start: Touch | null = null;
		let dragging = false;
		/** The height the sheet had when the drag began, and its two own heights. */
		let from = 0;
		let low = 0;
		/** Null until it is known; the same as `low` when there is no more to show. */
		let high: number | null = null;
		let height = 0;
		let trail: { y: number; at: number }[] = [];
		/** Ends a movement on its way to a stop at once. */
		let finish: (() => void) | null = null;
		let settling: Animation | undefined;
		let release: (() => void) | null = null;

		const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
		/** The tall height, or all the room there is in a panel that scrolls. */
		function reach(): number {
			const panel = sheet.parentElement;
			const room = panel && scrolls(panel) ? panel.clientHeight : Infinity;
			return Math.min(sheet.offsetHeight, room);
		}

		/** The sheet's own height when tall or low, whatever it is drawn at now. */
		function measure(tall: boolean): number {
			if (options.tall() !== tall) flushSync(() => options.setTall(tall));
			const { height: drawn, maxHeight } = sheet.style;
			sheet.removeAttribute('data-dragged');
			sheet.style.height = sheet.style.maxHeight = '';
			const measured = tall ? reach() : sheet.offsetHeight;
			sheet.setAttribute('data-dragged', '');
			Object.assign(sheet.style, { height: drawn, maxHeight });
			return measured;
		}

		/** Where it can rest. A tall sheet folds, and is put away from there. */
		const stops = () => [...(options.onclose && from <= low ? [0] : []), low, high ?? low];

		function draw(next: number) {
			height = next;
			// Below its low height the sheet moves instead of shrinking.
			const tall = next > low;
			if (tall && high === null) {
				high = measure(true);
				// Nothing more to show.
				if (high <= low) {
					high = low;
					flushSync(() => options.setTall(false));
				}
			}
			height = held(next, stops());
			if (high !== low && options.tall() !== height > low) {
				flushSync(() => options.setTall(height > low));
			}
			sheet.toggleAttribute('data-closing', stops()[0] === 0 && height <= closesAt(low));
			sheet.toggleAttribute('data-past', !options.onclose && next < low - PAST);
			sheet.style.maxHeight = 'none';
			sheet.style.height = `${Math.max(height, low)}px`;
			sheet.style.translate = height < low ? `0 ${low - height}px` : '';
		}

		function clear() {
			for (const mark of ['data-dragged', 'data-closing', 'data-past']) sheet.removeAttribute(mark);
			for (const property of ['height', 'max-height', 'translate', 'transition']) {
				sheet.style.removeProperty(property);
			}
			options.onmoving?.(false);
		}

		function settle(to: number) {
			sheet.toggleAttribute('data-closing', to === 0);
			sheet.removeAttribute('data-past');
			const before = { height: sheet.style.height, translate: sheet.style.translate || '0 0' };
			const after = {
				height: `${Math.max(to, low)}px`,
				// Past the screen's edge, whatever margin it stands on.
				translate: to < low ? `0 ${low - to + 24}px` : '0 0'
			};
			Object.assign(sheet.style, after);
			let ended = false;
			const done = () => {
				if (ended) return;
				ended = true;
				finish = null;
				settling?.cancel();
				flushSync(() => {
					if (options.tall() !== to > low) options.setTall(to > low);
					if (to === 0) options.onclose?.();
				});
				clear();
			};
			settling = reduced()
				? undefined
				: sheet.animate([before, after], {
						duration: to === 0 ? AWAY_MS : SETTLE_MS,
						easing: to === 0 ? 'ease-in' : EASE
					});
			if (!settling) return done();
			finish = done;
			settling.onfinish = done;
		}

		/** Whether a scroll of the content that way would do nothing. */
		function free(target: Element, down: boolean): boolean {
			for (
				let el: Element | null = target;
				el && el !== sheet.parentElement?.parentElement;
				el = el.parentElement
			) {
				if (down && el.scrollTop > 0) return false;
				if (down || el.scrollHeight <= el.clientHeight) continue;
				if (scrolls(el) && !(options.growsFirst && !options.tall())) return false;
			}
			return down ? options.tall() || Boolean(options.onclose) : !options.tall();
		}

		function begin(target: Element, x: number, y: number): boolean {
			finish?.();
			// Finishing may have put away what was touched.
			if (!sheet.isConnected || !options.enabled()) return false;
			const onHandle = target.closest('[data-sheet-handle]') !== null;
			if (!onHandle && target.closest(OWN_GESTURE)) return false;
			start = { x, y, onHandle };
			trail = [];
			return true;
		}

		/** Returns whether the movement is the sheet's. */
		function move(target: Element, x: number, y: number, at: number): boolean {
			if (!start) return false;
			trail = [...trail.filter((point) => at - point.at <= FLICK_MS), { y, at }];
			if (!dragging) {
				const axis = dragAxis(x - start.x, y - start.y);
				if (axis === null) return start.onHandle;
				if (axis === 'other' || (!start.onHandle && !free(target, y > start.y))) {
					start = null;
					return false;
				}
				dragging = true;
				options.onmoving?.(true);
				sheet.style.transition = 'none';
				const drawn = sheet.offsetHeight;
				sheet.setAttribute('data-dragged', '');
				if (options.tall()) {
					low = Math.min(options.low?.() ?? measure(false), drawn);
					from = high = measure(true);
				} else {
					from = low = drawn;
					high = null;
				}
				// From where it is, not a jump of the slop.
				start.y = y;
			}
			draw(from + start.y - y);
			return true;
		}

		function end(at: number) {
			start = null;
			if (!dragging) return;
			dragging = false;
			// A finger that rested before it was lifted leaves nothing recent here.
			const recent = trail.filter((point) => at - point.at <= FLICK_MS);
			const [first, last] = [recent[0], recent.at(-1)];
			const speed =
				first && last && last.at > first.at ? (first.y - last.y) / (last.at - first.at) : 0;
			settle(restAt(height, speed, from, stops()));
		}

		/** Back to where it was: a second finger, or the phone took over. */
		function cancel() {
			start = null;
			if (!dragging) return;
			dragging = false;
			settle(from > low ? (high ?? low) : low);
		}

		function touchStart(event: TouchEvent) {
			if (event.touches.length > 1) return cancel();
			const target = event.target as Element;
			const { clientX, clientY } = event.touches[0];
			release?.();
			if (!begin(target, clientX, clientY)) return;
			// On what was touched rather than the sheet: a drag may swap the
			// content under the finger, and its events then go nowhere else.
			const onMove = (event: TouchEvent) => {
				const { clientX, clientY } = event.touches[0];
				// The browser has begun a scroll that can't be stopped.
				if (!event.cancelable) return cancel();
				if (move(target, clientX, clientY, event.timeStamp)) event.preventDefault();
			};
			const onEnd = (event: TouchEvent) => {
				release?.();
				end(event.timeStamp);
			};
			const onCancel = () => {
				release?.();
				cancel();
			};
			const node = event.target as HTMLElement;
			node.addEventListener('touchmove', onMove, { passive: false });
			node.addEventListener('touchend', onEnd);
			node.addEventListener('touchcancel', onCancel);
			release = () => {
				release = null;
				node.removeEventListener('touchmove', onMove);
				node.removeEventListener('touchend', onEnd);
				node.removeEventListener('touchcancel', onCancel);
			};
		}

		// Safari decides when the finger comes down whether a scroll can be
		// stopped, from the listeners there are at that moment.
		const mayStop = () => {};

		function mouseDown(event: PointerEvent) {
			const target = event.target as Element;
			if (event.pointerType === 'touch' || event.button !== 0) return;
			if (!target.closest('[data-sheet-handle]') || target.closest('a, button:not(.sheet-grip)'))
				return;
			release?.();
			if (!begin(target, event.clientX, event.clientY)) return;
			const onMove = (event: PointerEvent) =>
				move(target, event.clientX, event.clientY, event.timeStamp);
			const onUp = (event: PointerEvent) => {
				release?.();
				// The click that follows a drag is not a press of the grip.
				if (dragging) {
					const swallow = (click: MouseEvent) => click.stopPropagation();
					sheet.addEventListener('click', swallow, { capture: true, once: true });
					setTimeout(() => sheet.removeEventListener('click', swallow, true));
				}
				end(event.timeStamp);
			};
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
			release = () => {
				release = null;
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
			};
		}

		sheet.addEventListener('touchstart', touchStart, { passive: true });
		sheet.addEventListener('touchmove', mayStop, { passive: false });
		sheet.addEventListener('pointerdown', mouseDown);
		return () => {
			release?.();
			settling?.cancel();
			if (dragging || finish) options.onmoving?.(false);
			sheet.removeEventListener('touchstart', touchStart);
			sheet.removeEventListener('touchmove', mayStop);
			sheet.removeEventListener('pointerdown', mouseDown);
		};
	};
}
