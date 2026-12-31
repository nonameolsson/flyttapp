/**
 * An attachment for a box that scrolls sideways when its content is too wide
 * (a table on a phone): while it does, the keyboard can reach and scroll it,
 * and it is named after the section it stands in. Safari does not make such a
 * box focusable by itself.
 */
export function scrollable(box: HTMLElement) {
	const name = box.closest('[aria-labelledby]')?.getAttribute('aria-labelledby');
	const update = () => {
		const attributes = { tabindex: '0', role: 'group', ...(name && { 'aria-labelledby': name }) };
		const scrolls = box.scrollWidth > box.clientWidth;
		for (const [key, value] of Object.entries(attributes)) {
			if (scrolls) box.setAttribute(key, value);
			else box.removeAttribute(key);
		}
	};
	const observer = new ResizeObserver(update);
	observer.observe(box);
	if (box.firstElementChild) observer.observe(box.firstElementChild);
	return () => observer.disconnect();
}
