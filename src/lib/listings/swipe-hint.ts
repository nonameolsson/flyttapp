const KEY = 'swipe-hint';
/** Kept instead of a count once the member has swiped. */
const KNOWN = 'known';
const TIMES = 3;

/** Said at most once each time the app is opened. */
let said = false;

/**
 * Whether to say that homes can be swiped, after a save or hide made with a
 * button on a touch screen: on up to three visits, until the first swipe.
 */
export function swipeHintDue(bySwipe: boolean): boolean {
	try {
		const kept = localStorage.getItem(KEY);
		if (bySwipe) {
			if (kept !== KNOWN) localStorage.setItem(KEY, KNOWN);
			return false;
		}
		const times = Number(kept) || 0;
		if (said || kept === KNOWN || times >= TIMES) return false;
		if (!matchMedia('(pointer: coarse)').matches) return false;
		localStorage.setItem(KEY, String(times + 1));
		said = true;
		return true;
	} catch {
		// Private mode: nothing remembers how often it was said, so it is not.
		return false;
	}
}
