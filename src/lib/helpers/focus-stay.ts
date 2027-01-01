/** Goes to the time that is wrong, also when its fold has been closed over it. */
export function focusStay(id: string, end: 'from' | 'until') {
	const field = document.getElementById(`${end}-${id}`);
	const fold = field?.closest('details');
	if (!fold || fold.open) return field?.focus();
	// At once: nothing in it can take focus while it unfolds.
	fold.dataset.instant = '';
	fold.open = true;
	field?.focus();
	requestAnimationFrame(() => delete fold.dataset.instant);
}
