/**
 * The window in the header's house-key logo lights up for a moment when
 * something good happens (a listing saved). One shared light for the app.
 */
let lit = $state(false);
let timer: ReturnType<typeof setTimeout> | undefined;

export const glow = {
	get lit() {
		return lit;
	},
	/** Lights the window for a little over a second. */
	lightUp(ms = 1400) {
		lit = true;
		clearTimeout(timer);
		timer = setTimeout(() => (lit = false), ms);
	}
};
