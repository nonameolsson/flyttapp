/**
 * The installed app keeps its pages at one size, like any other app: two
 * fingers only enlarge what is made for it, the photos at full size (a dialog
 * marked `data-zoomable`) and the map, which handles its own touches. In a
 * browser tab pinching is left alone.
 *
 * `src/app.css` turns pinching off with `touch-action`. This module adds what
 * CSS can't do: iPhone's own gesture event, and a way back for a page that is
 * enlarged anyway, which must never be stuck like that.
 */
import { isStandalone } from '#lib/install/state.svelte.ts';

/** A scale so close to 1 that nobody sees it is not a zoomed page. */
export function isEnlarged(scale: number | undefined): boolean {
	return scale !== undefined && scale > 1.01;
}

/** Whether two fingers may change the page's size right now. */
function mayZoom(): boolean {
	return (
		isEnlarged(window.visualViewport?.scale) ||
		document.querySelector('dialog[data-zoomable][open]') !== null
	);
}

/** Holds the installed app's pages at their own size. Returns the clean-up. */
export function holdPageSize(): () => void {
	// A trackpad pinch on a computer is meant, never a slip of two fingers.
	if (!isStandalone() || navigator.maxTouchPoints === 0) return () => {};

	// Only WebKit has this event; it is how a pinch starts on iPhone.
	const onGesture = (event: Event) => {
		if (!mayZoom()) event.preventDefault();
	};
	// While the page is enlarged, app.css lets two fingers shrink it again.
	const onResize = () => {
		document.documentElement.toggleAttribute(
			'data-enlarged',
			isEnlarged(window.visualViewport?.scale)
		);
	};
	onResize();
	document.addEventListener('gesturestart', onGesture, { passive: false });
	window.visualViewport?.addEventListener('resize', onResize);
	return () => {
		document.removeEventListener('gesturestart', onGesture);
		window.visualViewport?.removeEventListener('resize', onResize);
	};
}

/**
 * Takes the installed app back to its own size, when a photo was closed while
 * enlarged. A page has no other way to ask for it than a moment's limit in the
 * viewport tag.
 */
export function resetPageSize(): void {
	if (!isStandalone() || !isEnlarged(window.visualViewport?.scale)) return;
	const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	if (!viewport) return;
	const own = viewport.content;
	viewport.content = `${own}, maximum-scale=1`;
	setTimeout(() => (viewport.content = own), 300);
}
