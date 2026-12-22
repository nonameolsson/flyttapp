const KEY = 'swipe-hint-seen';

/**
 * Whether to say, this once, that homes can be swiped: after the first save or
 * hide made with a button on a touch screen. Someone who has swiped knows.
 */
export function swipeHintDue(bySwipe: boolean): boolean {
	try {
		if (localStorage.getItem(KEY)) return false;
		if (!bySwipe && !matchMedia('(pointer: coarse)').matches) return false;
		localStorage.setItem(KEY, '1');
		return !bySwipe;
	} catch {
		// Private mode: it could not be said only once, so it is not said.
		return false;
	}
}
