/** An error that has just appeared is moved out from under the bar, if it is there. */
export function inView(element: HTMLElement) {
	// The bar may grow by the same change, so its height is known in the next frame but one.
	requestAnimationFrame(() =>
		requestAnimationFrame(() => element.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
	);
}
