// A photo grows out of its small picture when it is opened, and goes back into
// it when it is closed (PhotoViewer.svelte). The small picture is a crop of the
// photo, so the crop opens up on the way: the photo is laid out at full size,
// and this is the scale, the place and the crop that make it look like the
// small one.

export interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** The app's one corner radius, which both sizes have. */
const RADIUS = 3;

/** What two boxes share, or null when they do not meet. */
export function overlap(a: Box, b: Box): Box | null {
	const left = Math.max(a.left, b.left);
	const top = Math.max(a.top, b.top);
	const width = Math.min(a.left + a.width, b.left + b.width) - left;
	const height = Math.min(a.top + a.height, b.top + b.height) - top;
	return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/**
 * How a photo laid out as `full` (transform origin at its top left corner)
 * looks as the small picture `small`, which it covers. `seen` is the part of
 * the small picture that is not cut off by a scrolling strip or a bar.
 */
export function asSmall(full: Box, small: Box, seen: Box = small) {
	const scale = Math.max(small.width / full.width, small.height / full.height);
	const left = small.left + (small.width - full.width * scale) / 2;
	const top = small.top + (small.height - full.height * scale) / 2;
	const inset = [
		seen.top - top,
		left + full.width * scale - (seen.left + seen.width),
		top + full.height * scale - (seen.top + seen.height),
		seen.left - left
	].map((edge) => `${round(Math.max(0, edge) / scale)}px`);
	return {
		transform: `translate(${round(left - full.left)}px, ${round(top - full.top)}px) scale(${round(scale)})`,
		clipPath: `inset(${inset.join(' ')} round ${round(RADIUS / scale)}px)`
	};
}

/** The same two properties for the photo at full size. */
export const AS_FULL = {
	transform: 'translate(0px, 0px) scale(1)',
	clipPath: `inset(0px 0px 0px 0px round ${RADIUS}px)`
};

function round(value: number): number {
	return Math.round(value * 10000) / 10000;
}

/** The part of an element that shows: not scrolled out of a strip or the screen, nor under the app's bars. */
export function seenPart(element: Element): Box | null {
	let seen: Box | null = overlap(element.getBoundingClientRect(), {
		left: 0,
		top: 0,
		width: window.innerWidth,
		height: window.innerHeight
	});
	for (let up = element.parentElement; seen && up && up !== document.body; up = up.parentElement) {
		if (getComputedStyle(up).overflowX !== 'visible') {
			seen = overlap(seen, up.getBoundingClientRect());
		}
	}
	for (const bar of document.querySelectorAll('.app-header, .tab-bar')) {
		if (!seen) break;
		if (!['fixed', 'sticky'].includes(getComputedStyle(bar).position)) continue;
		const { top, bottom, height } = bar.getBoundingClientRect();
		if (height === 0) continue;
		const end = seen.top + seen.height;
		if (top <= seen.top && bottom > seen.top) {
			seen = bottom < end ? { ...seen, top: bottom, height: end - bottom } : null;
		} else if (top > seen.top && top < end) {
			seen = { ...seen, height: top - seen.top };
		}
	}
	return seen;
}
